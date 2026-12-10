import { isAbsolute } from "node:path";
import { Type } from "typebox";
import { decode } from "../../../src/host/decode.ts";
import { run, type Runner } from "../../../src/host/runner.ts";
import { SurfaceError } from "../../../src/host/workflow.ts";
import type { Pull, Row } from "./state.ts";

export async function checkOrigin(runner: Runner, checkout: string, repo: string) {
  const url = (await run(runner, checkout, "git", ["remote", "get-url", "origin"])).trim();
  const name =
    /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([^/]+\/[^/]+?)\/?$/
      .exec(url)?.[1]
      .replace(/\.git$/, "");
  if (name?.toLowerCase() !== repo.toLowerCase()) {
    throw new SurfaceError("The checkout's origin must match the GitHub repository.");
  }
}

const Agents = Type.Array(
  Type.Object({
    id: Type.String(),
    session: Type.String(),
    pane: Type.String(),
    state: Type.String(),
    kind: Type.String(),
    host: Type.Optional(Type.String()),
  }),
);

export async function bindOwners(runner: Runner, cwd: string, prs: Pull[]): Promise<Row[]> {
  const [trees, panes, raw] = await Promise.all([
    run(runner, cwd, "git", ["worktree", "list", "--porcelain", "-z"]),
    run(runner, cwd, "tmux", [
      "list-panes",
      "-a",
      "-F",
      "#{pane_id}\t#{session_id}\t#{session_name}\t#{pane_current_path}",
    ]),
    run(runner, cwd, "muxsy", ["agent", "list", "--json"]),
  ]);
  const agents = decode(Agents, JSON.parse(raw), "muxsy agents").filter(
    (a) => !a.host && a.state !== "exited",
  );
  const locations = panes
    .trimEnd()
    .split("\n")
    .map((line) => {
      const [pane, sessionId, session, path] = line.split("\t");
      return { pane, sessionId, session, path };
    });
  const coordinator = locations.find((p) => p.pane === process.env.TMUX_PANE)?.sessionId;
  const worktrees = trees.split("\0\0").map((record) => {
    const fields = record.split("\0");
    return {
      path: fields.find((f) => f.startsWith("worktree "))?.slice(9),
      head: fields.find((f) => f.startsWith("branch refs/heads/"))?.slice(18),
    };
  });
  return Promise.all(
    prs.map(async (pr) => {
      const matches = worktrees.filter((w) => w.head === pr.head);
      if (matches.length > 1) {
        return { ...pr, owner: null, ownerIssue: "Multiple worktrees on this branch" };
      }
      const path = matches[0]?.path;
      const candidates = path
        ? locations.filter((p) => {
            if (!p.path || !isAbsolute(p.path)) {
              return false;
            }
            const nearest = worktrees
              .filter((w) => w.path && (p.path === w.path || p.path.startsWith(w.path + "/")))
              .sort((a, b) => (b.path?.length ?? 0) - (a.path?.length ?? 0))[0];
            return nearest?.path === path && agents.some((a) => a.pane === p.pane);
          })
        : [];
      const pane = candidates[0];
      const sessionAgents = pane
        ? agents.filter((a) =>
            locations.some((p) => p.pane === a.pane && pane.sessionId === p.sessionId),
          )
        : [];
      const agent = sessionAgents[0];
      if (
        path &&
        candidates.length === 1 &&
        sessionAgents.length === 1 &&
        agent.kind === "pi" &&
        pane.sessionId !== coordinator
      ) {
        const root = await run(runner, pane.path, "git", ["rev-parse", "--show-toplevel"]);
        if (root.trim() === path) {
          return { ...pr, owner: { agent: agent.id, session: pane.session, path }, ownerIssue: "" };
        }
      }
      let ownerIssue = "Expected one Pi agent in a dedicated session";
      if (!path) {
        ownerIssue = "No local worktree on this branch";
      } else if (!candidates.length) {
        ownerIssue = "No live agent in this worktree";
      } else if (pane.sessionId === coordinator) {
        ownerIssue = "Use a separate coordinator session";
      }
      return { ...pr, owner: null, ownerIssue };
    }),
  );
}
