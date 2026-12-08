import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnRunner, type Runner } from "../../../../src/host/runner.ts";
import { gitIn, makeRepo } from "../../../../test/review/fixtures.ts";
import { prUrl, type InboxPr } from "../state.ts";

const timestamp = "2026-10-23T10:00:00Z";

export function inboxFixture() {
  const cache = mkdtempSync(join(tmpdir(), "surface-inbox-"));
  const first = makeRepo();
  const second = makeRepo();
  writeFileSync(join(second.root, "src/auth.ts"), "export const other = true;\n");
  gitIn(second.root, "commit", "-qam", "simplify");
  second.headSha = gitIn(second.root, "rev-parse", "HEAD");
  const repos = new Map([["acme/widgets", first], ["acme/other", second]]);
  const one: InboxPr = {
    role: "requested", repo: "acme/widgets", number: 42, author: "alice", title: "Loosen token check",
    decision: "APPROVED", updatedAt: timestamp, isDraft: false, base: first.baseSha, head: first.headSha,
    baseBranch: "main", headBranch: "loosen", defaultBranch: "main", fromFork: false,
  };
  const two: InboxPr = {
    role: "requested", repo: "acme/other", number: 42, author: "bob", title: "Simplify token check",
    decision: "CHANGES_REQUESTED", updatedAt: timestamp, isDraft: true, base: second.baseSha, head: second.headSha,
    baseBranch: "main", headBranch: "simplify", defaultBranch: "main", fromFork: false,
  };
  // The signed-in user's own draft, stacked on #42 and reusing its repository's commits.
  const mine: InboxPr = {
    role: "authored", repo: "acme/widgets", number: 7, author: "reviewer", title: "Try a stricter check",
    decision: null, updatedAt: timestamp, isDraft: true, base: first.baseSha, head: first.headSha,
    baseBranch: "loosen", headBranch: "stricter", defaultBranch: "main", fromFork: false,
  };
  const prs = [one, two, mine];
  const publishHeads = () => {
    for (const pr of prs) {
      gitIn(repos.get(pr.repo)!.root, "update-ref", `refs/pull/${pr.number}/head`, pr.head);
    }
  };
  publishHeads();
  const posts: { endpoint: string; body: unknown }[] = [];
  const searches: string[] = [];
  let activeLogin = "reviewer";
  const runner: Runner = async (command, args, options) => {
    const result = (stdout: string) => ({ stdout, stderr: "", code: 0 });
    if (command === "git") {
      const i = args.findIndex((arg) => arg.startsWith("https://github.com/"));
      if (i >= 0) {
        const repo = args[i].slice("https://github.com/".length, -".git".length);
        return spawnRunner(command, args.map((arg, index) => index === i ? repos.get(repo)!.root : arg), options);
      }
      return spawnRunner(command, args, options);
    }
    if (command === "gh" && args[0] === "pr" && args[1] === "view") {
      const pr = prs.find((row) => prUrl(row) === args[2])!;
      return result(JSON.stringify({
        number: pr.number, title: pr.title, author: { login: pr.author }, url: prUrl(pr), body: "Read the change.",
        baseRefName: "main", headRefName: "feature", baseRefOid: pr.base, headRefOid: pr.head, isDraft: pr.isDraft, state: "OPEN",
      }));
    }
    if (command === "gh" && args[0] === "api" && args[1] === "--hostname" && args[2] === "github.com") {
      const endpoint = args[3];
      if (endpoint === "user") {
        return result(activeLogin + "\n");
      }
      if (endpoint === "graphql") {
        const search = args.find((arg) => arg.startsWith("search=")) ?? "";
        searches.push(search);
        const role = search.includes("author:@me") ? "authored" : "requested";
        const rows = prs.filter((pr) => pr.role === role && (!search.includes(" repo:") || search.includes(` repo:${pr.repo} `)));
        return result(JSON.stringify(rows.map((pr) => ({
          data: {
            viewer: { login: activeLogin },
            search: {
              issueCount: rows.length,
              nodes: [{
                repository: { nameWithOwner: pr.repo, defaultBranchRef: { name: pr.defaultBranch } }, number: pr.number, title: pr.title, author: { login: pr.author },
                isDraft: pr.isDraft, reviewDecision: pr.decision, updatedAt: pr.updatedAt, headRefOid: pr.head, baseRefOid: pr.base,
                baseRefName: pr.baseBranch, headRefName: pr.headBranch, isCrossRepository: pr.fromFork,
              }],
            },
          },
        })).concat(rows.length ? [] : [{ data: { viewer: { login: activeLogin }, search: { issueCount: 0, nodes: [] } } }])));
      }
      if (args.includes("POST")) {
        posts.push({ endpoint: args[5], body: JSON.parse(options.input ?? "{}") });
        return result(JSON.stringify({ id: 42, path: "src/auth.ts", line: 3, side: "RIGHT", body: "Published" }));
      }
      if (args.some((arg) => arg.endsWith("/comments"))) {
        return result("");
      }
    }
    throw new Error(`unexpected fixture command ${command} ${args.join(" ")}`);
  };
  return {
    one, two, mine, cache, runner, posts, searches, first, second,
    asUser(login: string) { activeLogin = login; },
    pushFirst() {
      writeFileSync(join(first.root, "src/auth.ts"), "export const afterPush = 3;\n");
      gitIn(first.root, "commit", "-qam", "move head");
      one.head = gitIn(first.root, "rev-parse", "HEAD");
      publishHeads();
    },
    cleanup() {
      for (const root of [cache, first.root, second.root]) {
        rmSync(root, { force: true, recursive: true });
      }
    },
  };
}
