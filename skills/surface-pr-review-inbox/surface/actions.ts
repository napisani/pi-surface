import { Type, type Static } from "typebox";
import { decodeAction, type Json } from "../../../src/host/decode.ts";
import { parseAction as parseReviewAction, type PageAction as ReviewAction } from "../../../src/kit/review/actions.ts";
import { RepoName, Scope } from "./state.ts";

const actions = {
  "inbox.refresh": Type.Object({ type: Type.Literal("inbox.refresh"), repo: Type.Optional(Type.Union([RepoName, Type.Literal("")])) }),
  "inbox.load": Type.Object({ type: Type.Literal("inbox.load"), scope: Scope }),
  scoped: Type.Object({ type: Type.Literal("scoped"), scope: Scope, action: Type.Unknown() }),
};

type Envelope = Static<(typeof actions)[keyof typeof actions]>;
export type InboxAction = Exclude<Envelope, { type: "scoped" }> | { type: "scoped"; scope: string; action: ReviewAction };

export function parseAction(body: Json): InboxAction {
  const action = decodeAction(actions, body);
  if (action.type === "scoped") {
    // SAFETY: the action is a child value from the decoded JSON envelope.
    return { ...action, action: parseReviewAction(action.action as Json) };
  }
  return action;
}
