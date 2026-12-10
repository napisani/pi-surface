import { Type, type Static } from "typebox";
import { decodeAction, type Json } from "../../../src/host/decode.ts";
import { Repo } from "./github.ts";

const target = { repo: Repo, number: Type.Integer({ minimum: 1 }) };
const text = Type.String({ maxLength: 16000 });
const actions = {
  refresh: Type.Object({ type: Type.Literal("refresh") }),
  dispatch: Type.Object({
    type: Type.Literal("dispatch"),
    ...target,
    task: Type.Union([Type.Literal("review"), Type.Literal("feedback"), Type.Literal("prompt")]),
    text,
  }),
  cascade: Type.Object({
    type: Type.Literal("cascade"),
    ...target,
    method: Type.Union([Type.Literal("merge"), Type.Literal("rebase")]),
    text,
  }),
  stop: Type.Object({ type: Type.Literal("stop"), id: Type.String() }),
};
export type Action = Static<(typeof actions)[keyof typeof actions]>;
export const parseAction = (body: Json): Action => decodeAction(actions, body);
