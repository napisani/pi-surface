// Runs workflows the way the Pi extension does, without Pi: a real Surface
// with a host that records what it would persist and send.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { Json } from "../src/host/decode.ts";
import { applyPatch, type PatchOp } from "../src/host/patch.ts";
import { spawnRunner } from "../src/host/runner.ts";
import { Surface } from "../src/host/surface.ts";
import type { OpsEntry, SurfaceMessageDetails, WorkflowDefinition, WorkflowSession } from "../src/host/workflow.ts";

export const NOW = "2026-10-23T00:00:00Z";

export interface Notified {
  content: string;
  details: unknown;
}

export function runWorkflow<S, A, Sess extends WorkflowSession<A>>(definition: WorkflowDefinition<S, A, Sess>, webRoot = "/nonexistent", options: { settings?: Json; entries?: OpsEntry[] } = {}) {
  const messages: Notified[] = [];
  const batches: PatchOp[][] = [];
  const logged: OpsEntry[] = [];
  const opened: string[] = [];
  const surface = new Surface(
    {
      persist: (entry) => {
        batches.push(entry.ops);
        logged.push(entry);
      },
      notifyAgent: (_workflow, content, details) => messages.push({ content, details }),
      opened: (url) => opened.push(url),
      runner: spawnRunner,
      now: () => NOW,
      settings: () => options.settings ?? {},
      models: () => ["openai-codex/gpt-6-luna", "claude-bridge/claude-sonnet-5-5"],
    },
    [definition],
    webRoot,
    options.entries,
  );
  const { session, store } = surface.typed(definition);
  return {
    surface,
    session,
    store,
    messages,
    batches,
    logged,
    opened,
    /** Waits for the writes a workflow that persists its own state queued; throws while the last one failed. */
    saved: () => surface.running(definition.id).saved(),
    /** The state the persisted batches alone rebuild. */
    replay: () => batches.reduce((state, ops) => applyPatch(state, ops), definition.emptyState()),
    close: () => surface.close(),
  };
}

/** A session entry, as the fake session manager hands them back on resume. */
export interface FakeEntry {
  type: "custom";
  customType: string;
  data: OpsEntry;
}

type FakeBranchEntry = FakeEntry | { type: "message"; id: string; message: { role: "assistant"; content: { type: "text"; text: string }[] } };

interface FakeContext {
  mode: string;
  cwd: string;
  ui: { setStatus(key: string, text: string): void; setWidget(key: string, lines: string[] | undefined, options?: { placement?: string }): void; notify(text: string): void };
  sessionManager: { getBranch(): FakeBranchEntry[] };
  modelRegistry: { getAvailable(): { provider: string; id: string }[] };
}

type Handler = (event: { type: string }, ctx: FakeContext) => void | Promise<void>;

export interface Sent {
  message: { customType: string; content: string; details?: SurfaceMessageDetails };
  options?: { triggerTurn?: boolean; deliverAs?: string };
}

/** What the tests read from a tool result's details. */
interface ToolDetails {
  url: string;
  mode?: string;
  commentId?: string;
  itemId?: string;
  tbds?: number;
}

interface ToolResult {
  content: { type: string; text: string }[];
  details: ToolDetails;
  terminate?: boolean;
}

interface FakeCommand {
  getArgumentCompletions?(prefix: string): { value: string }[] | null;
  handler(args: string, ctx: FakeContext): Promise<void>;
}

interface FakeTool {
  name: string;
  defaultActive?: boolean;
  execute<P>(id: string, params: P): Promise<ToolResult>;
}

/** Just enough of ExtensionAPI to drive the real extension without a model. */
export function fakePi(settings: Json = {}, cwd = process.cwd()) {
  const handlers = new Map<string, Handler[]>();
  const tools = new Map<string, FakeTool>();
  const sent: Sent[] = [];
  const commands = new Map<string, FakeCommand>();
  const notices: string[] = [];
  const execs: { command: string; args: string[] }[] = [];
  const entries: FakeEntry[] = [];
  const statuses = new Map<string, string>();
  const widgets = new Map<string, { lines: string[]; placement?: string }>();
  let active: string[] = [];
  const setActiveCalls: string[][] = [];
  const pi = {
    on: (name: string, handler: Handler) => handlers.set(name, [...(handlers.get(name) ?? []), handler]),
    registerTool: (tool: FakeTool) => {
      tools.set(tool.name, tool);
      if (tool.defaultActive !== false) {
        active.push(tool.name);
      }
    },
    registerCommand: (name: string, command: FakeCommand) => commands.set(name, command),
    registerMessageRenderer: () => undefined,
    sendMessage: (message: Sent["message"], options: Sent["options"]) => sent.push({ message, options }),
    appendEntry: (customType: string, data: OpsEntry) => entries.push({ type: "custom", customType, data }),
    exec: async (command: string, args: string[]) => {
      execs.push({ command, args });
      return { stdout: "", stderr: "", code: 0 };
    },
    getSettings: () => structuredClone(settings),
    getActiveTools: () => [...active],
    setActiveTools: (names: string[]) => {
      setActiveCalls.push(names);
      active = [...names];
    },
  };
  const ctx = (branch: FakeBranchEntry[]): FakeContext => ({
    mode: "print",
    cwd,
    ui: {
      setStatus: (key: string, text: string) => statuses.set(key, text),
      setWidget: (key: string, lines: string[] | undefined, options?: { placement?: string }) => {
        if (lines) {
          widgets.set(key, { lines, placement: options?.placement });
        } else {
          widgets.delete(key);
        }
      },
      notify: (text: string) => notices.push(text),
    },
    sessionManager: { getBranch: () => branch },
    modelRegistry: { getAvailable: () => [{ provider: "openai-codex", id: "gpt-6-luna" }, { provider: "claude-bridge", id: "claude-sonnet-5-5" }] },
  });
  const emit = async (name: string, branch: FakeEntry[] = []) => {
    for (const handler of handlers.get(name) ?? []) {
      // oxlint-disable-next-line no-await-in-loop -- Pi runs an event's handlers one after another
      await handler({ type: name }, ctx(branch));
    }
  };
  // SAFETY: the fake implements every ExtensionAPI call the extension makes in these tests.
  const api: ExtensionAPI = pi as never;
  const command = (name: string, args = "", branch: FakeBranchEntry[] = []) => commands.get(name)!.handler(args, ctx(branch));
  return { pi: api, tools, commands, command, notices, execs, sent, entries, statuses, widgets, emit, active: () => active, setActiveCalls };
}
