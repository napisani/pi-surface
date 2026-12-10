import type { Json } from "../../../../src/host/decode.ts";
import type { Runner } from "../../../../src/host/runner.ts";

export function stackFixture() {
  const prs = ["Extract the date parser", "Use the parser in imports", "Retire legacy parsing"].map(
    (title, i) => ({
      number: i + 1,
      title,
      headRefName: "change-" + (i + 1),
      baseRefName: i ? "change-" + i : "main",
      isCrossRepository: false,
      headRefOid: "a".repeat(40),
      baseRefOid: "b".repeat(40),
      state: "OPEN",
      isDraft: false,
      mergeable: "MERGEABLE",
      mergeQueueEntry: null,
      mergeStateStatus: i ? "BLOCKED" : "CLEAN",
      reviewDecision: i ? "REVIEW_REQUIRED" : "APPROVED",
      reviews: { totalCount: i ? 0 : 1 },
      reviewThreads: {
        pageInfo: { hasNextPage: false },
        nodes: i === 1 ? [{ isResolved: false }] : [],
      },
      commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
    }),
  );
  const agents = prs.map((pr) => ({
    id: "a" + pr.number,
    kind: "pi",
    session: "s" + pr.number,
    pane: "%fixture" + pr.number,
    state: "settled",
  }));
  const sent: { agent: string; prompt: string }[] = [];
  const remote = { ancestry: "ahead", origin: "git@github.com:example/dates.git" };
  const runner: Runner = async (cmd, args, { cwd, input }) => {
    const ok = (stdout: string) => ({ stdout, stderr: "", code: 0 });
    const json = (value: Json) => ok(JSON.stringify(value));
    const [verb, sub] = args;
    if (cmd === "gh" && verb === "repo") {
      return ok("main");
    }
    if (cmd === "gh" && args.includes("graphql")) {
      const n = args.find((arg) => arg.startsWith("number="));
      if (n) {
        return json([
          {
            data: {
              repository: {
                pullRequest: prs.find((pr) => pr.number === Number(n.slice(7))) ?? null,
              },
            },
          },
        ]);
      }
      return json([
        {
          data: {
            repository: { pullRequests: { nodes: prs.filter((pr) => pr.state === "OPEN") } },
          },
        },
      ]);
    }
    if (cmd === "gh" && args.some((arg) => arg.includes("/compare/"))) {
      return ok(remote.ancestry);
    }
    const command = cmd + " " + verb;
    if (command === "git remote") {
      return ok(remote.origin);
    }
    if (command === "git rev-parse") {
      return ok(cwd);
    }
    if (command === "git worktree") {
      return ok(
        prs
          .map(
            (pr) =>
              "worktree /work/" + pr.number + "\0branch refs/heads/" + pr.headRefName + "\0\0",
          )
          .join(""),
      );
    }
    if (command === "tmux list-panes") {
      return ok(
        prs
          .map(
            (pr) =>
              "%fixture" +
              pr.number +
              "\t$" +
              pr.number +
              "\tpr-" +
              pr.number +
              "\t/work/" +
              pr.number,
          )
          .join("\n"),
      );
    }
    if (cmd === "muxsy" && sub === "list") {
      return json(agents);
    }
    if (cmd === "muxsy" && sub === "send") {
      const agent = args[3];
      sent.push({ agent, prompt: input ?? "" });
      return json({ id: "m" + sent.length, agent, state: "submitted" });
    }
    if (cmd === "muxsy" && sub === "wait") {
      return json({ result: "reached" });
    }
    throw new Error("Unexpected command " + cmd + " " + args.join(" "));
  };
  return { prs, agents, remote, sent, runner };
}
