import { Type, type Static } from "typebox";
import { sendAgentPrompt } from "./muxsy.ts";
import { spawnRunner, type Runner } from "../host/runner.ts";
import { SurfaceError } from "../host/workflow.ts";

export const PageRequestId = Type.String({
  pattern: "^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$",
});
export const StackReply = Type.Object(
  {
    agent: Type.String({
      pattern: "^a[0-9]+$",
      description: "The local coordinator agent ID from the requesting muxsy envelope.",
    }),
    request: PageRequestId,
  },
  {
    description:
      "Only for opens dispatched by a stack coordinator. Copy its request ID to report the resulting local page URL back via muxsy.",
  },
);

export const PageReceipt = Type.Object({
  repo: Type.String(),
  number: Type.Integer({ minimum: 1 }),
  kind: Type.Union([Type.Literal("review"), Type.Literal("feedback")]),
  request: PageRequestId,
  url: Type.String({ maxLength: 256 }),
});

export type PageReceipt = Static<typeof PageReceipt>;

export function checkPageUrl({ kind, url }: Pick<PageReceipt, "kind" | "url">) {
  const match =
    /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})\/[A-Za-z0-9_-]{24}\/(review|feedback)\/$/.exec(url);
  if (!match || match[0] !== url || Number(match[1]) > 65535 || match[2] !== kind) {
    throw new SurfaceError("Expected the local Surface URL for the requested page.");
  }
}

/** Report before a terminating open tool ends the worker's turn, without interrupting feedback triage on delivery failure. */
export async function reportOpenedPage(
  reply: Static<typeof StackReply> | undefined,
  pr: { owner: string; repo: string; number: number } | null | undefined,
  kind: PageReceipt["kind"],
  url: string,
  cwd: string,
  runner: Runner = spawnRunner,
): Promise<string> {
  if (!reply) {
    return "";
  }
  if (!pr) {
    return "\nNo URL reported: the open page does not target a PR.";
  }
  const receipt = {
    request: reply.request,
    repo: `${pr.owner}/${pr.repo}`,
    number: pr.number,
    kind,
    url,
  };
  checkPageUrl(receipt);
  const message = `Stack page opened. Call surface_stack_page_link once with these arguments, then end the turn:\n${JSON.stringify(receipt)}`;
  try {
    await sendAgentPrompt(runner, cwd, reply.agent, message);
    return "";
  } catch {
    return "\nPage opened, but muxsy did not confirm the URL report. Relaunch from the stack to request a fresh link.";
  }
}
