import { randomUUID } from "node:crypto";
import { isAbsolute } from "node:path";
import { sendAgentPrompt } from "../../../src/kit/muxsy.ts";
import { checkPageUrl, type PageReceipt } from "../../../src/kit/stackPageReply.ts";
import { add, at, replace } from "../../../src/host/ptr.ts";
import { run } from "../../../src/host/runner.ts";
import { messageOf, SurfaceError, type SurfaceContext } from "../../../src/host/workflow.ts";
import type { Action } from "./actions.ts";
import { discover, discoverChain, readPull } from "./github.ts";
import { bindOwners, checkOrigin } from "./owners.ts";
import type { Cascade, Owner, PageKind, Row, StackPageLink, StackState } from "./state.ts";

const ptr = at<StackState>();
const sameOwner = (a: Owner | null, b: Owner | null) =>
  a && b && a.agent === b.agent && a.path === b.path && a.session === b.session;

export class StackSession {
  ctx: SurfaceContext<StackState>;
  busy = false;
  constructor(ctx: SurfaceContext<StackState>) {
    this.ctx = ctx;
  }
  get state() {
    return this.ctx.store.state;
  }

  async exclusive<T>(operation: () => Promise<T>) {
    if (this.busy) {
      throw new SurfaceError("Another stack action is in progress.");
    }
    this.busy = true;
    try {
      return await operation();
    } finally {
      this.busy = false;
    }
  }

  async open(checkout: string, repo: string, seed: number) {
    return this.exclusive(async () => {
      if (this.state.cascade?.phase === "running") {
        throw new SurfaceError("Stop the current cascade before opening another stack.");
      }
      if (!isAbsolute(checkout)) {
        throw new SurfaceError("Use the absolute path of a checkout.");
      }
      const runner = this.ctx.runner;
      await checkOrigin(runner, checkout, repo);
      const trunk = (
        await run(runner, checkout, "gh", [
          "repo",
          "view",
          repo,
          "--json",
          "defaultBranchRef",
          "--jq",
          ".defaultBranchRef.name",
        ])
      ).trim();
      const pulls = await discover(runner, checkout, repo, trunk, seed);
      const rows = this.keepPages(repo, await bindOwners(runner, checkout, pulls));
      this.ctx.commit([
        replace(ptr("repo"), repo),
        replace(ptr("checkout"), checkout),
        replace(ptr("trunk"), trunk),
        replace(ptr("rows"), rows),
        replace(ptr("cascade"), null),
        replace(ptr("lastAction"), ""),
        replace(ptr("updated"), this.ctx.now()),
      ]);
      return this.ctx.url({ open: true });
    });
  }

  private async refresh() {
    const { checkout, repo, rows } = this.state;
    await checkOrigin(this.ctx.runner, checkout, repo);
    const pulls = await Promise.all(
      rows.map((row) => readPull(this.ctx.runner, checkout, repo, row.number)),
    );
    const fresh = this.keepPages(repo, await bindOwners(this.ctx.runner, checkout, pulls));
    this.ctx.commit([replace(ptr("rows"), fresh), replace(ptr("updated"), this.ctx.now())]);
    return fresh;
  }

  private keepPages(repo: string, rows: Row[]): Row[] {
    if (repo !== this.state.repo) {
      return rows;
    }
    return rows.map((row) => {
      const previous = this.state.rows.find((pr) => pr.number === row.number);
      return previous?.pages && previous.head === row.head && sameOwner(previous.owner, row.owner)
        ? { ...row, pages: previous.pages }
        : row;
    });
  }

  private setPage(index: number, kind: PageKind, page: StackPageLink | undefined) {
    const pages = { ...this.state.rows[index].pages };
    if (page) {
      pages[kind] = page;
    } else {
      delete pages[kind];
    }
    this.ctx.commit([add(ptr("rows", index, "pages"), pages)]);
  }

  recordPage(receipt: PageReceipt) {
    checkPageUrl(receipt);
    const index = this.state.rows.findIndex((pr) => pr.number === receipt.number);
    const row = this.state.rows[index];
    const page = row?.pages?.[receipt.kind];
    if (
      receipt.repo.toLowerCase() !== this.state.repo.toLowerCase() ||
      !row?.owner ||
      page?.request !== receipt.request
    ) {
      throw new SurfaceError("Stale or mismatched page report; no link changed.");
    }
    this.setPage(index, receipt.kind, { url: receipt.url });
  }

