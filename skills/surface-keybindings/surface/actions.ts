import { Type, type Static } from "typebox";
import { decodeAction, trimmed, type Json } from "../../../src/host/decode.ts";
import type { PatchOp } from "../../../src/host/patch.ts";
import { SurfaceError } from "../../../src/host/workflow.ts";
import { fullChord, PLATFORM_LABEL, toolOn, toolsDiffer, type CatalogIndex } from "./catalog.ts";
import {
  addRequest,
  decideProposal,
  editRequest,
  followUpRequest,
  recallRequests,
  removeRequest,
  reopenProposal,
  sendProposals,
  sendRequests,
  type KeyAnchor,
  type KeybindingsState,
  type KeyRequest,
} from "./state.ts";

const MAX_TEXT = 4000;
const Id = Type.String({ minLength: 1, maxLength: 200 });
const Text = Type.String({ minLength: 1, maxLength: MAX_TEXT });
const Mod = Type.Union([Type.Literal("Ctrl"), Type.Literal("Alt"), Type.Literal("Shift"), Type.Literal("Super")]);
const Anchor = Type.Object({ context: Id, key: Id, mods: Type.Array(Mod, { maxItems: 4 }), platform: Type.Union([Type.Literal("macos"), Type.Literal("linux")]) });

/** What the browser may ask for, one schema per action type. */
const ACTIONS = {
  refresh: Type.Object({ type: Type.Literal("refresh") }),
  "request.add": Type.Object({ type: Type.Literal("request.add"), anchor: Anchor, text: Text }),
  "request.edit": Type.Object({ type: Type.Literal("request.edit"), requestId: Id, text: Text }),
  "request.remove": Type.Object({ type: Type.Literal("request.remove"), requestId: Id }),
  "request.followUp": Type.Object({ type: Type.Literal("request.followUp"), requestId: Id, text: Text }),
  "requests.send": Type.Object({ type: Type.Literal("requests.send") }),
  "requests.recall": Type.Object({ type: Type.Literal("requests.recall") }),
  "proposal.decide": Type.Object({ type: Type.Literal("proposal.decide"), proposalId: Id, verdict: Type.Enum(["accept", "decline", "defer"]), note: Type.Optional(Type.String({ maxLength: MAX_TEXT })) }),
  "proposal.reopen": Type.Object({ type: Type.Literal("proposal.reopen"), proposalId: Id }),
  "proposals.send": Type.Object({ type: Type.Literal("proposals.send") }),
  "upstream.compare": Type.Object({ type: Type.Literal("upstream.compare"), upstream: Id, note: Type.Optional(Type.String({ maxLength: MAX_TEXT })) }),
};

export type KeybindingsAction = Static<(typeof ACTIONS)[keyof typeof ACTIONS]>;

export function parseAction(body: Json): KeybindingsAction {
  const a = decodeAction(ACTIONS, body);
  if ("text" in a) {
    a.text = a.text.trim();
    if (!a.text) {
      throw new SurfaceError("write what to change first");
    }
  }
  if (a.type === "proposal.decide" || a.type === "upstream.compare") {
    const note = trimmed(a.note);
    if (note === undefined) {
      delete a.note;
    } else {
      a.note = note;
    }
  }
  return a;
}

/** The key as the user typed it, plus what it does there now. */
export function describeAnchor(anchor: KeyAnchor, index: CatalogIndex | undefined): string {
  const context = index?.contexts.get(anchor.context);
  const tool = toolsDiffer(context) ? ` (${toolOn(context, anchor.platform)})` : "";
  const where = `${fullChord(anchor, context, anchor.platform)} in ${context?.label ?? anchor.context}${tool} on ${PLATFORM_LABEL[anchor.platform]}`;
  const now = index?.at(anchor.context, anchor, anchor.platform) ?? [];
  const bound = now.map((b) => `${b.action}${b.inactive ? ` (not live: ${b.inactive})` : ""}${b.source ? ` [${b.source.path}:${b.source.line}]` : ""}`);
  return `${where}; bound now: ${bound.length ? bound.join("; ") : "nothing"}`;
}

function roundMessage(round: number, sent: KeyRequest[], index: CatalogIndex | undefined): string {
  const lines = sent.map((r) => {
    const thread = r.messages.length > 1 ? `\n  thread: ${r.messages.slice(0, -1).map((m) => `${m.role}: ${m.text}`).join(" / ")}` : "";
    return `- ${r.id} at ${describeAnchor(r.anchor, index)}${thread}\n  user: ${r.messages.at(-1)?.text}`;
  });
  return [
    `change requests, round ${round}:`,
    ...lines,
    "",
    "Edit the binding sources for each request, regenerate anything generated from them and run their checks.",
    "Then call surface_keybindings_request_update once with every request; it re-runs the extractor so the page shows what moved.",
  ].join("\n");
}

function decisionsMessage(state: KeybindingsState): string {
  const lines = state.proposals
    .filter((p) => p.status !== "open")
    .map((p) => `- ${p.id} ${p.title} (${p.upstream} ${p.chord}): ${p.status}${p.status !== "deferred" && p.recommended !== (p.status === "accepted" ? "accept" : "decline") ? `, against your recommendation to ${p.recommended}` : ""}.${p.note ? ` User note: ${p.note}` : ""}`);
  return [
    "upstream decisions sent:",
    ...lines,
    "",
    "Make the accepted changes as a change round would, record every decision (with its note) in the project's decision log so it is not proposed again, then re-run the extractor with surface_keybindings_open.",
  ].join("\n");
}

export interface Resolution {
  ops: PatchOp[];
  message?: string;
}

/** Turns one browser action into state changes and, when the agent should act, its message. */
export function resolveAction(state: KeybindingsState, action: Exclude<KeybindingsAction, { type: "refresh" }>, now: string, index: CatalogIndex | undefined): Resolution {
  switch (action.type) {
    case "request.add":
      return { ops: addRequest(state, action.anchor, action.text, now) };
    case "request.edit":
      return { ops: editRequest(state, action.requestId, action.text) };
    case "request.remove":
      return { ops: removeRequest(state, action.requestId) };
    case "request.followUp":
      return { ops: followUpRequest(state, action.requestId, action.text, now) };
    case "requests.send": {
      const { ops, round, sent } = sendRequests(state);
      return { ops, message: roundMessage(round, sent, index) };
    }
    case "requests.recall":
      return { ops: recallRequests(state), message: "the user recalled the round to edit it; stop working on it and wait for the next round." };
    case "proposal.decide":
      return { ops: decideProposal(state, action.proposalId, action.verdict, action.note) };
    case "proposal.reopen":
      return { ops: reopenProposal(state, action.proposalId) };
    case "proposals.send":
      return { ops: sendProposals(state), message: decisionsMessage(state) };
    case "upstream.compare": {
      const upstream = state.catalog?.upstreams.find((u) => u.id === action.upstream);
      const version = upstream?.version ? ` (the catalog has ${upstream.version})` : "";
      return {
        ops: [],
        message: `compare with ${upstream?.label ?? action.upstream}${version}.${action.note ? ` User note: ${action.note}` : ""}\n\nFind its current bindings, leave out what the decision log already settled, and post what is worth adopting with surface_keybindings_proposals.`,
      };
    }
  }
}
