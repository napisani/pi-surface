import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { Type } from "typebox";
import { decode, type Json } from "../../../src/host/decode.ts";
import { run, type Runner } from "../../../src/host/runner.ts";
import { SurfaceError } from "../../../src/host/workflow.ts";
import { git, hasCommit, viewPr } from "../../../src/kit/git.ts";
import type { Target } from "../../../src/kit/review/state.ts";
import { Oid, prUrl, RepoName, type InboxPr, type InboxRole } from "./state.ts";

const Login = Type.String({ pattern: "^[A-Za-z0-9-]+$" });

export function githubRunner(runner: Runner): Runner {
  return (command, args, options) => runner(command, command === "gh" && args[0] === "api" ? ["api", "--hostname", "github.com", ...args.slice(1)] : args, options);
}

export async function githubLogin(runner: Runner, cwd: string): Promise<string> {
  const out = await run(runner, cwd, "gh", ["api", "user", "--jq", ".login"]);
  return decode(Login, out.trim(), "GitHub login");
}

const Search = `
query($search: String!, $endCursor: String) {
  viewer { login }
  search(query: $search, type: ISSUE, first: 100, after: $endCursor) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on PullRequest {
        repository { nameWithOwner defaultBranchRef { name } }
        number title author { login } isDraft reviewDecision updatedAt headRefOid baseRefOid
        baseRefName headRefName isCrossRepository
      }
    }
  }
}
`;

const Row = Type.Object({
  repository: Type.Object({ nameWithOwner: RepoName, defaultBranchRef: Type.Union([Type.Object({ name: Type.String() }), Type.Null()]) }),
  baseRefName: Type.String(),
  headRefName: Type.String(),
  isCrossRepository: Type.Boolean(),
  number: Type.Integer({ minimum: 1 }),
  title: Type.String(),
  author: Type.Union([Type.Object({ login: Type.String() }), Type.Null()]),
  isDraft: Type.Boolean(),
  reviewDecision: Type.Union([Type.String(), Type.Null()]),
  updatedAt: Type.String(),
  headRefOid: Oid,
  baseRefOid: Oid,
});

const Pages = Type.Array(Type.Object({
  data: Type.Object({
    viewer: Type.Object({ login: Login }),
    search: Type.Object({ nodes: Type.Array(Type.Union([Row, Type.Null()])), issueCount: Type.Integer() }),
  }),
}), { minItems: 1 });

async function searchPrs(runner: Runner, cwd: string, search: string, role: InboxRole) {
  const content = await run(runner, cwd, "gh", ["api", "graphql", "--paginate", "--slurp", "-f", `query=${Search}`, "-f", `search=${search}`]);
  const json: Json = JSON.parse(content);
  const pages = decode(Pages, json, "GitHub pull request search");
  const login = pages[0].data.viewer.login;
  const prs: InboxPr[] = [];
  for (const { data } of pages) {
    if (data.viewer.login !== login) {
      throw new SurfaceError("the GitHub account changed while refreshing; retry");
    }
    for (const row of data.search.nodes) {
      if (row) {
        prs.push({
          role, repo: row.repository.nameWithOwner, number: row.number, title: row.title, author: row.author?.login ?? "",
          decision: row.reviewDecision, isDraft: row.isDraft, updatedAt: row.updatedAt, base: row.baseRefOid, head: row.headRefOid,
          baseBranch: row.baseRefName, headBranch: row.headRefName, defaultBranch: row.repository.defaultBranchRef?.name ?? "", fromFork: row.isCrossRepository,
        });
      }
    }
  }
  return { login, prs, limited: pages.some(({ data }) => data.search.issueCount > 1000) };
}

/** Open PRs requesting the signed-in account's review, then its own open PRs, drafts included. */
export async function inboxPrs(runner: Runner, cwd: string, repo: string) {
  if (repo) {
    decode(RepoName, repo, "repository (owner/name)");
  }
  const scope = `is:pr is:open sort:updated-desc${repo ? ` repo:${repo}` : ""}`;
  const [requested, authored] = await Promise.all([
    searchPrs(runner, cwd, `${scope} user-review-requested:@me`, "requested"),
    searchPrs(runner, cwd, `${scope} author:@me`, "authored"),
  ]);
  if (requested.login !== authored.login) {
    throw new SurfaceError("the GitHub account changed while refreshing; retry");
  }
  const prs = new Map<string, InboxPr>();
  for (const pr of [...requested.prs, ...authored.prs]) {
    const key = prUrl(pr).toLowerCase();
    if (!prs.has(key)) {
      prs.set(key, pr);
    }
  }
  return { login: requested.login, prs: [...prs.values()], limited: requested.limited || authored.limited };
}

/** Fetches Git objects only. Saved snapshots retain both commit tips across force pushes. */
export async function cacheComparison(runner: Runner, root: string, login: string, entry: InboxPr, now: string) {
  const cache = join(root, login.toLowerCase(), entry.repo.toLowerCase() + ".git");
  await mkdir(cache, { recursive: true, mode: 0o700 });
  const pr = await viewPr(runner, root, prUrl(entry));
  if (pr.url.toLowerCase() !== prUrl(entry).toLowerCase() || pr.headSha !== entry.head || pr.baseSha !== entry.base) {
    throw new SurfaceError("this PR moved since the inbox loaded; refresh the inbox and try again");
  }
  if (pr.state.toUpperCase() !== "OPEN") {
    throw new SurfaceError("this PR is no longer open; refresh the inbox");
  }
  const initialized = await runner("git", ["--git-dir=.", "rev-parse", "--is-bare-repository"], { cwd: cache });
  if (initialized.code !== 0) {
    await git(runner, cache, "init", "--bare");
  } else if (initialized.stdout.trim() !== "true") {
    throw new SurfaceError("the review cache path is not a bare Git repository");
  }
  const missing = [
    !(await hasCommit(runner, cache, entry.base)) && entry.base,
    !(await hasCommit(runner, cache, entry.head)) && `refs/pull/${pr.number}/head`,
  ].filter((ref): ref is string => Boolean(ref));
  if (missing.length) {
    const remote = `https://github.com/${entry.repo}.git`;
    await git(runner, cache, "-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential", "fetch",
      "--no-tags", "--no-write-fetch-head", "--no-auto-maintenance", remote, ...missing);
  }
  if (!(await hasCommit(runner, cache, entry.head)) || !(await hasCommit(runner, cache, entry.base))) {
    throw new SurfaceError("this PR moved while fetching; refresh the inbox and try again");
  }
  const refs = [...new Set([entry.base, entry.head])].map((oid) => `update refs/surface/commits/${oid} ${oid}\n`);
  await run(runner, cache, "git", ["update-ref", "--stdin"], refs.join(""));
  const mergeBase = (await git(runner, cache, "merge-base", entry.base, entry.head)).trim();
  const target: Target = {
    worktree: cache, repository: "bare", mode: "pinned", baseRef: pr.baseRef,
    mergeBase, head: entry.head, branch: pr.headRef, title: pr.title, revision: 1, loadedAt: now,
  };
  return { target, pr };
}
