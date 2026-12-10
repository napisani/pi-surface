import { Type } from "typebox";
import { defineSurfaceTool, defineWorkflow } from "../../../src/host/workflow.ts";
import { parseAction } from "./actions.ts";
import { PageReceipt } from "../../../src/kit/stackPageReply.ts";
import { Repo } from "./github.ts";
import { StackSession } from "./session.ts";
import { emptyState } from "./state.ts";

const open = defineSurfaceTool({
  name: "surface_stack_open",
  label: "Open PR stack",
  opens: true,
  description:
    "Discover a linear PR stack from one open GitHub PR and open its coordinator. Use a dedicated coordinator session with a local checkout, tmux and muxsy. Does not land PRs. End the turn after opening.",
  parameters: Type.Object({
    repo: Repo,
    checkout: Type.String(),
    seed: Type.Integer({ minimum: 1 }),
  }),
  async run(session: StackSession, { checkout, repo, seed }) {
    const url = await session.open(checkout, repo, seed);
    return { text: "Opened stack: " + url, details: { url }, terminate: true };
  },
});
const report = defineSurfaceTool({
  name: "surface_stack_report",
  label: "Report cascade step",
  description:
    "Report the outcome of the exact muxsy send after waiting for its turn. A verified success dispatches the next authorized step; failure stops the cascade.",
  parameters: Type.Object({
    id: Type.String(),
    send: Type.String(),
    success: Type.Boolean(),
    note: Type.String({ minLength: 1, maxLength: 2000 }),
  }),
  async run(session: StackSession, { id, send, success, note }) {
    await session.report(id, send, success, note);
    return { text: "Cascade: " + session.state.cascade?.phase, terminate: true };
  },
});
const pageLink = defineSurfaceTool({
  name: "surface_stack_page_link",
  label: "Record stack page link",
  description:
    "Record the exact page receipt sent by a PR owner over muxsy after a coordinator-requested review or feedback open.",
  parameters: PageReceipt,
  run(session: StackSession, receipt) {
    session.recordPage(receipt);
    return { text: `Linked ${receipt.kind} on PR #${receipt.number}.`, terminate: true };
  },
});
export default defineWorkflow({
  id: "stack",
  title: "Stack coordinator",
  emptyState,
  parseAction,
  tools: [open, report, pageLink],
  create: (ctx) => new StackSession(ctx),
});
