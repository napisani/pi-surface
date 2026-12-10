import { Type } from "typebox";
import { decode } from "../host/decode.ts";
import { run, type Runner } from "../host/runner.ts";
import { SurfaceError } from "../host/workflow.ts";

export async function sendAgentPrompt(runner: Runner, cwd: string, agent: string, text: string) {
  const raw = await run(runner, cwd, "muxsy", ["agent", "send", "--json", agent, "-"], text);
  const ack = decode(
    Type.Object({ id: Type.String(), agent: Type.String(), state: Type.String() }),
    JSON.parse(raw),
    "muxsy send",
  );
  if (ack.agent !== agent || !["queued", "held", "submitting", "submitted"].includes(ack.state)) {
    throw new SurfaceError("Check delivery in muxsy before retrying: " + ack.id + " " + ack.state);
  }
  return ack.id;
}
