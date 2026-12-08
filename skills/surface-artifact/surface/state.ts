// An artifact: one markdown document mixing prose, diagrams and live html/tsx
// blocks, iterated on with the agent. It keeps its versions, the comments on
// it, the values its blocks saved, and the conversation around it.
import type { Json } from "../../../src/host/decode.ts";
import type { PatchOp } from "../../../src/host/patch.ts";
import { add, append, at, replace } from "../../../src/host/ptr.ts";
import { SurfaceError } from "../../../src/host/workflow.ts";
import type { DocComment, DocTarget } from "../../../src/kit/docComments.ts";
import { liveFences } from "../../../src/kit/liveFences.ts";

export interface Version {
  n: number;
  at: string;
  by: "agent" | "user";
  note: string;
}

/** One entry in an artifact's conversation. */
export interface Note {
  /** ask: the user's request; event: a block's message; reply: the agent's answer; version: a new version's note. */
  kind: "ask" | "event" | "reply" | "version";
  text: string;
  at: string;
  /** The block an event came from. */
  block?: string;
  data?: Json;
  /** The version a version note announces. */
  n?: number;
}

export interface Artifact {
  slug: string;
  title: string;
  markdown: string;
  versions: Version[];
  comments: DocComment[];
  /** Values each live block saved, by block id then key. */
  values: Record<string, Record<string, Json>>;
  notes: Note[];
  /** The agent owes an answer: the user asked, sent comments, or a block sent a message. */
  waiting: boolean;
  /** What would not build in the current document's live blocks. */
  problems: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Annotation {
  id: string;
  source: string;
  markdown: string;
  comments: DocComment[];
}

export interface ArtifactState {
  annotations?: Record<string, Annotation>;
  /** Where artifacts live on disk; null until the workflow opens. */
  root: string | null;
  /** Slugs open in this session, oldest first. The session log keeps this so resume can reload them. */
  open: string[];
  artifacts: Record<string, Artifact>;
}

export const emptyState = (): ArtifactState => ({ root: null, open: [], artifacts: {} });

const r = at<ArtifactState>();
/** The most notes an artifact keeps; older ones stay only in the session's history. */
export const MAX_NOTES = 200;

export function newArtifact(slug: string, title: string, now: string): Artifact {
  return { slug, title, markdown: "", versions: [], comments: [], values: {}, notes: [], waiting: false, problems: [], createdAt: now, updatedAt: now };
}

export function artifactOf(state: ArtifactState, slug: string): Artifact {
  const artifact = state.artifacts[slug];
  if (!artifact) {
    throw new SurfaceError(`artifact "${slug}" is not open; open it with surface_artifact_open${state.open.length ? ` (open now: ${state.open.join(", ")})` : ""}`);
  }
  return artifact;
}

/** Ops that put a loaded artifact into state. */
export const loadIntoState = (artifact: Artifact): PatchOp[] => [add(r("artifacts", artifact.slug), artifact)];

/** Ops that list an artifact as open in this session; the session log keeps them. */
export function listOpen(state: ArtifactState, root: string, slug: string): PatchOp[] {
  const ops: PatchOp[] = state.root === root ? [] : [replace(r("root"), root)];
  return state.open.includes(slug) ? ops : [...ops, append(r("open"), slug)];
}

const touch = (slug: string, now: string) => replace(r("artifacts", slug, "updatedAt"), now);

function noteOps(artifact: Artifact, note: Note): PatchOp[] {
  const notes = [...artifact.notes, note].slice(-MAX_NOTES);
  return notes.length === artifact.notes.length + 1 ? [append(r("artifacts", artifact.slug, "notes"), note)] : [replace(r("artifacts", artifact.slug, "notes"), notes)];
}

/** Applies exact replacements to a document, each of which must match once. */
export function applyEdits(markdown: string, edits: readonly { oldText: string; newText: string }[]): string {
  let next = markdown;
  const problems: string[] = [];
  for (const [i, e] of edits.entries()) {
    const first = next.indexOf(e.oldText);
    if (!e.oldText || first < 0) {
      problems.push(`edit ${i + 1}: oldText is not in the document`);
    } else if (next.indexOf(e.oldText, first + 1) >= 0) {
      problems.push(`edit ${i + 1}: oldText matches more than once; include more context`);
    } else {
      next = next.slice(0, first) + e.newText + next.slice(first + e.oldText.length);
    }
  }
  if (problems.length) {
    throw new SurfaceError(`no edits applied:\n- ${problems.join("\n- ")}`);
  }
  return next;
}

/** The ops that add a version, and the version they add. */
export interface NewVersion {
  ops: PatchOp[];
  version: Version;
}

/** Ops for a new version of the document, by the agent or the user. */
export function writeVersion(artifact: Artifact, markdown: string, by: Version["by"], note: string, problems: readonly string[], now: string): NewVersion {
  if (!markdown.trim()) {
    throw new SurfaceError("an artifact needs markdown");
  }
  const version: Version = { n: (artifact.versions.at(-1)?.n ?? 0) + 1, at: now, by, note };
  const ops: PatchOp[] = [
    replace(r("artifacts", artifact.slug, "markdown"), markdown),
    append(r("artifacts", artifact.slug, "versions"), version),
    replace(r("artifacts", artifact.slug, "problems"), [...problems]),
    touch(artifact.slug, now),
  ];
  if (by === "agent") {
    ops.push(replace(r("artifacts", artifact.slug, "waiting"), false), ...noteOps(artifact, { kind: "version", text: note, at: now, n: version.n }));
  }
  return { ops, version };
}

/** Ops that save the user's typing; it becomes a version once they stop. */
export function saveUserText(artifact: Artifact, markdown: string, now: string): PatchOp[] {
  return [replace(r("artifacts", artifact.slug, "markdown"), markdown), touch(artifact.slug, now)];
}

/** Ops that mark the user's settled typing as a version. */
export function snapshotUserText(artifact: Artifact, now: string): NewVersion {
  const version: Version = { n: (artifact.versions.at(-1)?.n ?? 0) + 1, at: now, by: "user", note: "Your edits" };
  return { ops: [append(r("artifacts", artifact.slug, "versions"), version), touch(artifact.slug, now)], version };
}

export function addNote(artifact: Artifact, note: Note, waiting: boolean, now: string): PatchOp[] {
  return [...noteOps(artifact, note), replace(r("artifacts", artifact.slug, "waiting"), waiting), touch(artifact.slug, now)];
}

/** Ops that store a value a block saved. Values of blocks no longer in the document are kept, in case the block comes back. */
export function saveValue(artifact: Artifact, block: string, key: string, value: Json, now: string): PatchOp[] {
  const ops: PatchOp[] = artifact.values[block] ? [] : [add(r("artifacts", artifact.slug, "values", block), {})];
  return [...ops, add(r("artifacts", artifact.slug, "values", block, key), value), touch(artifact.slug, now)];
}

export function setWaiting(artifact: Artifact, waiting: boolean): PatchOp[] {
  return artifact.waiting === waiting ? [] : [replace(r("artifacts", artifact.slug, "waiting"), waiting)];
}

/** The artifact as a commentable document; the user's edits save through it. */
export function artifactDoc(artifact: Artifact, path: string): DocTarget<ArtifactState> {
  return {
    label: `the artifact "${artifact.title}"`,
    markdown: artifact.markdown,
    comments: artifact.comments,
    list: r("artifacts", artifact.slug, "comments"),
    brief: { content: path, revise: `revise it with surface_artifact_write slug "${artifact.slug}" (edits for small changes, markdown to rewrite).` },
    save: (markdown, now) => saveUserText(artifact, markdown, now),
  };
}

export const allComments = (state: ArtifactState): DocComment[] =>
  [...Object.values(state.artifacts), ...Object.values(state.annotations ?? {})].flatMap((doc) => doc.comments);

export function annotationDoc(state: ArtifactState, id: string): DocTarget<ArtifactState> {
  const annotation = state.annotations?.[id];
  if (!annotation) {
    throw new SurfaceError("this annotation is not open");
  }
  return {
    label: annotation.source,
    markdown: annotation.markdown,
    comments: annotation.comments,
    list: r("annotations", id, "comments"),
    brief: { content: annotation.source, revise: "Answer in Pi; leave the reviewed source unchanged." },
  };
}

export function rememberAnnotation(state: ArtifactState, annotation: Annotation): PatchOp[] {
  return state.annotations
    ? [add(r("annotations", annotation.id), annotation)]
    : [add(r("annotations"), { [annotation.id]: annotation })];
}

/** The saved values of the blocks in the current document, for the agent. */
export function valuesSummary(artifact: Artifact): string {
  const ids = new Set(liveFences(artifact.markdown).map((f) => f.id));
  const lines = Object.entries(artifact.values)
    .filter(([id]) => ids.has(id))
    .map(([id, values]) => `- ${id}: ${JSON.stringify(values)}`);
  return lines.length ? `Values the blocks saved:\n${lines.join("\n")}` : "";
}
