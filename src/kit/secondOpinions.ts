// What a workflow mounts to offer second opinions: the page actions it
// accepts, the two agent tools, and the scope it supplies to resolve them.
import { Type, type Static, type TProperties } from "typebox";
import type { PatchOp } from "../host/patch.ts";
import type { Ptr } from "../host/ptr.ts";
import { defineSurfaceTool, type SurfaceTool } from "../host/workflow.ts";
import {
  addFindingMessage,
  applyOpinionUpdate,
  correctionsMessage,
  findingQuestionMessage,
  opinionOf,
  postFindings,
  reReview,
  requestOpinion,
  reviewMessage,
  ruleOn,
  sendCorrections,
  setVerdict,
  settle,
  type Opinion,
  type OpinionTarget,
  type ReviewerChoice,
  type TargetInfo,
} from "./opinion.ts";

/** The names of a workflow's two opinion tools, for the tools themselves and for the messages that name them. */
const toolNames = <P extends string>(prefix: P) => ({ findings: `${prefix}_opinion`, update: `${prefix}_opinion_update` }) as const;

const Id = Type.String({ minLength: 1, maxLength: 200 });
const Text = Type.String({ minLength: 1, maxLength: 20_000 });
const action = <T extends string, P extends TProperties>(type: T, properties: P) => Type.Object({ type: Type.Literal(type), ...properties });

export const OPINION_ACTIONS = {
  "opinion.request": action("opinion.request", {
    targetKind: Id,
    targetId: Id,
    model: Id,
    prompt: Text,
    promptName: Type.Optional(Type.String({ maxLength: 200 })),
    maxPasses: Type.Optional(Type.Integer({ minimum: 1, maximum: 3 })),
  }),
  "opinion.verdict": action("opinion.verdict", { opinionId: Id, findingIds: Type.Array(Id, { minItems: 1, maxItems: 100 }), verdict: Type.Enum(["pending", "accept", "reject", "discuss"]) }),
  "opinion.send": action("opinion.send", { opinionId: Id }),
  "opinion.rule": action("opinion.rule", { opinionId: Id, findingId: Id, side: Type.Enum(["author", "reviewer"]) }),
  "opinion.reReview": action("opinion.reReview", { opinionId: Id }),
  "opinion.settle": action("opinion.settle", { opinionId: Id }),
  "opinion.ask": action("opinion.ask", { opinionId: Id, findingId: Id, text: Text }),
};

export type OpinionAction = Static<(typeof OPINION_ACTIONS)[keyof typeof OPINION_ACTIONS]>;

export const isOpinionAction = (a: { type: string }): a is OpinionAction => a.type in OPINION_ACTIONS;

/** What a workflow supplies so the kit can resolve its opinion actions. */
export interface OpinionScope<S> {
  list: Ptr<S, Opinion[]>;
  opinions: readonly Opinion[];
  /** A target's label and brief, or a SurfaceError when the workflow has no such thing. */
  info(kind: string, id: string): TargetInfo;
  /** The prefix of the workflow's tool names, e.g. "surface_forge". */
  tools: string;
}

export interface OpinionResolution {
  ops: PatchOp[];
  message?: string;
}

/** Turns one opinion action into ops, plus the message that wakes the agent when it has work. */
export function resolveOpinionAction<S>(scope: OpinionScope<S>, action: OpinionAction, now: string): OpinionResolution {
  const { list, opinions } = scope;
  const tools = toolNames(scope.tools);
  const brief = (opinion: Opinion) => scope.info(opinion.target.kind, opinion.target.id).brief;
  switch (action.type) {
    case "opinion.request": {
      const info = scope.info(action.targetKind, action.targetId);
      const target: OpinionTarget = { kind: action.targetKind, id: action.targetId, label: info.label };
      const reviewer: ReviewerChoice = { model: action.model.trim(), prompt: action.prompt.trim() };
      if (action.promptName?.trim()) {
        reviewer.promptName = action.promptName.trim();
      }
      const { id, ops } = requestOpinion(list, opinions, target, reviewer, action.maxPasses ?? 1, now);
      const opinion: Opinion = { id, target, reviewer, pass: 1, maxPasses: action.maxPasses ?? 1, status: "reviewing", findings: [], requestedAt: now, updatedAt: now };
      return { ops, message: reviewMessage(opinion, info.brief, tools.findings) };
    }
    case "opinion.verdict":
      return { ops: setVerdict(list, opinions, action.opinionId, action.findingIds, action.verdict, now) };
    case "opinion.send": {
      const { ops, sent } = sendCorrections(list, opinions, action.opinionId, now);
      const opinion = opinionOf(opinions, action.opinionId);
      return { ops, message: correctionsMessage(opinion, sent, brief(opinion), tools.update) };
    }
    case "opinion.rule":
      return { ops: ruleOn(list, opinions, action.opinionId, action.findingId, action.side, now) };
    case "opinion.reReview": {
      const ops = reReview(list, opinions, action.opinionId, now);
      const opinion = opinionOf(opinions, action.opinionId);
      return { ops, message: reviewMessage({ ...opinion, pass: opinion.pass + 1 }, brief(opinion), tools.findings) };
    }
    case "opinion.settle":
      return { ops: settle(list, opinions, action.opinionId, now) };
    case "opinion.ask": {
      const opinion = opinionOf(opinions, action.opinionId);
      const finding = opinion.findings.find((f) => f.id === action.findingId);
      const ops = addFindingMessage(list, opinions, action.opinionId, action.findingId, { role: "user", text: action.text.trim(), at: now });
      return { ops, message: finding ? findingQuestionMessage(opinion, finding, action.text.trim(), tools.update) : undefined };
    }
  }
}

