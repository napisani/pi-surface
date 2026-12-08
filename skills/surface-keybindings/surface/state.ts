import type { PatchOp } from "../../../src/host/patch.ts";
import { add, append, at, remove, replace } from "../../../src/host/ptr.ts";
import { SurfaceError } from "../../../src/host/workflow.ts";
import { editRoundText, followUpRound, newRoundWork, recallRound, sendRound, updateRound, type RoundUpdate, type RoundWork } from "../../../src/kit/rounds.ts";
import type { Mod, Platform, Upstream } from "./catalog.ts";

/** Where the catalog comes from and what the last run printed. */
export interface CatalogInfo {
  cwd: string;
  command: string[];
  /** Changes whenever the printed catalog does; the page refetches on it. */
  revision: string;
  generatedAt: string;
  bindings: number;
  contexts: number;
  upstreams: Upstream[];
  loadedAt: string;
}

/** A key in one context, as the user sees it on the keyboard. */
export interface KeyAnchor {
  context: string;
  key: string;
  mods: Mod[];
  platform: Platform;
}

export interface KeyRequest extends RoundWork {
  id: string;
  anchor: KeyAnchor;
}

export type ProposalStatus = "open" | "accepted" | "declined" | "deferred";
export type Verdict = "accept" | "decline" | "defer";
export const VERDICT_STATUS = { accept: "accepted", decline: "declined", defer: "deferred" } satisfies Record<Verdict, ProposalStatus>;

export interface ProposalInput {
  id: string;
  title: string;
  /** The upstream chord, as the upstream writes it. */
  chord: string;
  upstreamAction: string;
  /** What the user's setup does with that chord or action today. */
  yours: string;
  /** The change accepting makes, in one or two plain sentences. */
  suggestion: string;
  recommended: "accept" | "decline";
}

export interface Proposal extends ProposalInput {
  upstream: string;
  batch: number;
  status: ProposalStatus;
  note?: string;
}

/** One binding the last refresh added, removed or changed. */
export interface Change {
  kind: "added" | "removed" | "changed";
  context: string;
  key: string;
  mods: Mod[];
  platforms: Platform[];
  before?: string;
  after?: string;
}

export interface KeybindingsState {
  version: 1;
  catalog: CatalogInfo | null;
  /** Why the last extractor run failed; the previous catalog stays shown. */
  loadError?: string;
  round: number;
  requests: KeyRequest[];
  batch: number;
  proposals: Proposal[];
  /** True once the user sent the current proposal decisions. */
  proposalsSent: boolean;
  changes: Change[];
}

export function emptyState(): KeybindingsState {
  return { version: 1, catalog: null, round: 0, requests: [], batch: 0, proposals: [], proposalsSent: false, changes: [] };
}

const s = at<KeybindingsState>();

export function loadCatalog(state: KeybindingsState, info: CatalogInfo, changes: Change[]): PatchOp[] {
  const ops: PatchOp[] = [replace(s("catalog"), info), replace(s("changes"), changes)];
  if (state.loadError !== undefined) {
    ops.push(remove(s("loadError")));
  }
  return ops;
}

export function failLoad(state: KeybindingsState, error: string): PatchOp[] {
  return [state.loadError === undefined ? add(s("loadError"), error) : replace(s("loadError"), error)];
}

function requestIndex(state: KeybindingsState, id: string): number {
  const index = state.requests.findIndex((r) => r.id === id);
  if (index < 0) {
    throw new SurfaceError(`unknown request "${id}"`);
  }
  return index;
}

export function addRequest(state: KeybindingsState, anchor: KeyAnchor, text: string, now: string): PatchOp[] {
  const id = `R${state.requests.length + 1}`;
  return [append(s("requests"), { id, anchor, ...newRoundWork(text, now) })];
}

export function editRequest(state: KeybindingsState, id: string, text: string): PatchOp[] {
  const index = requestIndex(state, id);
  return editRoundText(s("requests", index), state.requests[index], text, id);
}

export function removeRequest(state: KeybindingsState, id: string): PatchOp[] {
  const index = requestIndex(state, id);
  if (state.requests[index].status !== "pending") {
    throw new SurfaceError(`${id} is ${state.requests[index].status}; only unsent requests can be removed`);
  }
  return [remove(s("requests", index))];
}

export function followUpRequest(state: KeybindingsState, id: string, text: string, now: string): PatchOp[] {
  const index = requestIndex(state, id);
  return followUpRound(s("requests", index), state.requests[index], text, now, id);
}

