import { Type, type Static, type TProperties } from "typebox";
import { decodeAction, inArea, trimmed, type Json } from "../../host/decode.ts";
import { applyPatch, type PatchOp } from "../../host/patch.ts";
import { SurfaceError } from "../../host/workflow.ts";
import type { Anchor } from "../code.ts";
import type { Finding } from "../findings.ts";
import type { TargetInfo } from "../opinion.ts";
import { isOpinionAction, OPINION_ACTIONS, resolveOpinionAction, type OpinionScope } from "../secondOpinions.ts";
import { Anchor as AnchorSchema, codeRefSchema } from "../schemas.ts";
import {
  addComment,
  addFindingMessage,
  commentOf,
  deleteComment,
  dismissFinding,
  editComment,
  findingAnchor,
  findingCommentAnchor,
  findingCommentBody,
  findingOf,
  inDiff,
  permalink,
  refLabel,
  moveComment,
  setAssisting,
  startPosting,
  startTask,
  startVerdict,
  stopTask,
  addQuestionMessage,
  addRequest,
  askQuestion,
  deleteRequest,
  editRequest,
  followUpRequest,
  recallRequests,
  requestOf,
  sendRequests,
  type ChangeRequest,
  opinionsPtr,
  questionOf,
  resolveQuestion as resolveQuestionThread,
  type DraftComment,
  type QuestionThread,
  type ReviewState,
} from "./state.ts";

const MAX_TEXT = 20_000;
const MAX_IDS = 50;

const Id = Type.String({ minLength: 1, maxLength: 200 });
const Text = Type.String({ minLength: 1, maxLength: MAX_TEXT });
const OptionalText = Type.Optional(Type.String({ maxLength: MAX_TEXT }));
const Ids = Type.Array(Id, { minItems: 1, maxItems: MAX_IDS });
const action = <T extends string, P extends TProperties>(type: T, properties: P) => Type.Object({ type: Type.Literal(type), ...properties });

/** What the page may ask for, one schema per action type. Anything else is rejected before it touches state. */
const ACTIONS = {
  "comment.create": action("comment.create", {
    anchor: AnchorSchema,
    body: Type.String({ maxLength: MAX_TEXT }),
    inReplyTo: Type.Optional(Type.Integer({ minimum: 1 })),
    then: Type.Optional(Type.Union([Type.Literal("post"), Type.Object({ assist: Text })])),
  }),
  "comment.edit": action("comment.edit", { commentId: Id, body: Text }),
  "comment.move": action("comment.move", { commentId: Id, anchor: AnchorSchema }),
  "comment.delete": action("comment.delete", { commentId: Id }),
  "comment.post": action("comment.post", { commentId: Id }),
  "comment.assist": action("comment.assist", { commentId: Id, instruction: Text }),
  "comment.stopAssist": action("comment.stopAssist", { commentId: Id }),
  "finding.draft": action("finding.draft", { findingId: Id }),
  "finding.dismiss": action("finding.dismiss", { findingId: Id, dismissed: Type.Boolean() }),
  "finding.ask": action("finding.ask", { findingId: Id, text: Text }),
  "findings.autoComment": action("findings.autoComment", { findingIds: Ids, instruction: OptionalText }),
  "review.run": action("review.run", { focus: OptionalText }),
  "walkthrough.run": action("walkthrough.run", { focus: OptionalText }),
  "question.ask": action("question.ask", { ref: Type.Optional(codeRefSchema("A file at that revision.", "Unused.")), stepId: Type.Optional(Id), text: Text }),
  "question.followUp": action("question.followUp", { questionId: Id, text: Text }),
  "question.resolve": action("question.resolve", { questionId: Id, resolved: Type.Boolean() }),
  "request.create": action("request.create", { anchor: Type.Optional(AnchorSchema), anchorText: OptionalText, body: Text }),
  "request.edit": action("request.edit", { requestId: Id, body: Text }),
  "request.delete": action("request.delete", { requestId: Id }),
  "request.followUp": action("request.followUp", { requestId: Id, text: Text }),
  "requests.send": action("requests.send", {}),
  "requests.recall": action("requests.recall", {}),
  "findings.request": action("findings.request", { findingIds: Ids }),
  "task.stop": action("task.stop", { task: Type.Enum(["review", "walkthrough"]) }),
  "pr.review": action("pr.review", { event: Type.Enum(["APPROVE", "REQUEST_CHANGES", "COMMENT"]), body: Type.String({ maxLength: MAX_TEXT }) }),
  refresh: action("refresh", {}),
  ...OPINION_ACTIONS,
};

