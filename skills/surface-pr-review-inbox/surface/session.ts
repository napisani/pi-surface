import { homedir } from "node:os";
import { join } from "node:path";
import { pointer, type PatchOp } from "../../../src/host/patch.ts";
import { SurfaceError, type SurfaceAction, type SurfaceContext, type WorkflowSession } from "../../../src/host/workflow.ts";
import { add, at, replace } from "../../../src/host/ptr.ts";
import { ReviewSession } from "../../../src/kit/review/session.ts";
import { emptyState } from "../../../src/kit/review/state.ts";
import type { InboxAction } from "./actions.ts";
import { cacheComparison, githubLogin, githubRunner, inboxPrs } from "./github.ts";
import { scopeOf, type InboxState } from "./state.ts";

const path = at<InboxState>();
export const TOOL_PREFIX = "surface_review_inbox";

export class InboxSession implements WorkflowSession<InboxAction> {
  readonly #ctx: SurfaceContext<InboxState>;
  readonly #root: string;
  readonly #runner;
  readonly #sessions = new Map<string, ReviewSession>();
  readonly #loading = new Map<string, Promise<void>>();
  #refreshing = false;
  readonly routes: Record<string, (query: URLSearchParams) => Promise<string>>;

  constructor(ctx: SurfaceContext<InboxState>, root = join(homedir(), ".cache", "pi-surface", "review-inbox")) {
    this.#ctx = ctx;
    this.#root = root;
    this.#runner = githubRunner(ctx.runner);
    this.routes = Object.fromEntries(["diff", "blob", "grep"].map((name) => [
      name, (query: URLSearchParams) => this.review(query.get("scope") ?? "").routes[name](query),
    ]));
  }

  get state(): InboxState {
    return this.#ctx.store.state;
  }

  status(): string | undefined {
    if (!this.state.login) {
      return undefined;
    }
    const mine = this.state.prs.filter((pr) => pr.role === "authored").length;
    return `${this.state.prs.length - mine} requested · ${mine} yours · @${this.state.login}`;
  }

  /**
   * A snapshot is logged whole when first loaded, so one saved by an older version
   * replays without fields added since; give each missing field its empty value.
   */
  async restore(): Promise<void> {
    const empty = emptyState();
    const ops: PatchOp[] = [];
    for (const [scope, snapshot] of Object.entries(this.state.snapshots)) {
      for (const [key, value] of Object.entries(empty)) {
        if (!Object.hasOwn(snapshot, key)) {
          ops.push({ op: "add", path: pointer("snapshots", scope, key), value });
        }
      }
    }
    this.#ctx.commit(ops);
  }

  async open(repo: string | undefined): Promise<string> {
    await this.refresh(repo);
    return this.#ctx.url();
  }

  async refresh(repo = this.state.repo): Promise<void> {
    if (this.#refreshing) {
      throw new SurfaceError("the inbox is already refreshing");
    }
    this.#refreshing = true;
    try {
      const { login, prs, limited } = await inboxPrs(this.#runner, homedir(), repo);
      if (this.state.login && login.toLowerCase() !== this.state.login.toLowerCase()) {
        throw new SurfaceError(`this inbox belongs to @${this.state.login}; switch back or open the inbox in a new Pi session`);
      }
      this.#ctx.commit([
        replace(path("login"), login), replace(path("repo"), repo), replace(path("prs"), prs),
        replace(path("updatedAt"), this.#ctx.now()), replace(path("limited"), limited),
      ]);
    } finally {
      this.#refreshing = false;
    }
  }

  review(scope: string): ReviewSession {
    if (!Object.hasOwn(this.state.snapshots, scope)) {
      throw new SurfaceError("open this PR snapshot in the inbox first");
    }
    return this.#scopedReview(scope);
  }

  async #verifyAccount(): Promise<void> {
    const login = await githubLogin(this.#runner, homedir());
    if (login.toLowerCase() !== this.state.login.toLowerCase()) {
      throw new SurfaceError(`this inbox belongs to @${this.state.login}; switch back before acting on GitHub`);
    }
  }

  #scopedReview(scope: string): ReviewSession {
    const cached = this.#sessions.get(scope);
    if (cached) {
      return cached;
    }
    const ctx = this.#ctx;
    const start = emptyState();
    const prefix = pointer("snapshots", scope);
    const scoped = new ReviewSession({
      ...ctx,
      runner: this.#runner,
      store: { get state() { return ctx.store.state.snapshots[scope] ?? start; } },
      commit: (ops: PatchOp[]) => {
        const scopedOps = ops.map((op) => ({ ...op, path: prefix + op.path }));
        ctx.commit(Object.hasOwn(this.state.snapshots, scope) ? scopedOps : [add(path("snapshots", scope), start), ...scopedOps]);
      },
      notifyAgent: (content, action) => {
        const target = scoped.state.target!;
        const details: SurfaceAction & { scope: string; action: SurfaceAction } = { type: "scoped", scope, action };
        ctx.notifyAgent([
          `Snapshot scope: ${scope} (pass this exact string as scope to every inbox tool).`,
          `Read only the named bare Git repository: ${JSON.stringify(target.worktree)}.`,
          `Base (merge base): ${target.mergeBase}. Head: ${target.head}. Use git -C with diff, grep and show; there is no checkout.`,
          "",
          content,
        ].join("\n"), details);
      },
    }, TOOL_PREFIX, () => this.#verifyAccount());
    this.#sessions.set(scope, scoped);
    return scoped;
  }

  async #load(scope: string): Promise<void> {
    if (Object.hasOwn(this.state.snapshots, scope)) {
      return;
    }
    const entry = this.state.prs.find((pr) => scopeOf(pr) === scope);
    if (!entry) {
      throw new SurfaceError("this snapshot is no longer in the inbox; refresh and select the PR again");
    }
    const work = this.#loading.get(scope);
    if (work) {
      return work;
    }
    const loading = (async () => {
      await this.#verifyAccount();
      const { target, pr } = await cacheComparison(this.#runner, this.#root, this.state.login, entry, this.#ctx.now());
      await this.#scopedReview(scope).loadComparison(target, pr);
    })();
    this.#loading.set(scope, loading);
    try {
      await loading;
    } finally {
      this.#loading.delete(scope);
    }
  }

  async handleAction(action: InboxAction): Promise<void> {
    switch (action.type) {
      case "inbox.refresh":
        await this.refresh(action.repo);
        break;
      case "inbox.load":
        await this.#load(action.scope);
        break;
      case "scoped":
        if (action.action.type === "refresh") {
          await this.#verifyAccount();
        }
        await this.review(action.scope).handleAction(action.action);
        break;
    }
  }
}