/** A change to a workflow's opinions, built against its list and the current time. */
export type OpinionChange = <S>(list: Ptr<S, Opinion[]>, opinions: readonly Opinion[], now: string) => PatchOp[];

export interface OpinionSession {
  /** Commits the ops the change builds against this workflow's opinions; throws as the change does. */
  commitOpinions(change: OpinionChange): void;
}

const Severity = Type.Union(["Critical", "High", "Medium", "Low"].map((s) => Type.Literal(s)));

/** The workflow's two opinion tools: publishing a review pass's findings, and reporting the author's corrections or replies. */
export function opinionTools<Sess extends OpinionSession>(workflow: string): SurfaceTool<Sess>[] {
  const names = toolNames(`surface_${workflow}`);
  const findings = defineSurfaceTool({
    name: names.findings,
    label: "Second opinion findings",
    description:
      "Publish a reviewer's findings for a second opinion the page asked for, unchanged, or report that the review failed. " +
      "The user triages them on the page; accepted ones come back as a corrections message. Do not act on findings here.",
    parameters: Type.Object({
      opinionId: Type.String({ description: "e.g. O2" }),
      findings: Type.Optional(
        Type.Array(
          Type.Object({
            severity: Severity,
            claim: Type.String({ description: "What is wrong, in one or two sentences." }),
            evidence: Type.Optional(Type.String({ description: "The text, code or fact that shows it." })),
            suggestion: Type.Optional(Type.String({ description: "What to change." })),
          }),
          { description: "Empty when the reviewer found nothing." },
        ),
      ),
      summary: Type.Optional(Type.String({ description: "The reviewer's overall verdict, one or two sentences." })),
      runId: Type.Optional(Type.String({ description: "The reviewer subagent's run id, so a later pass can resume it." })),
      failed: Type.Optional(Type.String({ description: "Why the review could not run; omit findings." })),
    }),
    run(session: Sess, params) {
      const { opinionId, failed } = params;
      if (failed) {
        session.commitOpinions((list, opinions, now) => postFindings(list, opinions, opinionId, { failed }, now));
        return { text: `Marked ${opinionId} failed.`, details: { opinionId } };
      }
      const input = { findings: params.findings ?? [], summary: params.summary, runId: params.runId };
      session.commitOpinions((list, opinions, now) => postFindings(list, opinions, opinionId, input, now));
      const count = input.findings.length;
      return { text: `Published ${count} finding${count === 1 ? "" : "s"} for ${opinionId}. End your turn; the user triages them.`, details: { opinionId, count }, terminate: true };
    },
  });
  const update = defineSurfaceTool({
    name: names.update,
    label: "Second opinion update",
    description:
      "Report the author's corrections for a second opinion's accepted findings (done or declined, one line each, with the target's text before and after), and/or answer the user's questions about findings.",
    parameters: Type.Object({
      opinionId: Type.String(),
      updates: Type.Optional(
        Type.Array(Type.Object({ findingId: Type.String({ description: "e.g. O2.3" }), status: Type.Union([Type.Literal("done"), Type.Literal("declined")]), reply: Type.String({ description: "What changed, or why not." }) })),
      ),
      before: Type.Optional(Type.String({ description: "The target's text before the corrections." })),
      after: Type.Optional(Type.String({ description: "The target's text after the corrections." })),
      replies: Type.Optional(Type.Array(Type.Object({ findingId: Type.String(), text: Type.String() }))),
    }),
    run(session: Sess, params) {
      session.commitOpinions((list, opinions, now) => applyOpinionUpdate(list, opinions, params.opinionId, params, now));
      return { text: `Updated ${params.opinionId} on the page. End your turn.`, details: { opinionId: params.opinionId }, terminate: true };
    },
  });
  return [findings, update];
}
