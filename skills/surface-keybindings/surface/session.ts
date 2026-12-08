import { createHash } from "node:crypto";
import { decode, type Json } from "../../../src/host/decode.ts";
import { run } from "../../../src/host/runner.ts";
import { messageOf, SurfaceError, type SurfaceContext, type WorkflowSession } from "../../../src/host/workflow.ts";
import type { RoundUpdate } from "../../../src/kit/rounds.ts";
import { resolveAction, type KeybindingsAction } from "./actions.ts";
import { CatalogIndex, chordLabel, type Catalog } from "./catalog.ts";
import { CatalogSchema } from "./catalogSchema.ts";
import { failLoad, loadCatalog, postProposals, updateRequests, type Change, type KeybindingsState, type ProposalInput } from "./state.ts";

/** What moved between two catalogs, matched by binding id. */
export function diffCatalogs(before: Catalog | undefined, after: Catalog): Change[] {
  if (!before) {
    return [];
  }
  const old = new Map(before.bindings.map((b) => [b.id, b]));
  const changes: Change[] = [];
  const describe = (b: Catalog["bindings"][number]) => `${b.action}${b.emits ? ` → ${chordLabel(b.emits)}` : ""}${b.inactive ? ` (not live)` : ""}`;
  for (const b of after.bindings) {
    const prev = old.get(b.id);
    old.delete(b.id);
    const base = { context: b.context, key: b.key, mods: b.mods, platforms: b.platforms };
    if (!prev) {
      changes.push({ kind: "added", ...base, after: describe(b) });
    } else if (describe(prev) !== describe(b)) {
      changes.push({ kind: "changed", ...base, before: describe(prev), after: describe(b) });
    }
  }
  for (const b of old.values()) {
    changes.push({ kind: "removed", context: b.context, key: b.key, mods: b.mods, platforms: b.platforms, before: describe(b) });
  }
  return changes;
}

export class KeybindingsSession implements WorkflowSession<KeybindingsAction> {
  readonly #ctx: SurfaceContext<KeybindingsState>;
  #catalog: Catalog | undefined;
  #text = "";
  #index: CatalogIndex | undefined;
  readonly routes: Record<string, (query: URLSearchParams) => Promise<string>>;

  constructor(ctx: SurfaceContext<KeybindingsState>) {
    this.#ctx = ctx;
    this.routes = { catalog: () => this.#catalogText() };
  }

  get state(): KeybindingsState {
    return this.#ctx.store.state;
  }

  status(): string | undefined {
    const c = this.state.catalog;
    if (!c) {
      return undefined;
    }
    const pending = this.state.requests.filter((r) => r.status === "pending").length;
    return `${c.bindings} bindings${pending ? `, ${pending} unsent` : ""}`;
  }

  /** Runs the extractor, loads what it prints, and returns the page URL. */
  async open(cwd: string, command: string[]): Promise<{ url: string; changes: Change[] }> {
    const changes = await this.#load(cwd, command);
    return { url: await this.#ctx.url(), changes };
  }

  async #load(cwd: string, command: string[]): Promise<Change[]> {
    const [program, ...args] = command;
    if (!program) {
      throw new SurfaceError("the extractor command is empty");
    }
    const text = await run(this.#ctx.runner, cwd, program, args);
    let json: Json;
    try {
      json = JSON.parse(text);
    } catch (cause) {
      throw new SurfaceError(`the extractor did not print JSON: ${messageOf(cause)}`);
    }
    const catalog: Catalog = decode(CatalogSchema, json, "keybinding catalog");
    const changes = diffCatalogs(this.#catalog, catalog);
    this.#catalog = catalog;
    this.#text = JSON.stringify(catalog);
    this.#index = new CatalogIndex(catalog);
    const info = {
      cwd,
      command,
      revision: createHash("sha256").update(this.#text).digest("hex").slice(0, 16),
      generatedAt: catalog.generatedAt,
      bindings: catalog.bindings.length,
      contexts: catalog.contexts.length,
      upstreams: catalog.upstreams,
      loadedAt: this.#ctx.now(),
    };
    this.#ctx.commit(loadCatalog(this.state, info, changes));
    return changes;
  }

  /** Reloads with the command the catalog came from; a failure keeps the old catalog and shows why. */
  async refresh(): Promise<Change[]> {
    const c = this.state.catalog;
    if (!c) {
      throw new SurfaceError("open the keybindings page with surface_keybindings_open first");
    }
    try {
      return await this.#load(c.cwd, c.command);
    } catch (error) {
      this.#ctx.commit(failLoad(this.state, messageOf(error)));
      throw error;
    }
  }

  async #catalogText(): Promise<string> {
    if (!this.#text && this.state.catalog) {
      // After a resume only the state replays; the catalog itself is re-read.
      await this.refresh();
    }
    return this.#text;
  }

  async updateRound(updates: (RoundUpdate & { requestId: string })[]): Promise<Change[]> {
    const changes = await this.refresh();
    this.#ctx.commit(updateRequests(this.state, updates, this.#ctx.now()));
    return changes;
  }

  async proposals(upstream: string, inputs: ProposalInput[]): Promise<string> {
    this.#ctx.commit(postProposals(this.state, upstream, inputs));
    return this.#ctx.url();
  }

  async handleAction(action: KeybindingsAction): Promise<void> {
    if (action.type === "refresh") {
      await this.refresh();
      return;
    }
    const { ops, message } = resolveAction(this.state, action, this.#ctx.now(), this.#index);
    this.#ctx.commit(ops);
    if (message) {
      this.#ctx.notifyAgent(message, action);
    }
  }
}
