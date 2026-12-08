import { createHash } from "node:crypto";
import type { PatchOp } from "../../../src/host/patch.ts";
import { SurfaceError, type SurfaceContext, type WorkflowSession } from "../../../src/host/workflow.ts";
import { checkSlug, slugify } from "../../../src/kit/dirs.ts";
import { isDocAction } from "../../../src/kit/docActions.ts";
import { updateDocComments, type CommentUpdate } from "../../../src/kit/docComments.ts";
import { createEditReporter, type EditReporter } from "../../../src/kit/docEdits.ts";
import type { DocSession } from "../../../src/kit/docTools.ts";
import { bundleForBlock, checkLiveBlocks } from "../../../src/kit/liveBlocks.ts";
import { artifactLine, resolveAction, type ArtifactAction } from "./actions.ts";
import { artifactsRoot, listArtifacts, loadArtifact, markdownPath, readVersion, saveArtifact, saveVersion } from "./files.ts";
import { addNote, annotationDoc, applyEdits, artifactDoc, artifactOf, listOpen, loadIntoState, newArtifact, rememberAnnotation, setWaiting, snapshotUserText, valuesSummary, writeVersion, type Artifact, type ArtifactState, type Version } from "./state.ts";

export interface OpenInput {
  slug?: string;
  title?: string;
  markdown?: string;
  note?: string;
}

export interface WriteInput {
  markdown?: string;
  edits?: { oldText: string; newText: string }[];
  note: string;
}

export interface Written {
  version: Version;
  problems: string[];
  path: string;
}

export class ArtifactSession implements WorkflowSession<ArtifactAction>, DocSession {
  readonly #ctx: SurfaceContext<ArtifactState>;
  readonly #edits: EditReporter<ArtifactAction>;