  private setRun(cascade: Cascade) {
    this.ctx.commit([replace(ptr("cascade"), cascade)]);
  }

  private async send(row: Row, task: string) {
    if (!row.owner) {
      throw new SurfaceError(row.ownerIssue);
    }
    const { repo } = this.state;
    await checkOrigin(this.ctx.runner, row.owner.path, repo);
    const envelope =
      `Work only in your owning worktree for ${repo}#${row.number}. Verify the checkout, branch and PR base first; stop on mismatch.\n` +
      `Expected worktree, branch and parent: ${JSON.stringify([row.owner.path, row.head, row.base])}.\n` +
      task;
    return sendAgentPrompt(this.ctx.runner, row.owner.path, row.owner.agent, envelope);
  }

  private async dispatchStep(cascade: Cascade, rows: Row[]) {
    const step = cascade.steps[cascade.index];
    const row = rows.find((pr) => pr.number === step.number);
    try {
      if (
        !row ||
        row.state !== "OPEN" ||
        row.head !== step.head ||
        row.base !== step.base ||
        !sameOwner(step.owner, row.owner)
      ) {
        throw new SurfaceError(
          "PR, parent or owner changed. Refresh before starting a new cascade.",
        );
      }
      if (row.queuePosition !== null) {
        throw new SurfaceError("PR is already queued for landing; no parent update sent.");
      }
      const chain = await discoverChain(
        this.ctx.runner,
        this.state.checkout,
        this.state.repo,
        this.state.trunk,
        row.number,
      );
      const tail = chain.slice(chain.findIndex((pr) => pr.number === row.number));
      const remaining = cascade.steps.slice(cascade.index);
      if (
        tail.length !== remaining.length ||
        tail.some(
          (pr, i) =>
            pr.number !== remaining[i].number ||
            pr.baseRefName !== remaining[i].base ||
            pr.headRefName !== remaining[i].head,
        )
      ) {
        throw new SurfaceError(
          "The remaining stack changed. Reopen it before starting another cascade.",
        );
      }
      const skill = cascade.method === "merge" ? "merge-parent-into-branch" : "rebase-from-parent";
      const task =
        `Load /skill:${skill} by name and follow it using the expected parent. If unavailable or ambiguous, stop and report blocked. Update and push only your branch; never land a PR. Report the pushed head or the blocker.\n` +
        (cascade.supplement
          ? "Additional instructions for this update:\n" + cascade.supplement
          : "");
      const send = await this.send(row, task);
      this.setRun({
        ...cascade,
        send,
        note: "Waiting for " + step.owner.agent + " in " + step.owner.session,
      });
      this.ctx.notifyAgent(
        `Monitor cascade ${cascade.id}, PR #${step.number}, muxsy send ${send} to agent ${step.owner.agent}. Wait for this send and report the outcome with surface_stack_report. Do not send the prompt again.`,
        { type: "cascade.monitor" },
      );
    } catch (error) {
      this.setRun({ ...cascade, phase: "blocked", note: messageOf(error) });
      throw error;
    }
  }

  private async requestPage(index: number, kind: PageKind) {
    const row = this.state.rows[index];
    const previous = row.pages?.[kind];
    const request = randomUUID();
    const open =
      kind === "review"
        ? "Load /skill:surface-code-review and call surface_review_open for this PR in your worktree with live:true and reopen:true."
        : "Load /skill:surface-pr-feedback and call surface_feedback_open for this PR in your worktree with reopen:true. Follow its triage flow.";
    const task =
      open +
      ` Include stackReply with request "${request}" and agent set to the local coordinator agent ID from this muxsy message's reply address. The open tool reports its URL automatically.`;
    this.setPage(index, kind, previous?.url ? { request, url: previous.url } : { request });
    try {
      return await this.send(row, task);
    } catch (error) {
      if (this.state.rows[index].pages?.[kind]?.request === request) {
        this.setPage(index, kind, previous);
      }
      throw error;
    }
  }

