import { Type } from "typebox";
import type { ReviewState } from "../../../src/kit/review/state.ts";

export const RepoName = Type.String({ pattern: "^[A-Za-z0-9-]+/(?!\\.{1,2}$)[A-Za-z0-9_.-]+$" });
export const Oid = Type.String({ pattern: "^[a-f0-9]{40}$" });
export const Scope = Type.String({
  pattern: "^[a-z0-9-]+/[a-z0-9_.-]+#[1-9][0-9]*@[a-f0-9]{40}:[a-f0-9]{40}$",
  description: "Copy the exact snapshot scope from the page request.",
});

/** requested: someone asked for your review. authored: your own open PR, drafts included. */
export type InboxRole = "requested" | "authored";

export interface InboxPr {
  role: InboxRole;
  repo: string;
  number: number;
  title: string;
  author: string;
  updatedAt: string;
  isDraft: boolean;
  decision: string | null;
  base: string;
  head: string;
  baseBranch: string;
  headBranch: string;
  /** Empty when GitHub reports none. */
  defaultBranch: string;
  /** A fork's head branch lives in another repository, so it never parents a PR here. */
  fromFork: boolean;
}

export function scopeOf(pr: InboxPr): string {
  return `${pr.repo.toLowerCase()}#${pr.number}@${pr.base}:${pr.head}`;
}

/** Where a PR sits in a stack of listed PRs: 1-based, bottom first. */
export interface StackPlace {
  hasParent: boolean;
  index: number;
  /** The stack's PRs, bottom first; a PR with two PRs on top lists both at the next level. */
  members: InboxPr[];
}

/**
 * Stacks among the listed PRs: a PR whose base branch is another listed PR's head
 * branch, in the same repository, sits on top of it. Keyed by scope; lone PRs are absent.
 */
export function stacksOf(prs: readonly InboxPr[]): Map<string, StackPlace> {
  const branch = (repo: string, name: string) => `${repo.toLowerCase()}:${name}`;
  // Rows refreshed before branches were fetched have none, and must not all match each other.
  const known = prs.filter((pr) => pr.headBranch && pr.baseBranch);
  const byHead = new Map<string, InboxPr | undefined>();
  for (const pr of known) {
    if (!pr.fromFork) {
      const key = branch(pr.repo, pr.headBranch);
      byHead.set(key, byHead.has(key) ? undefined : pr);
    }
  }
  const parentOf = (pr: InboxPr) => (pr.baseBranch === pr.defaultBranch ? undefined : byHead.get(branch(pr.repo, pr.baseBranch)));
  const rootOf = (pr: InboxPr) => {
    const path = [pr];
    for (let parent = parentOf(pr); parent; parent = parentOf(parent)) {
      const loop = path.indexOf(parent);
      if (loop >= 0) {
        // Bases that loop have no bottom; every PR on or above the loop picks the same one.
        return { root: path.slice(loop).reduce((a, b) => (b.number < a.number ? b : a)), depth: path.length - 1 };
      }
      path.push(parent);
    }
    return { root: path[path.length - 1], depth: path.length - 1 };
  };
  const stacks = new Map<InboxPr, { pr: InboxPr; depth: number }[]>();
  for (const pr of known) {
    const { root, depth } = rootOf(pr);
    stacks.set(root, [...(stacks.get(root) ?? []), { pr, depth }]);
  }
  const places = new Map<string, StackPlace>();
  for (const entries of stacks.values()) {
    if (entries.length < 2) {
      continue;
    }
    const members = entries.toSorted((a, b) => a.depth - b.depth || a.pr.number - b.pr.number).map((e) => e.pr);
    members.forEach((pr, i) => places.set(scopeOf(pr), { index: i + 1, members, hasParent: parentOf(pr) !== undefined }));
  }
  return places;
}

/** A PR based on a branch other than the default whose parent PR is not listed. */
export function stackedOutside(pr: InboxPr, places: ReadonlyMap<string, StackPlace>): boolean {
  return Boolean(pr.baseBranch) && pr.baseBranch !== pr.defaultBranch && !places.get(scopeOf(pr))?.hasParent;
}

export function prUrl(pr: InboxPr): string {
  return `https://github.com/${pr.repo}/pull/${pr.number}`;
}

export interface InboxState {
  login: string;
  repo: string;
  updatedAt: string;
  limited: boolean;
  prs: InboxPr[];
  snapshots: Record<string, ReviewState>;
}

export function emptyInbox(): InboxState {
  return { login: "", repo: "", updatedAt: "", limited: false, prs: [], snapshots: {} };
}
