// An artifact's directory under the artifacts root: state.json (the source of
// truth), artifact.md (the current document, for people and other agents to
// read), and versions/NNNN.md, one file per version.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { Type } from "typebox";
import { decode, type Json } from "../../../src/host/decode.ts";
import { SurfaceError } from "../../../src/host/workflow.ts";
import { expandRoot, writeAtomic } from "../../../src/kit/dirs.ts";
import type { Artifact } from "./state.ts";

export const DEFAULT_ROOT = "~/Work/artifacts";

const Settings = Type.Object({ surface: Type.Optional(Type.Object({ artifacts: Type.Optional(Type.Object({ root: Type.Optional(Type.String({ minLength: 1 })) })) })) });

/** The artifacts root from surface.artifacts.root, with ~ expanded. */
export function artifactsRoot(settings: Json): string {
  return expandRoot(decode(Settings, settings, "settings").surface?.artifacts?.root ?? DEFAULT_ROOT, "surface.artifacts.root");
}

export const markdownPath = (root: string, slug: string) => join(root, slug, "artifact.md");
const versionPath = (root: string, slug: string, n: number) => join(root, slug, "versions", `${String(n).padStart(4, "0")}.md`);
const withNewline = (text: string) => (text.endsWith("\n") ? text : `${text}\n`);

export async function loadArtifact(root: string, slug: string): Promise<Artifact | undefined> {
  const text = await readFile(join(root, slug, "state.json"), "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") {
      return undefined;
    }
    throw error;
  });
  // SAFETY: only saveArtifact writes state.json, and it writes an Artifact.
  return text === undefined ? undefined : (JSON.parse(text) as Artifact);
}

/** Saves state.json and the current document beside it. */
export async function saveArtifact(root: string, artifact: Artifact): Promise<void> {
  await writeAtomic(join(root, artifact.slug, "state.json"), `${JSON.stringify(artifact, null, 2)}\n`);
  await writeAtomic(markdownPath(root, artifact.slug), withNewline(artifact.markdown));
}

export async function saveVersion(root: string, slug: string, n: number, markdown: string): Promise<void> {
  await writeAtomic(versionPath(root, slug, n), withNewline(markdown));
}

export async function readVersion(root: string, slug: string, n: number): Promise<string> {
  return readFile(versionPath(root, slug, n), "utf8").catch(() => {
    throw new SurfaceError(`${slug} has no version ${n}`);
  });
}

export interface Listed {
  slug: string;
  title: string;
  updatedAt: string;
}

/** The artifacts under the root, most recently changed first. */
export async function listArtifacts(root: string): Promise<Listed[]> {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const found = await Promise.all(entries.filter((e) => e.isDirectory()).map((e) => loadArtifact(root, e.name).catch(() => undefined)));
  return found
    .filter((a): a is Artifact => a !== undefined)
    .map((a) => ({ slug: a.slug, title: a.title, updatedAt: a.updatedAt }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