  constructor(ctx: SurfaceContext<ArtifactState>) {
    this.#ctx = ctx;
    this.#edits = createEditReporter((content, action) => {
      if (action.type === "doc.edit" && this.state.artifacts[action.docId]) {
        this.#snapshot(action.docId);
      }
      ctx.inform(content, action);
    });
  }

  get state(): ArtifactState {
    return this.#ctx.store.state;
  }

  get #root(): string {
    if (!this.state.root) {
      throw new SurfaceError("no artifact is open; call surface_artifact_open first");
    }
    return this.state.root;
  }

  path(slug: string): string {
    return markdownPath(this.#root, slug);
  }

  /** Commits ops on one artifact, then queues a save of it, and of the version it adds, to disk. */
  #commit(slug: string, ops: PatchOp[], version?: Version): void {
    if (!ops.length) {
      return;
    }
    this.#ctx.commit(ops);
    const root = this.#root;
    const snapshot = structuredClone(this.state.artifacts[slug]);
    this.#ctx.save(`${slug} under ${root}`, async () => {
      if (version) {
        await saveVersion(root, slug, version.n, snapshot.markdown);
      }
      await saveArtifact(root, snapshot);
    });
  }

  status(): string | undefined {
    const open = this.state.open.map((slug) => this.state.artifacts[slug]).filter((a): a is Artifact => a !== undefined);
    if (!open.length) {
      return undefined;
    }
    const waiting = open.filter((a) => a.waiting).length;
    return `${open.map((a) => `${a.slug} v${a.versions.at(-1)?.n ?? 0}`).join(", ")}${waiting ? ` · ${waiting} waiting on you` : ""}`;
  }

  async annotate(source: string, markdown: string, options?: { open?: boolean }): Promise<string> {
    if (!markdown.trim() || markdown.length > 400_000) {
      throw new SurfaceError("a review needs 1 to 400,000 characters of Markdown");
    }
    const id = createHash("sha256").update(JSON.stringify([source, markdown])).digest("hex");
    if (!this.state.annotations?.[id]) {
      this.#ctx.remember(rememberAnnotation(this.state, { id, source, markdown, comments: [] }));
    }
    return `${await this.#ctx.url(options)}#annotate=${id}`;
  }

  // ---- agent tools ----

  /** Opens an artifact, creating it when a title is given and none exists; markdown writes a new version. */
  async open(input: OpenInput): Promise<{ url: string; artifact: Artifact; created: boolean; path: string; problems: string[] }> {
    const root = artifactsRoot(this.#ctx.settings());
    const slug = input.slug ?? (input.title ? slugify(input.title) : "");
    if (!slug) {
      const listed = await listArtifacts(root);
      throw new SurfaceError(`name an artifact: pass slug to open one${listed.length ? ` (${listed.map((a) => `${a.slug}: ${a.title}`).join("; ")})` : ""}, or a title to start one under ${root}`);
    }
    checkSlug(slug, "artifact");
    const loaded = this.state.artifacts[slug] ?? (await loadArtifact(root, slug));
    if (!loaded && !input.title) {
      throw new SurfaceError(`no artifact "${slug}" under ${root}; pass a title to start it`);
    }
    if (!loaded && !input.markdown) {
      throw new SurfaceError("a new artifact needs its first markdown");
    }
    const artifact = loaded ?? newArtifact(slug, input.title!, this.#ctx.now());
    this.#ctx.remember(listOpen(this.state, root, slug));
    if (!this.state.artifacts[slug]) {
      this.#commit(slug, loadIntoState(artifact));
    }
    let problems = this.state.artifacts[slug].problems;
    if (input.markdown) {
      problems = (await this.write(slug, { markdown: input.markdown, note: input.note ?? (loaded ? "Rewritten" : "First draft") })).problems;
    }
    const url = `${await this.#ctx.url()}#a=${slug}`;
    return { url, artifact: this.state.artifacts[slug], created: !loaded, path: this.path(slug), problems };
  }

  async write(slug: string, input: WriteInput): Promise<Written> {
    const artifact = artifactOf(this.state, slug);
    if ((input.markdown === undefined) === (input.edits === undefined)) {
      throw new SurfaceError("pass either markdown (the whole document) or edits, not both");
    }
    // The user's unsaved typing becomes its own version before the agent's
    // lands on top of it.
    this.#edits.flush();
    const current = this.state.artifacts[slug];
    const markdown = input.markdown ?? applyEdits(current.markdown, input.edits!);
    const problems = await checkLiveBlocks(markdown);
    const { ops, version } = writeVersion(current, markdown, "agent", input.note, problems, this.#ctx.now());
    this.#commit(slug, ops, version);
    return { version, problems, path: this.path(artifact.slug) };
  }

  reply(slug: string, text: string): void {
    const artifact = artifactOf(this.state, slug);
    this.#commit(slug, addNote(artifact, { kind: "reply", text, at: this.#ctx.now() }, false, this.#ctx.now()));
  }

  answerDocComments(kind: string, id: string, updates: CommentUpdate[]): void {
    if (kind === "annotation") {
      this.#ctx.remember(updateDocComments(annotationDoc(this.state, id), updates, this.#ctx.now()));
      return;
    }
    if (kind !== "artifact") {
      throw new SurfaceError(`docKind is "artifact" here, not "${kind}"`);
    }
    const artifact = artifactOf(this.state, id);
    this.#commit(id, [...updateDocComments(artifactDoc(artifact, this.path(id)), updates, this.#ctx.now()), ...setWaiting(artifact, false)]);
  }

  /** What the agent needs to pick an artifact up: where it is, what is open on it, and what its blocks hold. */
  brief(artifact: Artifact): string {
    const open = artifact.comments.filter((c) => c.status === "pending" || c.status === "needs-input").length;
    return [artifactLine(artifact, this.path(artifact.slug)), open ? `${open} comment${open === 1 ? "" : "s"} still open on the page.` : "", valuesSummary(artifact)].filter(Boolean).join("\n");
  }

  // ---- page ----

  #snapshot(slug: string): void {
    const artifact = this.state.artifacts[slug];
    const { ops, version } = snapshotUserText(artifact, this.#ctx.now());
    this.#commit(slug, ops, version);
  }

  async handleAction(action: ArtifactAction): Promise<void> {
    if (action.type === "version.restore") {
      await this.#restoreVersion(action.slug, action.n, action);
      return;
    }
    const { ops, message, edited } = resolveAction(this.state, action, this.#ctx.now(), (slug) => this.path(slug));
    if (isDocAction(action) && action.docKind === "annotation") {
      this.#ctx.remember(ops);
      if (message) {
        this.#ctx.notifyAgent(message, action);
      }
      return;
    }
    const slug = action.type === "ask" ? action.slug : action.docId;
    this.#commit(slug, ops);
    if (edited) {
      this.#edits.edited(`artifact:${slug}`, edited, action, artifactLine(this.state.artifacts[slug], this.path(slug)));
    }
    if (message) {
      this.#ctx.notifyAgent(message, action);
    }
  }

  async #restoreVersion(slug: string, n: number, action: ArtifactAction): Promise<void> {
    const artifact = artifactOf(this.state, slug);
    this.#edits.flush();
    const markdown = await readVersion(this.#root, slug, n);
    const { ops, version } = writeVersion(artifact, markdown, "user", `Restored v${n}`, await checkLiveBlocks(markdown), this.#ctx.now());
    this.#commit(slug, ops, version);
    this.#ctx.inform(`the user restored v${n} of the artifact as v${version.n}\n${artifactLine(this.state.artifacts[slug], this.path(slug))}\nRead it before you next change it.`, action);
  }

  routes = {
    /** A live TSX block's bundle, as JSON: { ok, js } or { ok, error }. */
    bundle: async (query: URLSearchParams) => {
      const slug = query.get("slug") ?? "";
      const n = Number(query.get("v") ?? "0");
      const artifact = artifactOf(this.state, slug);
      const markdown = n && n !== artifact.versions.at(-1)?.n ? await readVersion(this.#root, slug, n) : artifact.markdown;
      return JSON.stringify(await bundleForBlock(markdown, query.get("block") ?? ""));
    },
    /** An earlier version's markdown. */
    version: async (query: URLSearchParams) => {
      const slug = query.get("slug") ?? "";
      artifactOf(this.state, slug);
      return readVersion(this.#root, slug, Number(query.get("n")));
    },
  };

  /** Reloads the artifacts this session had open before Pi restarted. */
  async restore(): Promise<void> {
    const root = this.state.root;
    if (!root) {
      return;
    }
    const loaded = await Promise.all(this.state.open.map((slug) => loadArtifact(root, slug)));
    for (const artifact of loaded) {
      if (artifact) {
        this.#ctx.commit(loadIntoState(artifact));
      }
    }
  }

  async close(): Promise<void> {
    this.#edits.flush();
  }
}

