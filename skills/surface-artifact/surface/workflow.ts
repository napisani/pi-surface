import { Type } from "typebox";
import { defineSurfaceTool, defineWorkflow } from "../../../src/host/workflow.ts";
import { unansweredComments } from "../../../src/kit/docComments.ts";
import { docTools } from "../../../src/kit/docTools.ts";
import { parseAction, type ArtifactAction } from "./actions.ts";
import { ArtifactSession } from "./session.ts";
import { emptyState, type ArtifactState } from "./state.ts";

const problemsText = (problems: readonly string[]) => (problems.length ? `\nThese live blocks do not build; the page shows each error in its block. Fix them with surface_artifact_write:\n- ${problems.join("\n- ")}` : "");
/** After a write: fix what does not build, then answer the comments it was sent, then end the turn. */
function nextStep(problems: readonly string[], owed: string, end: string): string {
  if (problems.length) {
    return "";
  }
  return owed ? `\n${owed}` : end;
}
const owedText = (session: ArtifactSession, slug: string) => unansweredComments(session.state.artifacts[slug]?.comments ?? [], "surface_artifact_doc_comments", "artifact", slug);

const open = defineSurfaceTool({
  name: "surface_artifact_open",
  label: "Open artifact",
  opens: true,
  description:
    "Open an artifact on the artifact page, a live browser page, or start one: a markdown document that mixes prose with diagrams and live html/tsx blocks, which the user reads, comments on, edits and plays with. " +
    "Pass slug to open one, or title and markdown to start one. Without either, the error lists the artifacts that exist. Page actions arrive as 'Surface · artifact ·' messages.",
  promptSnippet: "surface_artifact_open: open or start a rich markdown artifact (prose, diagrams, live html/tsx blocks) on the artifact page",
  parameters: Type.Object({
    slug: Type.Optional(Type.String({ description: "The artifact's directory name, e.g. pricing-model." })),
    title: Type.Optional(Type.String({ description: "A new artifact's title; its slug comes from it unless slug is given." })),
    markdown: Type.Optional(Type.String({ description: "The document. Required to start one; on an existing artifact it writes a new version." })),
    note: Type.Optional(Type.String({ description: "One line for the version history: what this version is." })),
  }),
  async run(session: ArtifactSession, params) {
    const { url, artifact, created, path, problems } = await session.open(params);
    const owed = owedText(session, artifact.slug);
    const next = nextStep(problems, owed, "\nEnd your turn; the user's comments, questions and block messages arrive as messages.");
    return {
      text: `${created ? "Started" : "Opened"} ${url}\n${session.brief(artifact)}${problemsText(problems)}${next}`,
      details: { slug: artifact.slug, url, path, problems },
      terminate: problems.length === 0 && !owed,
    };
  },
});

const write = defineSurfaceTool({
  name: "surface_artifact_write",
  label: "Write artifact",
  description:
    "Write a new version of an artifact. Pass markdown to replace the whole document, or edits (exact, unique oldText and its replacement) for targeted changes. " +
    "TSX blocks are built first; build errors come back in the result and show in their block. Never edit artifact.md on disk directly: the page would not see it.",
  parameters: Type.Object({
    slug: Type.String(),
    markdown: Type.Optional(Type.String()),
    edits: Type.Optional(Type.Array(Type.Object({ oldText: Type.String({ minLength: 1 }), newText: Type.String() }), { minItems: 1 })),
    note: Type.String({ description: "One line for the version history and the page's conversation: what changed and why." }),
  }),
  async run(session: ArtifactSession, params) {
    const { version, problems, path } = await session.write(params.slug, { markdown: params.markdown, edits: params.edits, note: params.note });
    // Ending the turn here would leave the comments this revision answers stuck as "revising".
    const owed = owedText(session, params.slug);
    const next = nextStep(problems, owed, " End your turn.");
    return {
      text: `Wrote v${version.n} of ${params.slug} (${path}).${problemsText(problems)}${next}`,
      details: { slug: params.slug, version: version.n, problems },
      terminate: problems.length === 0 && !owed,
    };
  },
});

const reply = defineSurfaceTool({
  name: "surface_artifact_reply",
  label: "Artifact reply",
  description: "Answer the user, or a block's message, in the artifact's conversation without changing the document. Short markdown.",
  parameters: Type.Object({ slug: Type.String(), text: Type.String() }),
  run(session: ArtifactSession, params) {
    session.reply(params.slug, params.text);
    return { text: "Replied on the page. End your turn.", details: { slug: params.slug }, terminate: true };
  },
});

export default defineWorkflow<ArtifactState, ArtifactAction, ArtifactSession>({
  id: "artifact",
  title: "artifact",
  emptyState,
  parseAction,
  tools: [open, write, reply, ...docTools<ArtifactSession>("artifact")],
  create: (ctx) => new ArtifactSession(ctx),
  persistence: "own",
});
