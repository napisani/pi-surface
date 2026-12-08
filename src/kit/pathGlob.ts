/**
 * Workspace-relative path globs with gitignore-style meaning: a glob without a
 * `/` matches at any depth, and a glob that matches a directory covers
 * everything under it. The Neovim scope panel's path filter applies the same
 * rule (dotfiles-nix nvim/lua/user/scope/glob.lua).
 */

export type GlobParse = { globs: string[]; error?: undefined } | { globs?: undefined; error: string };

/** Splits text on commas and whitespace into globs, or names the first invalid one. */
export function parseGlobs(text: string): GlobParse {
  const globs = text
    .split(/[\s,]+/)
    .map((g) => g.replace(/^\.\//, "").replace(/\/+$/, ""))
    .filter(Boolean);
  const bad = globs.find((g) => g.startsWith("/") || g.split("/").includes("..") || /[{}]/.test(g));
  return bad ? { error: `${bad}: must be workspace-relative, without .. or braces` } : { globs };
}

const TOKENS = new Map([
  ["**/", "(?:.*/)?"],
  ["**", ".*"],
  ["*", "[^/]*"],
  ["?", "[^/]"],
]);

function globRegExp(glob: string): RegExp {
  const anchored = glob.includes("/") ? glob : `**/${glob}`;
  const source = anchored.replace(/\*\*\/|\*\*|\*|\?|[.+^$()|\\]/g, (t) => TOKENS.get(t) ?? `\\${t}`);
  return new RegExp(`^${source}(?:/.*)?$`);
}

/** True for any path when there are no globs, else for paths matching one of them. */
export function globsMatcher(globs: readonly string[]): (path: string) => boolean {
  const res = globs.map(globRegExp);
  return (path) => !res.length || res.some((re) => re.test(path));
}
