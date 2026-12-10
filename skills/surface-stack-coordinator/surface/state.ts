export interface Pull {
  number: number;
  title: string;
  head: string;
  base: string;
  headOid: string;
  baseOid: string;
  state: string;
  draft: boolean;
  decision: string;
  ci: string;
  threads: number;
  conflicts: string;
  mergeState: string;
  queuePosition: number | null;
}

export type Owner = { agent: string; session: string; path: string };
export type PageKind = "review" | "feedback";
export type StackPageLink = { request: string; url?: string } | { request?: never; url: string };
export interface Row extends Pull {
  pages?: Partial<Record<PageKind, StackPageLink>>;
  owner: Owner | null;
  ownerIssue: string;
}

export function nextStep(pr: Pull, trunk: string, rows: readonly Pull[]): string {
  if (pr.state !== "OPEN") {
    return pr.state === "MERGED" ? "Landed" : "Closed without merging";
  }
  if (pr.queuePosition !== null) {
    return "In merge queue, position " + pr.queuePosition;
  }
  if (pr.conflicts === "CONFLICTING") {
    return "Resolve merge conflicts";
  }
  if (pr.threads) {
    return "Triage review threads";
  }
  if (["FAILURE", "ERROR"].includes(pr.ci)) {
    return "Fix failing checks";
  }
  if (pr.decision === "CHANGES_REQUESTED") {
    return "Address requested changes";
  }
  if (pr.draft) {
    return "Finish draft";
  }
  if (pr.base !== trunk) {
    if (!rows.some((parent) => parent.head === pr.base && parent.state === "OPEN")) {
      return "Check the base: no open parent";
    }
    return "Wait for parent to land";
  }
  if (pr.decision === "REVIEW_REQUIRED") {
    return "Request a review";
  }
  if (pr.ci === "PENDING" || pr.ci === "EXPECTED") {
    return "Wait for checks";
  }
  if (pr.mergeState === "BEHIND") {
    return "Update from parent";
  }
  if (pr.mergeState !== "CLEAN" || pr.conflicts !== "MERGEABLE") {
    return "Inspect merge requirements";
  }
  return "Ready for individual landing";
}

export type Method = "merge" | "rebase";
export interface Cascade {
  id: string;
  method: Method;
  supplement: string;
  steps: { number: number; base: string; head: string; owner: Owner }[];
  index: number;
  phase: "running" | "blocked" | "complete" | "stopped";
  note: string;
  send: string;
}

export interface StackState {
  repo: string;
  checkout: string;
  trunk: string;
  updated: string;
  rows: Row[];
  cascade: Cascade | null;
  lastAction: string;
}

export function emptyState(): StackState {
  return {
    repo: "",
    checkout: "",
    trunk: "",
    updated: "",
    rows: [],
    cascade: null,
    lastAction: "",
  };
}