export type PageAction = Static<(typeof ACTIONS)[keyof typeof ACTIONS]>;

/** Work the session does after committing an action's ops. */
export type Effect = { kind: "post"; commentId: string } | { kind: "verdict" } | { kind: "refresh" } | { kind: "anchorText"; requestId: string };

export interface AgentMessage {
  content: string;
  details: PageAction;
}

/** A start line at or past the end line names one line, so it is dropped. */
function normalizeAnchor(anchor: Anchor): void {
  if (anchor.startLine !== undefined && anchor.startLine >= anchor.line) {
    delete anchor.startLine;
  }
}

/** Decodes a page action, then trims its text and drops blank optional fields. */
export function parseAction(body: Json): PageAction {
  const a = decodeAction(ACTIONS, body);
  switch (a.type) {
    case "comment.create":
      normalizeAnchor(a.anchor);
      if (a.then !== undefined && a.then !== "post") {
        a.then.assist = a.then.assist.trim();
      }
      break;
    case "comment.move":
      normalizeAnchor(a.anchor);
      break;
    case "comment.assist":
      a.instruction = a.instruction.trim();
      break;
    case "finding.ask":
    case "question.followUp":
    case "request.followUp":
    case "question.ask":
      a.text = a.text.trim();
      break;
    case "findings.autoComment":
      a.findingIds = [...new Set(a.findingIds)];
      a.instruction = trimmed(a.instruction);
      if (a.instruction === undefined) {
        delete a.instruction;
      }
      break;
    case "review.run":
    case "walkthrough.run":
      a.focus = trimmed(a.focus);
      if (a.focus === undefined) {
        delete a.focus;
      }
      break;
    case "request.create":
      a.body = a.body.trim();
      if (a.anchor) {
        normalizeAnchor(a.anchor);
      }
      break;
    case "findings.request":
      a.findingIds = [...new Set(a.findingIds)];
      break;
    case "pr.review":
      a.body = a.body.trim();
      break;
    default:
      break;
  }
  return a;
}

const where = (a: Anchor) => `${a.path}:${a.startLine ? `${a.startLine}-` : ""}${a.line} (${a.side})`;
const quote = (body: string) => (body.trim() ? body.split("\n").map((l) => `> ${l}`).join("\n") : "> (empty)");

/** The diff the agent should read, as a command it can run in the worktree. */
export function diffCommand(state: ReviewState): string {
  const t = state.target!;
  return t.mode === "live"
    ? `git diff ${t.mergeBase} (the working tree against the merge base with ${t.baseRef}; untracked files count as added: git ls-files --others --exclude-standard)`
    : `git diff ${t.mergeBase}...${t.head}`;
}

function prLine(state: ReviewState): string {
  const t = state.target!;
  const what = state.pr ? `${state.pr.owner}/${state.pr.repo}#${state.pr.number} "${state.pr.title}"` : `local changes on ${t.branch || "a detached HEAD"}`;
  return `${what} · ${t.repository === "bare" ? "bare Git cache" : "worktree"} ${t.worktree} · ${t.mode} · base ${t.baseRef} (${t.mergeBase.slice(0, 12)})`;
}

function findingLine(f: Finding): string {
  return `- ${f.id} [${f.severity}] ${f.title} · ${refLabel(f.primary)} · ${f.category}${f.triage ? ` · triaged ${f.triage.bucket}` : ""}`;
}

function assistMessage(state: ReviewState, comment: DraftComment, instruction: string, prefix: string): string {
  const origin = comment.origin;
  const finding = origin.kind === "finding" ? state.review.findings.find((f) => f.id === origin.findingId) : undefined;
  return [
    `comment assist · ${comment.id} on ${comment.anchor ? where(comment.anchor) : "the PR's conversation (a PR-level comment; keep the file and line references)"}`,
    `Review: ${prLine(state)}`,
    `Request: ${instruction}`,
    "Current draft:",
    quote(comment.body),
    ...(finding ? ["", "Drafted from finding:", findingLine(finding), finding.summary] : []),
    "",
    `Read the code it is about, then write the new body with ${prefix}_comment_draft (commentId "${comment.id}"). Do not post; the user posts from the page.`,
  ].join("\n");
}

