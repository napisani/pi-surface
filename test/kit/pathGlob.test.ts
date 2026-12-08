import assert from "node:assert/strict";
import { test } from "node:test";
import { globsMatcher, parseGlobs } from "../../src/kit/pathGlob.ts";

const matches = (glob: string, path: string) => globsMatcher([glob])(path);

test("a glob without / matches at any depth, and a matched directory covers what is under it", () => {
  assert.equal(matches("*.md", "README.md"), true);
  assert.equal(matches("*.md", "docs/guide.md"), true);
  assert.equal(matches("skills", "skills/a/b.ts"), true);
  assert.equal(matches("skills", "pkg/skills/c.ts"), true);
  assert.equal(matches("pub/vantage-nvim", "pub/vantage-nvim/README.md"), true);
  assert.equal(matches("pub/vantage-nvim", "pub/vantage-nvim-old/README.md"), false);
  assert.equal(matches("src/*.ts", "src/a.ts"), true);
  assert.equal(matches("src/*.ts", "lib/src/a.ts"), false, "a glob with / is anchored");
});

test("** spans whole segments; * and ? stay within one", () => {
  assert.equal(matches("**/test/**", "pkg/test/deep/a.ts"), true);
  assert.equal(matches("**/test/**", "apps/vitest/setup.ts"), false);
  assert.equal(matches("test", "apps/e2e-tests/package.json"), false);
  assert.equal(matches("lua/**/init?.lua", "lua/init1.lua"), true);
  assert.equal(matches("lua/**/init?.lua", "lua/user/init2.lua"), true);
  assert.equal(matches("src/*.ts", "src/nested/a.ts"), false);
  assert.equal(matches("src/a.ts", "srcXa.ts"), false, "a dot is literal");
});

test("no globs match everything", () => {
  assert.equal(globsMatcher([])("anything/at/all"), true);
});

test("text splits on commas and spaces and rejects what Neovim rejects", () => {
  assert.deepEqual(parseGlobs(" src/**, ./docs/  *.md ").globs, ["src/**", "docs", "*.md"]);
  assert.deepEqual(parseGlobs("").globs, []);
  assert.ok(parseGlobs("/abs/**").error);
  assert.ok(parseGlobs("src/../x").error);
  assert.ok(parseGlobs("src/*.{ts,tsx}").error);
});
