import { IsObject, Type } from "typebox";
import { decode } from "../../../src/host/decode.ts";
import { defineSurfaceTool, defineWorkflow, type SurfaceTool } from "../../../src/host/workflow.ts";
import type { ReviewSession } from "../../../src/kit/review/session.ts";
import { pinnedReviewTools } from "../../../src/kit/review/tools.ts";
import { parseAction } from "./actions.ts";
import { InboxSession, TOOL_PREFIX } from "./session.ts";
import { emptyInbox, RepoName, Scope } from "./state.ts";

const open = defineSurfaceTool({
  name: "surface_review_inbox_open",
  label: "Open PR review inbox",
  opens: true,
  description: "Show open pull requests directly requesting review from the signed-in GitHub.com account, and that account's own open pull requests, drafts included. Opens a page for switching between read-only PR reviews without a checkout. End your turn after opening.",
  parameters: Type.Object({ repo: Type.Optional(Type.Union([RepoName, Type.Literal("")], { description: "Optional owner/repo filter. Pass an empty string to clear it." })) }),
  async run(session: InboxSession, { repo }) {
    const url = await session.open(repo);
    return {
      text: `Opened the inbox for @${session.state.login} (${session.status()}): ${url}`,
      details: { url },
      terminate: true,
    };
  },
});

function scopeTool(tool: SurfaceTool<ReviewSession>): SurfaceTool<InboxSession> {
  if (!IsObject(tool.parameters)) {
    throw new Error(`${tool.name} must have object parameters`);
  }
  const parameters = Type.Object({ ...tool.parameters.properties, scope: Scope });
  const name = `${TOOL_PREFIX}_${tool.name.slice("surface_review_".length)}` as const;
  return {
    name,
    label: tool.label,
    description: `${tool.description} Use the exact snapshot scope from the inbox request.`,
    parameters,
    run(session, input) {
      const { scope, ...params } = decode(Type.Object({ scope: Scope }), input, "review snapshot");
      return tool.run(session.review(scope), params);
    },
  };
}

export default defineWorkflow({
  id: "review-inbox",
  title: "PR review inbox",
  emptyState: emptyInbox,
  parseAction,
  tools: [open, ...pinnedReviewTools.map(scopeTool)],
  create: (ctx) => new InboxSession(ctx),
});
