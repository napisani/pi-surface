import { Type } from "typebox";
import { defineSurfaceTool } from "../../host/workflow.ts";
import { FINDING_DIMENSIONS, FIX_SIZES, TRIAGE_BUCKETS } from "../findings.ts";
import { opinionTools } from "../secondOpinions.ts";
import { Anchor, codeRefSchema, LabeledVisual } from "../schemas.ts";
import type { ReviewSession } from "./session.ts";
import { MAX_STEP_REFS } from "./state.ts";

const CodeRef = codeRefSchema(
  "Repository-relative path. May be outside the PR's files, e.g. an affected caller.",
  "Why this code matters to the finding, one line.",
);

const Triage = Type.Object(
  {
    bucket: Type.Union(
      TRIAGE_BUCKETS.map((b) => Type.Literal(b)),
      { description: "fix-now: Trivial/Small fix inside the diff's files. fix-now-expands: worth doing here though it grows the diff. defer: real, file a follow-up. skip: not worth acting on. Critical and High are never defer or skip." },
    ),
    fixSize: Type.Union(
      FIX_SIZES.map((s) => Type.Literal(s)),
      { description: "Trivial: one line or expression. Small: a few lines, same file. Moderate: new logic or a helper in a file the diff touches. Large: outside the diff or a refactor." },
    ),
    touches: Type.Array(Type.String(), { minItems: 1, description: "Repository-relative files the fix edits; any outside the diff make it expand scope." }),
    reason: Type.String({ description: "One sentence: severity, fix size, and why it landed in this bucket." }),
  },
  { description: "The mvr-suggestions verdict on this finding." },
);

const Score = Type.Object({ value: Type.Integer({ minimum: 1, maximum: 5 }), why: Type.String({ description: "One short line." }) });
const Scores = Type.Object(Object.fromEntries(FINDING_DIMENSIONS.map((d) => [d.id, Type.Object(Score.properties, { description: d.hint })])), {
  description: "1-5 per axis, 5 being the strongest case for fixing it in this diff: high impact, likely, certain, an easy, contained, safe and testable fix.",
});

const Finding = Type.Object({
  title: Type.String(),
  severity: Type.Union(["Critical", "High", "Medium", "Low"].map((s) => Type.Literal(s))),
  confidence: Type.Union(["High", "Medium", "Low"].map((s) => Type.Literal(s))),
  confidenceReason: Type.Optional(Type.String()),
  category: Type.String({ description: "The multi-valued-review lens, e.g. correctness-invariants." }),
  summary: Type.String({ description: "2-4 sentences: what the issue is and why it matters. Markdown." }),
  fix: Type.Optional(Type.String()),
  evidence: Type.Optional(Type.String({ description: "Verbatim quoted excerpt of the triggering code." })),
  verified: Type.Optional(Type.String()),
  primary: CodeRef,
  related: Type.Optional(Type.Array(CodeRef, { description: "Other code the reader needs: callers, the guard that is missing, the schema." })),
  visuals: Type.Optional(Type.Array(LabeledVisual, { description: "1-3 views that make the issue obvious, chosen per finding." })),
  triage: Triage,
  scores: Scores,
});

const status = defineSurfaceTool({
  name: "surface_review_status",
  label: "Review status",
  description:
    "Show progress on a review or walkthrough the page asked for, or mark it failed with the reason. Refused when that task is not running; it is not a progress line for other work such as change requests. Results themselves go through surface_review_findings and surface_review_walkthrough.",
  parameters: Type.Object({
    task: Type.Union([Type.Literal("review"), Type.Literal("walkthrough")]),
    status: Type.Union([Type.Literal("running"), Type.Literal("failed")]),
    note: Type.String({ description: "One short line, e.g. 'lenses running (6)' or why it failed." }),
  }),
  run(session: ReviewSession, params) {
    session.setTaskStatus(params.task, params.status, params.note);
    return { text: `${params.task}: ${params.status}: ${params.note}`, details: params };
  },
});

const findings = defineSurfaceTool({
  name: "surface_review_findings",
  label: "Review findings",
  description:
    "Publish a multi-valued review's verified, consolidated findings to the page, replacing earlier ones. Order findings Critical to Low as in the report; they are numbered F1.. in that order. " +
    "Every finding needs a primary code ref, a triage verdict and a score on every axis; add related refs and 1-3 visuals that explain it.",
  parameters: Type.Object({
    summary: Type.Object({
      intent: Type.String({ description: "The change's intent paragraph, or 'not determined'." }),
      risk: Type.Union([Type.Literal("Low"), Type.Literal("Medium"), Type.Literal("High")]),
      scope: Type.String({ description: "The report's Scope and Base lines, e.g. 'diff · 14 files · merge-base abc123..def456'." }),
    }),
    findings: Type.Array(Finding),
    dropped: Type.Optional(Type.Array(Type.Object({ severity: Type.String(), title: Type.String(), lens: Type.String(), reason: Type.String() }))),
    disagreements: Type.Optional(Type.Array(Type.String())),
  }),
  run(session: ReviewSession, params) {
    session.postFindings(params);
    return {
      text: `Published ${params.findings.length} findings to the review page. End your turn; the user acts on them from the page.`,
      details: { count: params.findings.length },
      terminate: true,
    };
  },
});

