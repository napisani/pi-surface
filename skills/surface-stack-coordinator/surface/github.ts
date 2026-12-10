import { Type } from "typebox";
import { decode } from "../../../src/host/decode.ts";
import { run, type Runner } from "../../../src/host/runner.ts";
import { SurfaceError } from "../../../src/host/workflow.ts";
import type { Pull } from "./state.ts";

const Branch = Type.String({ minLength: 1 });
const Oid = Type.String({ pattern: "^[a-f0-9]{40}$" });
export const Repo = Type.String({ pattern: "^[A-Za-z0-9-]+/(?!\\.{1,2}$)[A-Za-z0-9_.-]+$" });
const nullable = <T extends ReturnType<typeof Type.String> | ReturnType<typeof Type.Object>>(
  schema: T,
) => Type.Union([schema, Type.Null()]);
const PullNode = Type.Object({
  number: Type.Integer(),
  title: Type.String(),
  headRefName: Branch,
  baseRefName: Branch,
  headRefOid: Oid,
  baseRefOid: Oid,
  state: Type.String(),
  isDraft: Type.Boolean(),
  isCrossRepository: Type.Boolean(),
  mergeable: Type.String(),
  mergeStateStatus: Type.String(),
  mergeQueueEntry: nullable(Type.Object({ position: Type.Integer() })),
  reviewDecision: nullable(Type.String()),
  reviews: Type.Object({ totalCount: Type.Integer() }),
  reviewThreads: Type.Object({
    pageInfo: Type.Object({ hasNextPage: Type.Boolean() }),
    nodes: Type.Array(Type.Object({ isResolved: Type.Boolean() })),
  }),
  commits: Type.Object({
    nodes: Type.Array(
      Type.Object({
        commit: Type.Object({ statusCheckRollup: nullable(Type.Object({ state: Type.String() })) }),
      }),
    ),
  }),
});
const Query = `query($owner:String!, $name:String!, $number:Int!, $endCursor:String) {
  repository(owner:$owner,name:$name){pullRequest(number:$number){
    number title headRefName baseRefName headRefOid baseRefOid state isDraft isCrossRepository mergeable mergeStateStatus
    mergeQueueEntry { position } reviewDecision reviews(first:1) { totalCount }
    reviewThreads(first:100,after:$endCursor){nodes{isResolved} pageInfo{hasNextPage endCursor}}
    commits(last:1){nodes{commit{statusCheckRollup{state}}}}
  }}
}`;

export async function readPull(
  runner: Runner,
  cwd: string,
  repo: string,
  number: number,
): Promise<Pull> {
  const [owner, name] = repo.split("/");
  const raw = await run(runner, cwd, "gh", [
    "api",
    "--hostname",
    "github.com",
    "graphql",
    "--paginate",
    "--slurp",
    "-f",
    "query=" + Query,
    "-f",
    "owner=" + owner,
    "-f",
    "name=" + name,
    "-F",
    "number=" + number,
  ]);
  const pages = decode(
    Type.Array(
      Type.Object({ data: Type.Object({ repository: Type.Object({ pullRequest: PullNode }) }) }),
      { minItems: 1 },
    ),
    JSON.parse(raw),
    "PR status",
  );
  const pr = pages[pages.length - 1].data.repository.pullRequest;
  if (pr.isCrossRepository) {
    throw new SurfaceError(
      "Fork heads are not supported: the worktree must track this repository.",
    );
  }
  return {
    number: pr.number,
    title: pr.title,
    base: pr.baseRefName,
    head: pr.headRefName,
    baseOid: pr.baseRefOid,
    headOid: pr.headRefOid,
    state: pr.state,
    draft: pr.isDraft,
    decision: pr.reviewDecision || (pr.reviews.totalCount ? "Reviewed" : "No reviews"),
    ci: pr.commits.nodes[0]?.commit.statusCheckRollup?.state ?? "No checks reported",
    threads: pages.reduce(
      (count, page) =>
        count +
        page.data.repository.pullRequest.reviewThreads.nodes.filter((thread) => !thread.isResolved)
          .length,
      0,
    ),
    conflicts: pr.mergeable,
    mergeState: pr.mergeStateStatus,
    queuePosition: pr.mergeQueueEntry?.position ?? null,
  };
}

export async function discoverChain(
  runner: Runner,
  cwd: string,
  repo: string,
  trunk: string,
  seed: number,
) {
  const [owner, name] = repo.split("/");
  const query = `query($owner:String!, $name:String!, $endCursor:String) {
    repository(owner:$owner,name:$name){pullRequests(first:100,after:$endCursor,states:OPEN){
      nodes{number baseRefName headRefName isCrossRepository} pageInfo{hasNextPage endCursor}
    }}
  }`;
  const out = await run(runner, cwd, "gh", [
    "api",
    "--hostname",
    "github.com",
    "graphql",
    "--paginate",
    "--slurp",
    "-f",
    "query=" + query,
    "-f",
    "owner=" + owner,
    "-f",
    "name=" + name,
  ]);
  const nodes = Type.Array(
    Type.Object({
      number: Type.Integer(),
      baseRefName: Branch,
      headRefName: Branch,
      isCrossRepository: Type.Boolean(),
    }),
  );
  const pages = decode(
    Type.Array(
      Type.Object({
        data: Type.Object({ repository: Type.Object({ pullRequests: Type.Object({ nodes }) }) }),
      }),
    ),
    JSON.parse(out),
    "open PR branches",
  );
  const prs = pages
    .flatMap((p) => p.data.repository.pullRequests.nodes)
    .filter((pr) => !pr.isCrossRepository);
  const first = prs.find((pr) => pr.number === seed);
  if (!first) {
    throw new SurfaceError("Use an open PR in this repository, not a fork.");
  }
  function neighbor(field: "headRefName" | "baseRefName", branch: string) {
    const candidates = prs.filter((pr) => pr[field] === branch);
    if (candidates.length > 1) {
      throw new SurfaceError("Ambiguous stack at " + branch + "; expected a single chain.");
    }
    return candidates[0];
  }
  const seen = new Set<number>();
  let root = first;
  while (root.baseRefName !== trunk) {
    if (seen.has(root.number)) {
      throw new SurfaceError("Cycle at #" + root.number);
    }
    seen.add(root.number);
    const parent = neighbor("headRefName", root.baseRefName);
    if (!parent) {
      throw new SurfaceError(
        "No open parent for " + root.baseRefName + ". Check the base after landing its parent.",
      );
    }
    root = parent;
  }
  const chain = [root];
  seen.clear();
  for (let pr = root; pr;) {
    if (seen.has(pr.number)) {
      throw new SurfaceError("Cycle at #" + pr.number);
    }
    seen.add(pr.number);
    const child = neighbor("baseRefName", pr.headRefName);
    if (!child) {
      break;
    }
    if (neighbor("headRefName", child.baseRefName)?.number !== pr.number) {
      throw new SurfaceError("Ambiguous parent of #" + child.number);
    }
    chain.push(child);
    pr = child;
  }
  return chain;
}

export async function discover(
  runner: Runner,
  cwd: string,
  repo: string,
  trunk: string,
  seed: number,
) {
  const chain = await discoverChain(runner, cwd, repo, trunk, seed);
  const pulls = await Promise.all(chain.map((pr) => readPull(runner, cwd, repo, pr.number)));
  if (
    pulls.some(
      (pr, i) =>
        pr.base !== chain[i].baseRefName || pr.head !== chain[i].headRefName || pr.state !== "OPEN",
    )
  ) {
    throw new SurfaceError("Stack changed during discovery; reopen it.");
  }
  return pulls;
}
