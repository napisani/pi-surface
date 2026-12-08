import { Type } from "typebox";
import { defineSurfaceTool, defineWorkflow } from "../../../src/host/workflow.ts";
import { chordLabel } from "./catalog.ts";
import { parseAction, type KeybindingsAction } from "./actions.ts";
import { KeybindingsSession } from "./session.ts";
import { emptyState, type Change, type KeybindingsState } from "./state.ts";

function summarize(changes: Change[]): string {
  if (!changes.length) {
    return "No binding changed since the last load.";
  }
  const lines = changes.slice(0, 20).map((c) => `- ${c.kind} ${c.context} ${chordLabel(c)}: ${c.before ?? ""}${c.before && c.after ? " → " : ""}${c.after ?? ""}`);
  return [`${changes.length} binding(s) changed:`, ...lines, ...(changes.length > 20 ? [`… and ${changes.length - 20} more`] : [])].join("\n");
}

const open = defineSurfaceTool({
  name: "surface_keybindings_open",
  label: "Keybindings",
  opens: true,
  description:
    "Run the project's keybinding extractor and show its catalog on the keybindings page, a live browser page; the turn ends after it. " +
    "Call it again to reload after editing binding sources. Page requests arrive as 'Surface · keybindings ·' messages.",
  promptSnippet: "surface_keybindings_open: show every keybinding on the keybindings page, from the project's extractor",
  parameters: Type.Object({
    cwd: Type.String({ description: "Absolute directory to run the extractor in." }),
    command: Type.Array(Type.String(), { minItems: 1, description: "The extractor as argv, e.g. [\"deno\", \"task\", \"-q\", \"keymap\"]. It prints the catalog JSON on stdout." }),
  }),
  async run(session: KeybindingsSession, params) {
    const { url, changes } = await session.open(params.cwd, params.command);
    const c = session.state.catalog!;
    return {
      text: `Loaded ${c.bindings} bindings in ${c.contexts} contexts: ${url}\n${summarize(changes)}\nDo not wait or poll; page requests arrive as messages.`,
      details: { url, bindings: c.bindings },
      terminate: true,
    };
  },
});

const requestUpdate = defineSurfaceTool({
  name: "surface_keybindings_request_update",
  label: "Keybinding round",
  description:
    "After editing binding sources for a round of change requests, report every request in it: done, declined (why) or needs-input (your question). " +
    "It re-runs the extractor first, so the page shows what moved, and returns the changes.",
  parameters: Type.Object({
    updates: Type.Array(
      Type.Object({
        requestId: Type.String({ description: "e.g. R3" }),
        status: Type.Union([Type.Literal("done"), Type.Literal("declined"), Type.Literal("needs-input")]),
        reply: Type.String({ description: "One plain line: what changed, why not, or your question." }),
      }),
      { minItems: 1 },
    ),
  }),
  async run(session: KeybindingsSession, params) {
    const changes = await session.updateRound(params.updates);
    return { text: `Reported ${params.updates.map((u) => u.requestId).join(", ")}.\n${summarize(changes)}`, details: { changes: changes.length } };
  },
});

const proposals = defineSurfaceTool({
  name: "surface_keybindings_proposals",
  label: "Upstream proposals",
  description:
    "Post bindings from an upstream project (such as Omarchy) worth adopting, for the user to accept, decline or defer on the page. " +
    "Their decisions arrive together as one 'upstream decisions sent' message.",
  parameters: Type.Object({
    upstream: Type.String({ description: "The upstream's id in the catalog, e.g. omarchy." }),
    proposals: Type.Array(
      Type.Object({
        id: Type.String({ description: "U1, U2, … in the order to decide them." }),
        title: Type.String({ maxLength: 280, description: "The change in a few words, e.g. 'Adopt Super+E for files'." }),
        chord: Type.String({ description: "The upstream chord, as the upstream writes it." }),
        upstreamAction: Type.String({ description: "What the upstream binds it to." }),
        yours: Type.String({ description: "What the user's setup does with this chord or action today, naming the key." }),
        suggestion: Type.String({ maxLength: 280, description: "The change accepting makes, in one or two plain sentences." }),
        recommended: Type.Union([Type.Literal("accept"), Type.Literal("decline")]),
      }),
      { minItems: 1 },
    ),
  }),
  async run(session: KeybindingsSession, params) {
    const url = await session.proposals(params.upstream, params.proposals);
    return { text: `Posted ${params.proposals.map((p) => p.id).join(", ")} to the Upstream tab: ${url}`, details: { url }, terminate: true };
  },
});

export default defineWorkflow<KeybindingsState, KeybindingsAction, KeybindingsSession>({
  id: "keybindings",
  title: "keybindings",
  emptyState,
  parseAction,
  tools: [open, requestUpdate, proposals],
  create: (ctx) => new KeybindingsSession(ctx),
});
