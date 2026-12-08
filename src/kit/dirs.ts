// Directories a workflow keeps outside the checkout, under a root the user
// sets, one per slug: the slug rules, the root, and crash-safe writes.
import { randomBytes } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { SurfaceError } from "../host/workflow.ts";

const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;

export function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
}

/** Throws unless the slug is safe as one directory name. */
export function checkSlug(slug: string, what: string): void {
  if (!SLUG.test(slug)) {
    throw new SurfaceError(`"${slug}" is not a ${what} slug; use lowercase letters, digits and dashes`);
  }
}

/** A root from a setting, with ~ expanded; it must be absolute. */
export function expandRoot(root: string, setting: string): string {
  const expanded = root === "~" || root.startsWith("~/") ? join(homedir(), root.slice(1)) : root;
  if (!isAbsolute(expanded)) {
    throw new SurfaceError(`${setting} must be absolute or start with ~, got "${root}"`);
  }
  return resolve(expanded);
}

/** Writes through a temporary file and a rename, so a crash never leaves half a file. */
export async function writeAtomic(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.${randomBytes(4).toString("hex")}.tmp`;
  await writeFile(tmp, text);
  await rename(tmp, path);
}