function questionMessage(state: ReviewState, q: QuestionThread, prefix: string): string {
  const about = q.ref ? ` about ${q.ref.path}:${q.ref.startLine}${q.ref.endLine > q.ref.startLine ? `-${q.ref.endLine}` : ""} (${q.ref.rev})` : " about the PR";
  const step = q.stepTitle ? ` · walkthrough step "${q.stepTitle}"` : "";
  const earlier = q.messages.slice(0, -1).map((m) => `${m.role === "user" ? "user" : "you"}: ${m.text}`);
  return [
    `question ${q.id}${about}${step}`,
    `Review: ${prLine(state)}`,
    ...(earlier.length ? ["Thread so far:", ...earlier] : []),
    `Question: ${q.messages[q.messages.length - 1].text}`,
    "",
    `Read the code, then answer with ${prefix}_question_reply (questionId "${q.id}"). Add a visual when a diagram, table or call tree explains it better than words.`,
  ].join("\n");
}

function requestLines(r: ChangeRequest): string[] {
  const where = r.anchor ? `${r.anchor.path}:${r.anchor.startLine ? `${r.anchor.startLine}-` : ""}${r.anchor.line} (${r.anchor.side === "RIGHT" ? "current code" : "removed code"})` : "the change as a whole";
  const line = r.anchorText !== undefined ? ` · the line read: ${JSON.stringify(r.anchorText.trim())}` : "";
  return [`- ${r.id} at ${where}${line}`, ...r.messages.map((m) => `  ${m.role === "user" ? "user" : "you"}: ${m.text}`)];
}

function sendMessage(state: ReviewState, round: number, ids: string[]): string {
  const requests = ids.map((id) => requestOf(state, id));
  return [
    `change requests, round ${round}`,
    `Review: ${prLine(state)}`,
    ...requests.flatMap(requestLines),
    "",
    "Make each change in the worktree, keeping it to what its request asks. Line numbers are from before your edits; the quoted line text finds the spot if they moved.",
    "Then call surface_review_request_update once, covering every request above: done, declined (say why), or needs-input (ask your question), each with a one-line reply. Give the new anchor when a change moved the lines it was about.",
  ].join("\n");
}

/** What one page action does: state changes, the message that wakes the agent, and GitHub work for the session. */
export interface Resolution {
  ops: PatchOp[];
  message?: AgentMessage;
  effect?: Effect;
}

type ActionOf<T> = Extract<PageAction, { type: T }>;

function resolveComment(state: ReviewState, action: ActionOf<`comment.${string}`>, now: string, prefix: string): Resolution {
  switch (action.type) {
    case "comment.create": {
      const { ops, id } = addComment(state, { anchor: action.anchor, body: action.body, inReplyTo: action.inReplyTo }, now);
      if (!action.then) {
        return { ops };
      }
      const after = applyPatch(structuredClone(state), ops);
      if (action.then === "post") {
        return { ops: [...ops, ...startPosting(after, id)], effect: { kind: "post", commentId: id } };
      }
      const comment = commentOf(after, id);
      return { ops: [...ops, ...setAssisting(after, id, true)], message: { content: assistMessage(after, comment, action.then.assist, prefix), details: action } };
    }
    case "comment.edit":
      return { ops: editComment(state, action.commentId, action.body, now) };
    case "comment.move":
      return { ops: moveComment(state, action.commentId, action.anchor, now) };
    case "comment.delete":
      return { ops: deleteComment(state, action.commentId) };
    case "comment.post":
      return { ops: startPosting(state, action.commentId), effect: { kind: "post", commentId: action.commentId } };
    case "comment.assist": {
      const comment = commentOf(state, action.commentId);
      return { ops: setAssisting(state, comment.id, true), message: { content: assistMessage(state, comment, action.instruction, prefix), details: action } };
    }
    case "comment.stopAssist":
      return { ops: setAssisting(state, action.commentId, false) };
  }
}