  async handleAction(action: Action) {
    await this.exclusive(async () => {
      if (action.type === "stop") {
        const c = this.state.cascade;
        if (c?.phase !== "running" || c.id !== action.id) {
          throw new SurfaceError("This cascade is not running.");
        }
        this.setRun({
          ...c,
          phase: "stopped",
          note: "No further dispatch. A sent prompt may still finish.",
        });
        return;
      }
      if (action.type === "refresh") {
        await this.refresh();
        return;
      }
      const active = this.state.cascade;
      if (this.state.repo !== action.repo) {
        throw new SurfaceError("The open stack changed.");
      }
      if (
        active?.phase === "running" &&
        (action.type === "cascade" || active.steps[active.index].number === action.number)
      ) {
        throw new SurfaceError("Wait for the active update or stop further steps first.");
      }
      const before = this.state.rows;
      const rows = await this.refresh();
      const index = rows.findIndex((pr) => pr.number === action.number);
      if (index < 0) {
        throw new SurfaceError("PR is not in this stack.");
      }
      const row = rows[index];
      const targets = action.type === "cascade" ? rows.slice(index) : [row];
      const steps = targets.map((pr, i) => {
        if (!pr.owner) {
          throw new SurfaceError("#" + pr.number + ": " + pr.ownerIssue);
        }
        const previous = before[index + i];
        if (
          pr.state !== "OPEN" ||
          previous.base !== pr.base ||
          previous.head !== pr.head ||
          !sameOwner(pr.owner, previous.owner)
        ) {
          throw new SurfaceError("PR or owner changed. Check the refreshed stack and try again.");
        }
        if (i && pr.base !== targets[i - 1].head) {
          throw new SurfaceError(
            "The selected PRs no longer form a chain. Reopen from a current seed.",
          );
        }
        return { number: pr.number, head: pr.head, base: pr.base, owner: pr.owner };
      });
      if (action.type === "dispatch") {
        if (action.task === "prompt" && !action.text.trim()) {
          throw new SurfaceError("Enter a prompt.");
        }
        const send =
          action.task === "prompt"
            ? await this.send(row, action.text)
            : await this.requestPage(index, action.task);
        this.ctx.commit([
          replace(
            ptr("lastAction"),
            `#${row.number}: sent ${action.task} to ${steps[0].owner.session} (${send})`,
          ),
        ]);
        return;
      }
      const c: Cascade = {
        id: randomUUID(),
        method: action.method,
        supplement: action.text,
        steps,
        index: 0,
        phase: "running",
        note: "Dispatching",
        send: "",
      };
      this.setRun(c);
      await this.dispatchStep(c, rows);
    });
  }

  async report(id: string, send: string, success: boolean, note: string) {
    await this.exclusive(async () => {
      const c = this.state.cascade;
      if (!send || c?.phase !== "running" || c.id !== id || c.send !== send) {
        throw new SurfaceError("Stale report; no step advanced.");
      }
      if (!success) {
        this.setRun({ ...c, phase: "blocked", note });
        return;
      }
      const step = c.steps[c.index];
      let rows: Row[];
      try {
        await run(this.ctx.runner, this.state.checkout, "muxsy", [
          "agent",
          "wait",
          "--timeout",
          "0s",
          "--json",
          c.send,
        ]);
        rows = await this.refresh();
        const row = rows.find((pr) => pr.number === step.number);
        if (
          !row ||
          row.state !== "OPEN" ||
          row.head !== step.head ||
          row.base !== step.base ||
          !sameOwner(row.owner, step.owner)
        ) {
          throw new SurfaceError("PR or owner changed during the step.");
        }
        const comparison = await run(this.ctx.runner, this.state.checkout, "gh", [
          "api",
          "--hostname",
          "github.com",
          `repos/${this.state.repo}/compare/${row.baseOid}...${row.headOid}`,
          "--jq",
          ".status",
        ]);
        if (!["identical", "ahead"].includes(comparison.trim())) {
          throw new SurfaceError("The pushed head does not contain the current parent.");
        }
      } catch (error) {
        this.setRun({ ...c, phase: "blocked", note: messageOf(error) });
        throw error;
      }
      const next = { ...c, index: c.index + 1, send: "", note };
      if (next.index === c.steps.length) {
        this.setRun({ ...next, phase: "complete" });
        return;
      }
      this.setRun(next);
      await this.dispatchStep(next, rows);
    });
  }
}
