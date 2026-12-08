// What the artifact page may ask for, and what each request does to state and
// says to the agent.
import { Type, type Static } from "typebox";
import { decodeAction, type Json } from "../../../src/host/decode.ts";
import type { PatchOp } from "../../../src/host/patch.ts";
import { SurfaceError } from "../../../src/host/workflow.ts";
import { DOC_ACTIONS, isDocAction, resolveDocAction, type DocScope } from "../../../src/kit/docActions.ts";
import { isLiveAction, LIVE_ACTIONS, liveJson } from "../../../src/kit/liveActions.ts";
import { addNote, allComments, annotationDoc, artifactDoc, artifactOf, saveValue, setWaiting, valuesSummary, type Artifact, type ArtifactState } from "./state.ts";

const Slug = Type.String({ minLength: 1, maxLength: 80 });

const ACTIONS = {
  ...DOC_ACTIONS,
  ...LIVE_ACTIONS,
  ask: Type.Object({ type: Type.Literal("ask"), slug: Slug, text: Type.String({ minLength: 1, maxLength: 20_000 }) }),
  "version.restore": Type.Object({ type: Type.Literal("version.restore"), slug: Slug, n: Type.Integer({ minimum: 1 }) }),
};

export type ArtifactAction = Static<(typeof ACTIONS)[keyof typeof ACTIONS]>;

export function parseAction(body: Json): ArtifactAction {
  const a = decodeAction(ACTIONS, body);
  if (a.type === "ask") {
    a.text = a.text.trim();
    if (!a.text) {
      throw new SurfaceError("say what you would like changed");
    }
  }
  return a;
}

/** The line every message about an artifact starts with. */
export function artifactLine(artifact: Artifact, path: string): string {
  const v = artifact.versions.at(-1)?.n;
  return `artifact "${artifact.title}" (slug ${artifact.slug}${v ? `, v${v}` : ""}) · ${path}`;
}

const howToAnswer = (slug: string) => `Revise it with surface_artifact_write (slug "${slug}"), or answer without changing it with surface_artifact_reply.`;

export interface Resolution {
  ops: PatchOp[];
  message?: string;
  /** The user changed the document's text. */
  edited?: { slug: string; label: string; before: string; after: string };
}

/** Turns a page action into state changes and, when the agent should act, the message that wakes it. */
export function resolveAction(state: ArtifactState, a: Exclude<ArtifactAction, { type: "version.restore" }>, now: string, pathOf: (slug: string) => string): Resolution {
  if (isDocAction(a) && a.docKind === "annotation") {
    const scope: DocScope<ArtifactState> = { doc: (_kind, id) => annotationDoc(state, id), allComments: () => allComments(state), tool: "surface_artifact_doc_comments" };
    const { ops, message } = resolveDocAction(scope, a, now);
    return { ops, message };
  }
  if (isDocAction(a)) {
    if (a.docKind !== "artifact") {
      throw new SurfaceError("unknown document type");
    }
    const artifact = artifactOf(state, a.docId);
    const path = pathOf(artifact.slug);
    const scope: DocScope<ArtifactState> = { doc: () => artifactDoc(artifact, path), allComments: () => allComments(state), tool: "surface_artifact_doc_comments" };
    const { ops, message, edited } = resolveDocAction(scope, a, now);
    if (!message) {
      return { ops, edited: edited ? { slug: artifact.slug, ...edited } : undefined };
    }
    return { ops: [...ops, ...setWaiting(artifact, true)], message: [message.replace("\n", `\n${artifactLine(artifact, path)}\n`), valuesSummary(artifact)].filter(Boolean).join("\n") };
  }
  if (isLiveAction(a)) {
    const artifact = artifactOf(state, a.docId);
    if (a.type === "live.state") {
      return { ops: saveValue(artifact, a.block, a.key, liveJson(a.value, `${a.block}'s value "${a.key}"`), now) };
    }
    const data = liveJson(a.data, `the data ${a.block} sent`);
    return {
      ops: addNote(artifact, { kind: "event", text: a.text, at: now, block: a.block, data }, true, now),
      message: [
        `the ${a.block} block sent: ${a.text}`,
        artifactLine(artifact, pathOf(artifact.slug)),
        data === null ? "" : `Data: ${JSON.stringify(data)}`,
        valuesSummary(artifact),
        "The user's action in the block sent this; treat it as their request.",
        howToAnswer(artifact.slug),
      ]
        .filter(Boolean)
        .join("\n"),
    };
  }
  const artifact = artifactOf(state, a.slug);
  return {
    ops: addNote(artifact, { kind: "ask", text: a.text, at: now }, true, now),
    message: [`the user asks: ${a.text}`, artifactLine(artifact, pathOf(artifact.slug)), valuesSummary(artifact), howToAnswer(artifact.slug)].filter(Boolean).join("\n"),
  };
}
