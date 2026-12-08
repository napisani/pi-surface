import { hydratePartialDiff, parsePatchFiles, type FileDiffMetadata } from "@pierre/diffs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { focusDiff } from "../../web/kit/focusDiff.ts";

const HUNKS = [
  "@@ -2,3 +2,3 @@\n a\n-b\n+B\n c\n",
  "@@ -20,3 +20,4 @@\n t\n+U\n u\n v\n",
  "@@ -40,3 +41,2 @@\n x\n-y\n z\n",
];
const parse = (hunks: string[]): FileDiffMetadata => parsePatchFiles(`diff --git a/f.ts b/f.ts\n--- a/f.ts\n+++ b/f.ts\n${hunks.join("")}`, "k")[0].files[0];
const layout = (d: FileDiffMetadata) => ({
  split: d.splitLineCount,
  unified: d.unifiedLineCount,
  hunks: d.hunks.map((h) => [h.additionStart, h.collapsedBefore, h.splitLineStart, h.unifiedLineStart]),
});

// Everything pierre renders from; cacheKey differs by design.
const rendered = ({ cacheKey: _key, ...d }: FileDiffMetadata) => d;

test("keeps the overlapping hunks, as if the patch held only them", () => {
  const full = parse(HUNKS);
  const middle = focusDiff(full, [{ side: "additions", start: 21, end: 21 }]);
  assert.deepEqual(rendered(middle!), rendered(parse([HUNKS[1]])));
  const ends = focusDiff(full, [{ side: "additions", start: 3, end: 3 }, { side: "deletions", start: 41, end: 41 }]);
  assert.deepEqual(rendered(ends!), rendered(parse([HUNKS[0], HUNKS[2]])));
  assert.equal(full.hunks.length, 3, "the shared patch object is left alone");
});

test("a range in no hunk focuses nothing; one covering every hunk keeps every hunk in a copy", () => {
  const full = parse(HUNKS);
  assert.equal(focusDiff(full, [{ side: "additions", start: 10, end: 12 }]), undefined);
  const all = focusDiff(full, [{ side: "additions", start: 1, end: 50 }])!;
  assert.notEqual(all, full);
  assert.deepEqual(layout(all), layout(full));
});

test("expanding context in a focused view leaves the page's shared diff partial", () => {
  const full = parse(HUNKS);
  const sides = (prefix: string) => Array.from({ length: 50 }, (_, i) => `${prefix}${i + 1}\n`).join("");
  for (const ranges of [[{ side: "additions", start: 21, end: 21 }], [{ side: "additions", start: 1, end: 50 }]] as const) {
    const focused = focusDiff(full, ranges)!;
    hydratePartialDiff("merge", focused, { oldFile: { name: "f.ts", contents: sides("o") }, newFile: { name: "f.ts", contents: sides("n") } });
    assert.equal(focused.isPartial, false);
    assert.equal(full.isPartial, true);
    assert.deepEqual(layout(full), layout(parse(HUNKS)));
  }
});

test("focusing a diff already holding whole files drops back to the kept hunks' lines", () => {
  const dir = mkdtempSync(join(tmpdir(), "focus-diff-"));
  const old = Array.from({ length: 60 }, (_, i) => `line ${i + 1}\n`);
  const next = old.map((line, i) => (i === 4 ? "changed 5\n" : line));
  next.splice(30, 0, "inserted\n", "inserted again\n");
  next.splice(51, 1);
  writeFileSync(join(dir, "a"), old.join(""));
  writeFileSync(join(dir, "b"), next.join(""));
  const patch = spawnSync("git", ["diff", "--no-index", "-U3", "a", "b"], { cwd: dir, encoding: "utf8" }).stdout;
  const [header, ...hunks] = patch.split(/^(?=@@ )/m);
  assert.equal(hunks.length, 3);
  const whole = parsePatchFiles(patch, "k")[0].files[0];
  hydratePartialDiff("merge", whole, { oldFile: { name: whole.prevName ?? whole.name, contents: old.join("") }, newFile: { name: whole.name, contents: next.join("") } });
  const middle = focusDiff(whole, [{ side: "additions", start: 31, end: 31 }])!;
  const only = parsePatchFiles(header + hunks[1], "k")[0].files[0];
  assert.deepEqual(rendered(middle), rendered(only));
});