/** Ops that send every pending request as the next round, and the requests in it. */
export function sendRequests(state: KeybindingsState) {
  if (state.requests.some((r) => r.status === "sent")) {
    throw new SurfaceError("a round is already with the agent");
  }
  const pending = state.requests.flatMap((r, i) => (r.status === "pending" ? [{ r, i }] : []));
  if (!pending.length) {
    throw new SurfaceError("there are no unsent requests");
  }
  const round = state.round + 1;
  const ops = [replace(s("round"), round), ...sendRound(pending.map(({ i }) => s("requests", i)), round)];
  return { ops, round, sent: pending.map(({ r }) => r) };
}

export function recallRequests(state: KeybindingsState): PatchOp[] {
  return recallRound(state.requests.map((work, i) => ({ p: s("requests", i), work })));
}

export function updateRequests(state: KeybindingsState, updates: (RoundUpdate & { requestId: string })[], now: string): PatchOp[] {
  const errors: string[] = [];
  const sent = state.requests.filter((r) => r.status === "sent").map((r) => r.id);
  for (const id of sent) {
    if (!updates.some((u) => u.requestId === id)) {
      errors.push(`${id} is in the round but has no update`);
    }
  }
  for (const u of updates) {
    if (!sent.includes(u.requestId)) {
      errors.push(`${u.requestId} is not in the round with the agent`);
    }
    if (!u.reply.trim()) {
      errors.push(`${u.requestId}: needs a reply`);
    }
  }
  if (errors.length) {
    throw new SurfaceError(`invalid round update:\n- ${errors.join("\n- ")}`);
  }
  return updates.flatMap((u) => updateRound(s("requests", requestIndex(state, u.requestId)), u, now));
}

export function postProposals(state: KeybindingsState, upstream: string, inputs: ProposalInput[]): PatchOp[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const p of inputs) {
    if (ids.has(p.id)) {
      errors.push(`proposal id "${p.id}" appears twice`);
    }
    ids.add(p.id);
    const existing = state.proposals.find((x) => x.id === p.id);
    if (existing && existing.status !== "open") {
      errors.push(`${p.id} is already ${existing.status}; use a new id`);
    }
    for (const [field, text] of [["title", p.title], ["suggestion", p.suggestion]] as const) {
      if (!text.trim()) {
        errors.push(`${p.id}: ${field} is empty`);
      } else if (text.length > 280) {
        errors.push(`${p.id}: ${field} is ${text.length} characters; keep it to 280`);
      }
    }
  }
  if (!inputs.length) {
    errors.push("post at least one proposal");
  }
  if (errors.length) {
    throw new SurfaceError(`invalid proposals:\n- ${errors.join("\n- ")}`);
  }
  const batch = state.batch + 1;
  const ops: PatchOp[] = [replace(s("batch"), batch), replace(s("proposalsSent"), false)];
  for (const input of inputs) {
    const index = state.proposals.findIndex((x) => x.id === input.id);
    const proposal: Proposal = { ...structuredClone(input), upstream, batch, status: "open" };
    ops.push(index < 0 ? append(s("proposals"), proposal) : replace(s("proposals", index), proposal));
  }
  return ops;
}

function proposalIndex(state: KeybindingsState, id: string): number {
  const index = state.proposals.findIndex((p) => p.id === id);
  if (index < 0) {
    throw new SurfaceError(`unknown proposal "${id}"`);
  }
  return index;
}

export function decideProposal(state: KeybindingsState, id: string, verdict: Verdict, note: string | undefined): PatchOp[] {
  const index = proposalIndex(state, id);
  const p = state.proposals[index];
  const ops: PatchOp[] = [replace(s("proposals", index, "status"), VERDICT_STATUS[verdict]), replace(s("proposalsSent"), false)];
  if (note) {
    ops.push(p.note === undefined ? add(s("proposals", index, "note"), note) : replace(s("proposals", index, "note"), note));
  } else if (p.note !== undefined) {
    ops.push(remove(s("proposals", index, "note")));
  }
  return ops;
}

export function reopenProposal(state: KeybindingsState, id: string): PatchOp[] {
  const index = proposalIndex(state, id);
  const ops: PatchOp[] = [replace(s("proposals", index, "status"), "open"), replace(s("proposalsSent"), false)];
  if (state.proposals[index].note !== undefined) {
    ops.push(remove(s("proposals", index, "note")));
  }
  return ops;
}

export function sendProposals(state: KeybindingsState): PatchOp[] {
  const open = state.proposals.filter((p) => p.status === "open");
  if (!state.proposals.length) {
    throw new SurfaceError("there are no proposals to send");
  }
  if (open.length) {
    throw new SurfaceError(`decide ${open.map((p) => p.id).join(", ")} first`);
  }
  if (state.proposalsSent) {
    throw new SurfaceError("these decisions were already sent");
  }
  return [replace(s("proposalsSent"), true)];
}