function resolveFinding(state: ReviewState, action: ActionOf<`finding${string}`>, now: string, prefix: string): Resolution {
  switch (action.type) {
    case "finding.draft": {
      const finding = findingOf(state, action.findingId);
      const origin = { kind: "finding" as const, findingId: finding.id, findingTitle: finding.title };
      return { ops: addComment(state, { anchor: findingCommentAnchor(state, finding), body: findingCommentBody(state, finding), origin }, now).ops };
    }
    case "finding.dismiss":
      return { ops: dismissFinding(state, action.findingId, action.dismissed) };
    case "finding.ask": {
      const finding = findingOf(state, action.findingId);
      return {
        ops: addFindingMessage(state, finding.id, { role: "user", text: action.text, at: now }),
        message: {
          content: [
            `question about ${finding.id}`,
            `Review: ${prLine(state)}`,
            findingLine(finding),
            `Question: ${action.text}`,
            "",
            `Answer with ${prefix}_finding_reply (findingId "${finding.id}"). Add a visual there when a diagram, table or call tree explains it better than words.`,
          ].join("\n"),
          details: action,
        },
      };
    }
    case "findings.autoComment": {
      const findings = action.findingIds.map((id) => findingOf(state, id));
      const pr = state.pr;
      const outside = pr ? findings.filter((f) => !findingCommentAnchor(state, f)) : [];
      return {
        ops: [],
        message: {
          content: [
            `draft comments for ${findings.length} finding${findings.length === 1 ? "" : "s"}`,
            `Review: ${prLine(state)}`,
            ...findings.map(findingLine),
            ...(action.instruction ? [`Instruction: ${action.instruction}`] : []),
            "",
            `Draft one review comment per finding with ${prefix}_comment_draft (findingId set; anchor defaults to the finding's primary location).`,
            ...(outside.length && pr
              ? [
                  "These findings sit in files outside the diff, so leave anchor out and they become PR-level comments. Start each body with the file and lines (`path:start-end`) and end it with the link:",
                  ...outside.map((f) => `- ${f.id}: ${permalink(pr, f.primary)}`),
                ]
              : []),
            "Do not post; the drafts appear on the page for the user to edit and post.",
          ].join("\n"),
          details: action,
        },
      };
    }
    case "findings.request":
      return { ops: requestFixes(state, action.findingIds, now) };
  }
}

/** One change request per finding, each applied before the next so their ids run in order. */
function requestFixes(state: ReviewState, findingIds: string[], now: string): PatchOp[] {
  let working = state;
  const ops: PatchOp[] = [];
  for (const id of findingIds) {
    const finding = findingOf(working, id);
    const origin = { kind: "finding" as const, findingId: finding.id, findingTitle: finding.title };
    const fix = finding.fix ? ` ${finding.fix}` : "";
    const anchor = findingAnchor(finding);
    // A finding about a file the diff doesn't touch can't anchor in it; name the place in the text instead.
    const created = inDiff(working, anchor.path)
      ? addRequest(working, { anchor, body: `Fix ${finding.id}: ${finding.title}.${fix}`, origin }, now)
      : addRequest(working, { body: `Fix ${finding.id} at ${anchor.path}:${anchor.line}: ${finding.title}.${fix}`, origin }, now);
    ops.push(...created.ops);
    working = applyPatch(structuredClone(working), created.ops);
  }
  return ops;
}

function resolveTask(state: ReviewState, action: ActionOf<"review.run" | "walkthrough.run">, now: string, prefix: string): Resolution {
  const review = action.type === "review.run";
  const ask = review
    ? `Run the multi-valued-review skill over this diff (${diffCommand(state)} in the ${state.target?.repository === "bare" ? "Git cache" : "worktree"}), then publish with ${prefix}_findings. Give every finding its code refs, the visuals that explain it, a triage verdict and a score on every axis, per the shared findings rubric linked from the workflow instructions.`
    : `Write a guided tour of these changes (${diffCommand(state)}) and publish it with ${prefix}_walkthrough.`;
  return {
    ops: startTask(state, review ? "review" : "walkthrough", action.focus, now),
    message: {
      content: [review ? "run the multi-valued review" : "generate a walkthrough", `Review: ${prLine(state)}`, ...(action.focus ? [`Focus: ${action.focus}`] : []), "", ask].join("\n"),
      details: action,
    },
  };
}

function resolveQuestion(state: ReviewState, action: ActionOf<`question.${string}`>, now: string, prefix: string): Resolution {
  switch (action.type) {
    case "question.ask": {
      const { ops, id } = askQuestion(state, { text: action.text, ref: action.ref, stepId: action.stepId }, now);
      const after = applyPatch(structuredClone(state), ops);
      return { ops, message: { content: questionMessage(after, questionOf(after, id), prefix), details: action } };
    }
    case "question.followUp": {
      const ops = addQuestionMessage(state, action.questionId, { role: "user", text: action.text, at: now });
      const after = applyPatch(structuredClone(state), ops);
      return { ops, message: { content: questionMessage(after, questionOf(after, action.questionId), prefix), details: action } };
    }
    case "question.resolve":
      return { ops: resolveQuestionThread(state, action.questionId, action.resolved) };
  }
}

