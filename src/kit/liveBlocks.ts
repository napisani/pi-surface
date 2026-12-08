// Bundles live TSX blocks with React and the in-view runtime. The bundle runs
// only inside the sandbox (see sandbox.ts).
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { build, type Message, type Plugin } from "esbuild";
import { SurfaceError } from "../host/workflow.ts";
import { duplicateLiveIds, liveFences, type Bundle } from "./liveFences.ts";

const PACKAGE = fileURLToPath(new URL("../..", import.meta.url));
const RUNTIME = fileURLToPath(new URL("../../web/kit/sandbox/runtime.tsx", import.meta.url));
/** What a block may import; everything else is refused so a block cannot pull files off the disk into its bundle. */
export const BLOCK_IMPORTS = ["react", "react/jsx-runtime", "react-dom/client", "surface"] as const;
const ALLOWED = new Set<string>(BLOCK_IMPORTS);
const BLOCK = "surface-block";

const formatMessage = (m: Message) => (m.location ? `line ${m.location.line}:${m.location.column + 1}: ${m.text}${m.location.lineText ? `\n  ${m.location.lineText.trim()}` : ""}` : m.text);

function blockPlugin(source: string): Plugin {
  return {
    name: BLOCK,
    setup(b) {
      b.onResolve({ filter: /.*/ }, (args) => {
        if (args.path === `${BLOCK}:main`) {
          return { path: "block.tsx", namespace: BLOCK };
        }
        if (args.path === "surface") {
          return { path: RUNTIME };
        }
        if (args.namespace !== BLOCK || ALLOWED.has(args.path)) {
          return undefined;
        }
        return { errors: [{ text: `a block can import only ${BLOCK_IMPORTS.join(", ")}; write anything else inline` }] };
      });
      b.onLoad({ filter: /.*/, namespace: BLOCK }, () => ({ contents: source, loader: "tsx", resolveDir: PACKAGE }));
    },
  };
}

const cache = new Map<string, Promise<Bundle>>();
const MAX_CACHED = 64;

/** Bundles a TSX block whose default export is a React component; the result mounts it into #root. Cached by source. */
export function bundleTsx(source: string): Promise<Bundle> {
  const key = createHash("sha256").update(source).digest("hex");
  const hit = cache.get(key);
  if (hit) {
    return hit;
  }
  const made = compile(source);
  cache.set(key, made);
  if (cache.size > MAX_CACHED) {
    cache.delete(cache.keys().next().value!);
  }
  return made;
}

async function compile(source: string): Promise<Bundle> {
  if (!/\bexport\s+default\b/.test(source)) {
    return { ok: false, error: "a TSX block needs a default export: the component to render" };
  }
  try {
    const out = await build({
      stdin: { contents: `import Block from "${BLOCK}:main";\nimport { mountBlock } from "surface";\nmountBlock(Block);\n`, resolveDir: PACKAGE, loader: "tsx", sourcefile: "entry.tsx" },
      absWorkingDir: PACKAGE,
      bundle: true,
      write: false,
      format: "iife",
      target: "es2022",
      jsx: "automatic",
      minify: true,
      legalComments: "none",
      define: { "process.env.NODE_ENV": '"production"' },
      plugins: [blockPlugin(source)],
      logLevel: "silent",
    });
    return { ok: true, js: out.outputFiles[0].text };
  } catch (error) {
    // esbuild throws a BuildFailure carrying every error; anything else is
    // not the block's fault.
    const errors: Message[] | undefined = error instanceof Error && "errors" in error && Array.isArray(error.errors) ? error.errors : undefined;
    if (!errors) {
      throw error;
    }
    return { ok: false, error: errors.map(formatMessage).join("\n") };
  }
}

/** Compile errors in a document's TSX blocks, by block id, plus duplicate ids. */
export async function checkLiveBlocks(markdown: string): Promise<string[]> {
  const problems = duplicateLiveIds(markdown).map((id) => `two live blocks share the id "${id}"; give each its own`);
  const fences = liveFences(markdown).filter((f) => f.kind === "tsx");
  const bundles = await Promise.all(fences.map((f) => bundleTsx(f.source)));
  fences.forEach((f, i) => {
    const b = bundles[i];
    if (!b.ok) {
      problems.push(`tsx:${f.id}: ${b.error}`);
    }
  });
  return problems;
}

/** The bundle for one live TSX block in a document, for the page's bundle route. */
export async function bundleForBlock(markdown: string, id: string): Promise<Bundle> {
  const fence = liveFences(markdown).find((f) => f.id === id && f.kind === "tsx");
  if (!fence) {
    throw new SurfaceError(`no tsx block "${id}" in this document`);
  }
  return bundleTsx(fence.source);
}
