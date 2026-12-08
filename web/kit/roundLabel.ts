import type { RoundStatus } from "../../src/kit/rounds.ts";

export const ROUND_LABEL = { pending: "not sent", sent: "with the agent", done: "done", declined: "declined", "needs-input": "needs your answer" } satisfies Record<RoundStatus, string>;