const commentDraft = defineSurfaceTool({
  name: "surface_review_comment_draft",
  label: "Review comment draft",
  description:
    "Write or revise a GitHub review comment draft on the page (PR reviews only). With commentId, replaces that draft's body (and anchor if given). Without it, creates a draft: from a finding (findingId; anchor defaults to its primary location, and a finding whose file is outside the diff becomes a PR-level comment that names the file and lines in its body) or at an explicit anchor. " +
    "Never posts to GitHub; only the user's click on the page does.",
  parameters: Type.Object({
    commentId: Type.Optional(Type.String({ description: "Existing draft to revise, e.g. C3." })),
    findingId: Type.Optional(Type.String({ description: "Finding this comment is drafted from, e.g. F2." })),
    anchor: Type.Optional(Anchor),
    body: Type.String({ description: "The comment as GitHub markdown. A ```suggestion block proposes replacement lines for the anchored range." }),
    note: Type.Optional(Type.String({ description: "One line for the user about this draft, shown beside it." })),
  }),
  run(session: ReviewSession, params) {
    const id = session.draftComment(params);
    return { text: `Draft ${id} is on the page.`, details: { commentId: id } };
  },
});

const findingReply = defineSurfaceTool({
  name: "surface_review_finding_reply",
  label: "Review finding reply",
  description: "Answer the user's question about a finding in its thread, optionally adding visuals to the finding.",
  parameters: Type.Object({
    findingId: Type.String(),
    text: Type.String({ description: "Short answer. Markdown." }),
    visuals: Type.Optional(Type.Array(LabeledVisual)),
  }),
  run(session: ReviewSession, params) {
    session.findingReply(params.findingId, params.text, params.visuals);
    return { text: `Replied in ${params.findingId}'s thread.`, details: { findingId: params.findingId } };
  },
});

const questionReply = defineSurfaceTool({
  name: "surface_review_question_reply",
  label: "Review question reply",
  description: "Answer the user's question about some code, a walkthrough step or the change in its thread on the page, optionally adding visuals.",
  parameters: Type.Object({
    questionId: Type.String({ description: "e.g. Q2" }),
    text: Type.String({ description: "Short, direct answer. Markdown." }),
    visuals: Type.Optional(Type.Array(LabeledVisual)),
  }),
  run(session: ReviewSession, params) {
    session.questionReply(params.questionId, params.text, params.visuals);
    return { text: `Answered ${params.questionId} on the page. End your turn.`, details: { questionId: params.questionId } };
  },
});

const walkthrough = defineSurfaceTool({
  name: "surface_review_walkthrough",
  label: "Review walkthrough",
  description:
    "Publish a guided tour of the changes to the page, replacing any earlier one. The page opens on the summary and its overview visual, then walks the steps in order, each one's explanation and visual above its code shown as focused diffs. Write for a reader who does not know this code.",
  parameters: Type.Object({
    title: Type.String({ description: "What the change does, in plain words." }),
    summary: Type.String({
      description:
        "Markdown for a reader new to this code. A short paragraph on why the change exists: the problem or goal, and what was true before it. Then a bullet list of what changes, one bullet per main piece. End with one line on the route the tour takes and anything it leaves out.",
    }),
    visual: Type.Optional(Type.Union(LabeledVisual.anyOf, { description: "An overview of the parts the change touches and how they connect, shown with the summary." })),
    steps: Type.Array(
      Type.Object({
        title: Type.String({ description: "The idea this step covers, e.g. 'Retries wait longer after each failure'." }),
        body: Type.String({ description: "Markdown, 3-6 plain sentences: what this code is for, what changed and why, and what the reader should check. Define any term the reader has not met yet." }),
        refs: Type.Array(CodeRef, {
          minItems: 1,
          maxItems: MAX_STEP_REFS,
          description: "The ranges that make up this step, in reading order: the change and the code it needs to be understood with, such as its caller or its test. Each ref shows only the diff hunks it overlaps.",
        }),
        visual: Type.Optional(Type.Union(LabeledVisual.anyOf, { description: "A diagram, table or call tree that shows this step's structure: data flow, state, before and after." })),
      }),
      { minItems: 1 },
    ),
  }),
  run(session: ReviewSession, params) {
    session.postWalkthrough(params);
    return { text: `Published a ${params.steps.length}-step walkthrough. End your turn.`, details: { steps: params.steps.length }, terminate: true };
  },
});

export const pinnedReviewTools = [status, findings, commentDraft, findingReply, questionReply, walkthrough, ...opinionTools<ReviewSession>("review")];
