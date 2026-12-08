import assert from "node:assert/strict";
import { test } from "node:test";
import { bundleForBlock, bundleTsx, checkLiveBlocks } from "../../src/kit/liveBlocks.ts";
import { liveFences, parseLiveLanguage } from "../../src/kit/liveFences.ts";
import { bundleDocument, sandboxDocument, VIEW_POLICY } from "../../src/kit/sandbox.ts";

const doc = ["# Title", "", "```tsx:chart", "export default () => <b>hi</b>;", "```", "", "````html:table", "<p>```</p>", "````", "", "```tsx", "const example = 1;", "```", ""].join("\n");

test("live fences need a kind and an id; a bare tsx or html fence stays code", () => {
  assert.deepEqual(parseLiveLanguage("tsx:chart"), { kind: "tsx", id: "chart" });
  assert.equal(parseLiveLanguage("tsx"), null);
  assert.equal(parseLiveLanguage("tsx:Chart"), null, "ids are lowercase, as editors report languages");
  assert.deepEqual(
    liveFences(doc).map((f) => [f.kind, f.id, f.source]),
    [
      ["tsx", "chart", "export default () => <b>hi</b>;"],
      ["html", "table", "<p>```</p>"],
    ],
  );
});

test("a TSX block bundles with React and the surface runtime", async () => {
  const built = await bundleTsx(`import { useBlockState } from "surface";\nexport default function A() { const [n] = useBlockState("n", 1); return <p>{n}</p>; }`);
  assert.equal(built.ok, true);
  assert.ok(built.ok && built.js.includes("surface"));
});

test("a block cannot import anything but React and the runtime, so it cannot read files into its bundle", async () => {
  for (const source of [`import fs from "node:fs";\nexport default () => <p>{String(fs)}</p>;`, `import x from "/etc/passwd";\nexport default () => <p>{x}</p>;`, `import y from "./secret.json";\nexport default () => <p>{y}</p>;`]) {
    // oxlint-disable-next-line no-await-in-loop -- each source is checked on its own
    const built = await bundleTsx(source);
    assert.equal(built.ok, false);
    assert.match(built.ok ? "" : built.error, /can import only react/);
  }
});

test("build errors name the line; a missing default export is caught first", async () => {
  const broken = await bundleTsx("export default function A() { return <p>; }");
  assert.match(broken.ok ? "" : broken.error, /^line 1:/);
  const noDefault = await bundleTsx("export const A = () => <p/>;");
  assert.match(noDefault.ok ? "" : noDefault.error, /default export/);
});

test("checkLiveBlocks reports duplicate ids and every block that does not build", async () => {
  const problems = await checkLiveBlocks("```tsx:a\nexport default () => <p>;\n```\n\n```html:a\n<p/>\n```\n");
  assert.equal(problems.length, 2);
  assert.match(problems[0], /two live blocks share the id "a"/);
  assert.match(problems[1], /^tsx:a: line 1/);
  await assert.rejects(bundleForBlock(doc, "missing"), /no tsx block "missing"/);
});

test("a bundle cannot close its own script tag early, and the policy still comes first", () => {
  const html = bundleDocument('const s = "</script><img src=x>";');
  assert.ok(html.startsWith(`<!doctype html><meta http-equiv="Content-Security-Policy" content="${VIEW_POLICY}">`));
  assert.ok(!html.includes('"</script><img'));
  assert.ok(sandboxDocument("<p>x</p>").includes("window.surface = surface"));
});
