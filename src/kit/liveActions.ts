// The page actions a document's live blocks send: a value the block saved,
// and a message the user's action in a block addresses to the agent. The
// workflow that shows live blocks stores the values and wakes the agent.
import { Type, type Static } from "typebox";
import type { Json } from "../host/decode.ts";
import { SurfaceError } from "../host/workflow.ts";
import { MAX_VIEW_JSON, MAX_VIEW_TEXT } from "./sandbox.ts";

/** Any JSON value; a block's saved values and attached data must be plain JSON. */
export const JsonValue = Type.Cyclic(
  { Json: Type.Union([Type.Null(), Type.Boolean(), Type.Number(), Type.String(), Type.Array(Type.Ref("Json")), Type.Record(Type.String(), Type.Ref("Json"))]) },
  "Json",
);

const Id = Type.String({ minLength: 1, maxLength: 200 });
const Block = Type.String({ pattern: "^[a-z0-9][a-z0-9-]{0,62}$" });

export const LIVE_ACTIONS = {
  "live.state": Type.Object({ type: Type.Literal("live.state"), docKind: Id, docId: Id, block: Block, key: Type.String({ minLength: 1, maxLength: 100 }), value: JsonValue }),
  "live.event": Type.Object({ type: Type.Literal("live.event"), docKind: Id, docId: Id, block: Block, text: Type.String({ minLength: 1, maxLength: MAX_VIEW_TEXT }), data: JsonValue }),
};

export type LiveAction = Static<(typeof LIVE_ACTIONS)[keyof typeof LIVE_ACTIONS]>;

export const isLiveAction = (a: { type: string }): a is LiveAction => a.type in LIVE_ACTIONS;

/** A block's value or attached data, refused when it is too large to keep. */
export function liveJson(value: Json, what: string): Json {
  const size = JSON.stringify(value).length;
  if (size > MAX_VIEW_JSON) {
    throw new SurfaceError(`${what} is ${size} characters of JSON; a block keeps at most ${MAX_VIEW_JSON}`);
  }
  return value;
}