function resolveRequest(state: ReviewState, action: ActionOf<`request${string}`>, now: string): Resolution {
  switch (action.type) {
    case "request.create": {
      const { ops, id } = addRequest(state, { body: action.body, anchor: action.anchor, anchorText: action.anchorText }, now);
      const resolution: Resolution = { ops };
      if (action.anchor) {
        resolution.effect = { kind: "anchorText", requestId: id };
      }
      return resolution;
    }
    case "request.edit":
      return { ops: editRequest(state, action.requestId, action.body, now) };
    case "request.delete":
      return { ops: deleteRequest(state, action.requestId) };
    case "request.followUp":
      return { ops: followUpRequest(state, action.requestId, action.text, now) };
    case "requests.send": {
      const { ops, round, ids } = sendRequests(state, now);
      const after = applyPatch(structuredClone(state), ops);
      return { ops, message: { content: sendMessage(after, round, ids), details: action } };
    }
    case "requests.recall":
      return { ops: recallRequests(state, now) };
  }
}

/**
 * Turns one page action into state changes, plus the message that wakes the
 * agent when it has work, plus any GitHub call the session must make.
 * Throws SurfaceError for invalid actions.
 */
/** What a second opinion on the review reads, and how its author revises it. */
function opinionScope(state: ReviewState, prefix: string): OpinionScope<ReviewState> {
  const info = (kind: string): TargetInfo => {
    if (kind === "review") {
      if (!state.review.summary) {
        throw new SurfaceError("there is no review to check yet");
      }
      const findings = state.review.findings.filter((f) => !f.dismissed).map((f) => `${findingLine(f)}\n  ${f.summary.replace(/\n/g, " ")}${f.fix ? ` Fix: ${f.fix}` : ""}`);
      return {
        label: "the review's findings",
        brief: {
          content: [`the multi-valued review of ${prLine(state)} (${diffCommand(state)} in the ${state.target?.repository === "bare" ? "Git cache" : "worktree"}). Check each finding against the code, and look for what it missed.`, ...findings].join("\n"),
          revise: `correct the affected findings, then republish the whole review with ${prefix}_findings. Findings are renumbered F1.. in the order you give them.`,
        },
      };
    }
    if (kind === "walkthrough") {
      if (!state.walkthrough.steps.length) {
        throw new SurfaceError("there is no walkthrough to check yet");
      }
      const steps = state.walkthrough.steps.map((s) => `- ${s.id} ${s.title} · ${s.refs.map((ref) => `${ref.path}:${ref.startLine}-${ref.endLine}`).join(", ")}`);
      return {
        label: "the walkthrough",
        brief: { content: [`the walkthrough "${state.walkthrough.title ?? ""}" of ${prLine(state)}:`, ...steps].join("\n"), revise: `republish the corrected tour with ${prefix}_walkthrough.` },
      };
    }
    throw new SurfaceError(`a second opinion cannot target "${kind}"`);
  };
  return {
    list: opinionsPtr,
    opinions: state.opinions,
    info,
    tools: prefix,
  };
}

export function resolveAction(state: ReviewState, action: PageAction, now: string, prefix = "surface_review"): Resolution {
  if (isOpinionAction(action)) {
    const { ops, message } = resolveOpinionAction(opinionScope(state, prefix), action, now);
    return { ops, message: message ? { content: message, details: action } : undefined };
  }
  if (inArea(action, "comment.")) {
    return resolveComment(state, action, now, prefix);
  }
  if (inArea(action, "finding")) {
    return resolveFinding(state, action, now, prefix);
  }
  if (inArea(action, "question.")) {
    return resolveQuestion(state, action, now, prefix);
  }
  if (inArea(action, "request")) {
    return resolveRequest(state, action, now);
  }
  if (action.type === "review.run" || action.type === "walkthrough.run") {
    return resolveTask(state, action, now, prefix);
  }
  if (action.type === "task.stop") {
    return { ops: stopTask(state, action.task, now) };
  }
  if (action.type === "pr.review") {
    return { ops: startVerdict(state, action.event, action.body, now), effect: { kind: "verdict" } };
  }
  if (!state.target) {
    throw new SurfaceError("nothing is loaded");
  }
  return { ops: [], effect: { kind: "refresh" } };
}
