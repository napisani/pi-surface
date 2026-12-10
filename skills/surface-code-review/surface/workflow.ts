import { Type } from "typebox";
import { reportOpenedPage, StackReply } from "../../../src/kit/stackPageReply.ts";
import { defineSurfaceTool, defineWorkflow } from "../../../src/host/workflow.ts";
import { Anchor } from "../../../src/kit/schemas.ts";
import { parseAction, type PageAction } from "../../../src/kit/review/actions.ts";
import { ReviewSession } from "../../../src/kit/review/session.ts";
import { emptyState } from "../../../src/kit/review/state.ts";
import { pinnedReviewTools } from "../../../src/kit/review/tools.ts";

const open = defineSurfaceTool({
  name: "surface_review_open",
  label: "Review open",
  opens: true,
  description:
    "Show code on the review page and open it: local changes in a working tree (no pr), or a GitHub pull request. " +
    "A live review reads the working tree so the user can send change requests that you apply; a pinned review (PR only) reads the PR head and needs the worktree checked out at it. " +
    "The turn ends after it; the user's requests from the page arrive as 'Surface · review ·' messages.",
  promptSnippet: "surface_review_open: show local changes or a GitHub PR on the review page (diffs, change requests, comments, findings, walkthrough)",
  parameters: Type.Object({
    stackReply: Type.Optional(StackReply),
    reopen: Type.Optional(Type.Boolean({ description: "Bring the page back to the browser even if it was previously opened in this session." })),
    worktree: Type.String({ description: "Absolute path of the checkout to read code and diffs from." }),
    pr: Type.Optional(Type.String({ description: "PR number, URL, or branch, as gh pr view accepts it. Omit for local changes." })),
    base: Type.Optional(Type.String({ description: "Without a PR: the ref to compare against (its merge base with HEAD). Defaults to the default branch; HEAD shows only uncommitted changes." })),
    live: Type.Optional(Type.Boolean({ description: "Read the working tree and allow change requests. Defaults to true without a PR and false with one; set true for the user's own checkout of their PR." })),
  }),
  async run(session: ReviewSession, params) {
    const url = await session.open(params, { open: params.reopen || undefined });
    const { target, pr, files, remote } = session.state;
    const report = await reportOpenedPage(params.stackReply, pr, "review", url, params.worktree);
    const t = target!;
    const counts = ["impl", "test", "docs", "config"].map((c) => `${files.filter((f) => f.category === c).length} ${c}`).join(", ");
    const what = pr ? `${pr.owner}/${pr.repo}#${pr.number} "${pr.title}" (${remote.length} existing review comments)` : `local changes on ${t.branch || "a detached HEAD"}`;
    return {
      text:
        `Opened ${what} on the review page: ${url}${report}\n` +
        `${t.mode} review against ${t.baseRef} (merge base ${t.mergeBase.slice(0, 12)}); ${files.length} files (${counts}).\n` +
        "End your turn now. Do not wait or poll; page requests arrive as messages.",
      details: { url, mode: t.mode, number: pr?.number },
      terminate: true,
    };
  },
});

const requestUpdate = defineSurfaceTool({
  name: "surface_review_request_update",
  label: "Review request update",
  description:
    "After applying a round of change requests in the worktree, report the outcome of every request in it. The page then reloads the diff so the user sees your edits. Call it once per round, at the end.",
  parameters: Type.Object({
    updates: Type.Array(
      Type.Object({
        requestId: Type.String({ description: "e.g. R3" }),
        status: Type.Union([Type.Literal("done"), Type.Literal("declined"), Type.Literal("needs-input")]),
        reply: Type.String({ description: "One plain line: what you changed, why you didn't, or the question you need answered." }),
        anchor: Type.Optional(Anchor),
      }),
      { minItems: 1 },
    ),
  }),
  async run(session: ReviewSession, params) {
    await session.updateRequests(params.updates);
    const pending = session.state.requests.filter((q) => q.status === "pending").length;
    return {
      text: `Updated ${params.updates.length} request${params.updates.length === 1 ? "" : "s"} and reloaded the diff${pending ? `; ${pending} new pending request(s) wait for the user to send them` : ""}. End your turn.`,
      details: { count: params.updates.length },
      terminate: true,
    };
  },
});

export default defineWorkflow<ReturnType<typeof emptyState>, PageAction, ReviewSession>({
  id: "review",
  title: "code review",
  emptyState,
  parseAction,
  tools: [open, ...pinnedReviewTools, requestUpdate],
  create: (ctx) => new ReviewSession(ctx),
});
