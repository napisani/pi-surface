// Parses mermaid sources for src/kit/mermaid.ts in a worker thread. mermaid's parser
// sanitizes labels with DOMPurify, which needs a DOM Node lacks; the stub below must
// stay inside this thread, where nothing renders, never in Pi's own process.
import { parentPort } from "node:worker_threads";

interface Request {
  id: number;
  sources: string[];
}

const { default: purify } = await import("dompurify");
Object.assign(purify, {
  addHook: () => undefined,
  removeHook: () => undefined,
  removeAllHooks: () => undefined,
  sanitize: (text: string) => text,
});
const { default: mermaid } = await import("mermaid");

parentPort?.on("message", async ({ id, sources }: Request) => {
  const errors: (string | null)[] = [];
  for (const source of sources) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- mermaid's parser keeps global state, so diagrams parse one at a time
      await mermaid.parse(source);
      errors.push(null);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }
  parentPort?.postMessage({ id, errors });
});
