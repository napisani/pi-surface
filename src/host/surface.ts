import type { Json } from "./decode.ts";
import { applyPatch, type PatchOp } from "./patch.ts";
import type { Runner } from "./runner.ts";
import { startSurfaceServer, type ServedWorkflow, type SurfaceServer } from "./server.ts";
import { Store } from "./store.ts";
import { messageOf, SurfaceError, type AnyWorkflow, type OpsEntry, type SurfaceAction, type SurfaceContext, type WorkflowDefinition, type WorkflowId, type WorkflowSession } from "./workflow.ts";

/** What the Pi wiring supplies to the host; tests fake it. */
export interface SurfaceHost {
  /** Durably records one batch so resume can replay it. */
  persist(entry: OpsEntry): void;
  /** Delivers a page event to the agent, starting a turn if it is idle. */
  notifyAgent(workflow: WorkflowId, content: string, action: SurfaceAction): void;
  /** Queues a page event for the agent's next turn without starting one; falls back to notifyAgent. */
  inform?(workflow: WorkflowId, content: string, action: SurfaceAction): void;
  /** Called after every change, e.g. to refresh a status line. */
  changed?(workflow: WorkflowId): void;
  /** Called the first time a workflow's page URL is handed out. */
  opened?(url: string): void;
  now?(): string;
  runner: Runner;
  /** Pi's merged settings as plain JSON. */
  settings?(): Json;
  /** The models Pi can run, as provider/id. */
  models?(): string[];
}

export interface TypedRunning<S, Sess> {
  session: Sess;
  store: Store<S>;
}

export interface Running extends ServedWorkflow {
  session: WorkflowSession<unknown>;
  saves: SaveQueue;
}

/** One workflow's writes of the state it persists itself, run in order, and the last one's failure. */
class SaveQueue {
  #queue: Promise<void> = Promise.resolve();
  #error: string | undefined;

  add(what: string, write: () => Promise<void>): void {
    this.#queue = this.#queue.then(async () => {
      try {
        await write();
        this.#error = undefined;
      } catch (error) {
        this.#error = `could not save ${what}: ${messageOf(error)}`;
      }
    });
  }

  /** Resolves once every queued write has finished, failed or not. */
  drained(): Promise<void> {
    return this.#queue;
  }

  async saved(): Promise<void> {
    await this.#queue;
    if (this.#error) {
      throw new SurfaceError(this.#error);
    }
  }
}

/**
 * Runs every workflow for one session: their stores, sessions and the one
 * server. State is rebuilt from the persisted batches at construction.
 */
export class Surface {
  readonly workflows = new Map<WorkflowId, Running>();
  #host: SurfaceHost;
  #webRoot: string;
  #server: Promise<SurfaceServer> | undefined;
  #opened = new Set<WorkflowId>();
  #touched = new Set<WorkflowId>();

  constructor(host: SurfaceHost, definitions: AnyWorkflow[], webRoot: string, entries: OpsEntry[] = []) {
    this.#host = host;
    this.#webRoot = webRoot;
    for (const definition of definitions) {
      if (this.workflows.has(definition.id)) {
        throw new Error(`duplicate workflow id "${definition.id}"`);
      }
      const state = definition.emptyState();
      for (const entry of entries) {
        if (entry.workflow !== definition.id) {
          continue;
        }
        applyPatch(state, entry.ops);
        this.#touched.add(definition.id);
      }
      const store = new Store<unknown>(state);
      const saves = new SaveQueue();
      const session = definition.create(this.#context(definition, store, saves));
      this.workflows.set(definition.id, { definition, store, session, saves, hasState: () => this.#touched.has(definition.id), saved: () => saves.saved() });
    }
  }

  #now(): string {
    return this.#host.now?.() ?? new Date().toISOString();
  }

  #context(definition: AnyWorkflow, store: Store<unknown>, saves: SaveQueue): SurfaceContext<unknown> {
    const id = definition.id;
    const apply = (ops: PatchOp[], log: boolean) => {
      if (!ops.length) {
        return;
      }
      store.apply(ops);
      if (log) {
        this.#host.persist({ workflow: id, ops });
      }
      this.#touched.add(id);
      this.#host.changed?.(id);
    };
    return {
      store,
      commit: (ops: PatchOp[]) => apply(ops, definition.persistence !== "own"),
      remember: (ops: PatchOp[]) => apply(ops, true),
      save: (what, write) => saves.add(what, write),
      notifyAgent: (content, action) => this.#host.notifyAgent(id, content, action),
      inform: (content, action) => (this.#host.inform ?? this.#host.notifyAgent)(id, content, action),
      url: async (options) => {
        const url = await this.url(id);
        if (options?.open === true || (options?.open !== false && !this.#opened.has(id))) {
          this.#opened.add(id);
          this.#host.opened?.(url);
        }
        return url;
      },
      now: () => this.#now(),
      runner: this.#host.runner,
      settings: () => this.#host.settings?.() ?? {},
      models: () => this.#host.models?.() ?? [],
    };
  }

  /** Lets workflows that persist their own state reload it; one failing does not stop the others. */
  async restore(): Promise<{ workflow: WorkflowId; error: string }[]> {
    const failures: { workflow: WorkflowId; error: string }[] = [];
    for (const [id, running] of this.workflows) {
      if (!this.#touched.has(id) || !running.session.restore) {
        continue;
      }
      try {
        // oxlint-disable-next-line no-await-in-loop -- workflows restore one at a time so their failures stay separate
        await running.session.restore();
      } catch (error) {
        failures.push({ workflow: id, error: error instanceof Error ? error.message : String(error) });
      }
    }
    return failures;
  }

  running(id: WorkflowId): Running {
    const running = this.workflows.get(id);
    if (!running) {
      throw new SurfaceError(`unknown workflow "${id}"`);
    }
    return running;
  }

  /** A workflow's session and store, typed by the definition that made them. */
  typed<S, A, Sess extends WorkflowSession<A>>(definition: WorkflowDefinition<S, A, Sess>): TypedRunning<S, Sess> {
    const running = this.running(definition.id);
    // SAFETY: the constructor made this session with definition.create and seeded the store with definition.emptyState().
    return { session: running.session as Sess, store: running.store as Store<S> };
  }

  hasState(id: WorkflowId): boolean {
    return this.#touched.has(id);
  }

  /** True while the server is up or starting. */
  get serving(): boolean {
    return this.#server !== undefined;
  }

  /** The index page, or a workflow's page. Starts the server on first use. */
  async url(id?: WorkflowId): Promise<string> {
    if (id !== undefined) {
      this.running(id);
    }
    if (!this.#server) {
      this.#server = startSurfaceServer({ workflows: this.workflows, webRoot: this.#webRoot, models: () => this.#host.models?.() ?? [] });
      this.#server.catch(() => (this.#server = undefined));
    }
    const base = (await this.#server).url;
    return id === undefined ? base : `${base}${id}/`;
  }

  async close(): Promise<void> {
    const server = this.#server;
    this.#server = undefined;
    await Promise.all([...this.workflows.values()].map(async (running) => {
      // Earlier writes land before close releases what guards the files, such
      // as the plan's lock; close itself may queue a last write.
      await running.saves.drained();
      await running.session.close?.();
      await running.saves.drained();
    }));
    if (server) {
      await (await server).close();
    }
  }
}
