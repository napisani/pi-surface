import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Box, Text } from "@earendil-works/pi-tui";
import type { Json } from "../src/host/decode.ts";
import { CommandError, spawnRunner } from "../src/host/runner.ts";
import { Surface } from "../src/host/surface.ts";
import { MESSAGE_TYPE, messageOf, OPS_ENTRY, SurfaceError, type AnyWorkflow, type OpsEntry, type SurfaceMessageDetails, type WorkflowId } from "../src/host/workflow.ts";
import forge from "../skills/surface-forge-solution/surface/workflow.ts";
import review from "../skills/surface-code-review/surface/workflow.ts";
import reviewInbox from "../skills/surface-pr-review-inbox/surface/workflow.ts";
import feedback from "../skills/surface-pr-feedback/surface/workflow.ts";
import plan from "../skills/surface-plan-large-change/surface/workflow.ts";
import entropy from "../skills/surface-reduce-entropy/surface/workflow.ts";
import keybindings from "../skills/surface-keybindings/surface/workflow.ts";
import stack from "../skills/surface-stack-coordinator/surface/workflow.ts";
import artifact from "../skills/surface-artifact/surface/workflow.ts";
import { git } from "../src/kit/git.ts";
import { mermaidErrors } from "../src/kit/mermaid.ts";
import { readMarkdown } from "./readMarkdown.ts";
import { browserArgv, configuredBrowser, defaultBrowser, type BrowserCommand } from "./browser.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WEB_ROOT = join(ROOT, "web");

export const WORKFLOWS: AnyWorkflow[] = [forge, review, reviewInbox, feedback, plan, entropy, keybindings, artifact, stack];
const SKILLS = new Map([
  ["stack", "surface-stack-coordinator"],
  ["review", "surface-code-review"],
  ["review-inbox", "surface-pr-review-inbox"],
  ["forge", "surface-forge-solution"],
  ["artifact", "surface-artifact"],
]);
const URL_WIDGET = "surface:url";

/** Registers pi-surface with the given workflows; tests pass their own. */
export function registerSurface(pi: ExtensionAPI, workflows: AnyWorkflow[] = WORKFLOWS) {
  let surface: Surface | undefined;
  let ui: ExtensionContext["ui"] | undefined;
  let hasUI = false;
  // Set by /surface stop so page changes stop restarting the server; /surface or an opening tool clears it.
  let stopped = false;
  // The workflow last opened or changed, which /surface open shows.
  let current: WorkflowId | undefined;
  const activated = new Set<WorkflowId>();
  // A JSON round trip turns Pi's typed settings into plain JSON for decoding, keeping keys Pi does not know.
  const settings = (): Json => JSON.parse(JSON.stringify(pi.getSettings()));
  let models = (): string[] => [];

  /** Opens url with the surface.browser setting, read on each open so /reload applies it. */
  const openBrowser = async (url: string) => {
    let browser: BrowserCommand | undefined;
    try {
      browser = configuredBrowser(settings());
    } catch (error) {
      ui?.notify(`surface: the surface.browser setting is invalid (${messageOf(error)}); using the default browser`, "warning");
    }
    const { command, args } = browserArgv(browser ?? defaultBrowser(process.platform), url);
    try {
      const result = await pi.exec(command, args);
      if (result.code !== 0) {
        ui?.notify(`surface: ${command} exited with ${result.code}${result.stderr.trim() ? `: ${result.stderr.trim()}` : ""}`, "error");
      }
    } catch (error) {
      ui?.notify(`surface: could not run ${command}: ${messageOf(error)}`, "error");
    }
  };

  const refreshStatus = (id: WorkflowId) => {
    const running = surface?.workflows.get(id);
    if (!ui || !running?.hasState()) {
      return;
    }
    const status = running.session.status?.();
    if (status === undefined) {
      return;
    }
    ui.setStatus(`surface:${id}`, `surface · ${running.definition.title} · ${status} · /surface ${id}`);
  };

  // Each active workflow's page URL, shown raw under the editor so it can be copied or clicked.
  const pageUrls = new Map<WorkflowId, string>();
  const showUrls = () => ui?.setWidget(URL_WIDGET, pageUrls.size ? [...pageUrls.values()] : undefined, { placement: "belowEditor" });
  const trackUrl = (id: WorkflowId) => {
    const current = surface;
    if (stopped || !current?.hasState(id) || pageUrls.has(id)) {
      return;
    }
    void current
      .url(id)
      .then((url) => {
        // A session switch while the server started makes this URL stale.
        if (surface === current) {
          pageUrls.set(id, url);
          showUrls();
        }
      })
      .catch(() => undefined);
  };

  /** Declares a workflow's other tools to the model; never undone, so at most one cache miss per workflow. */
  const activate = (workflow: AnyWorkflow) => {
    if (activated.has(workflow.id)) {
      return;
    }
    activated.add(workflow.id);
    const names = workflow.tools.map((t) => t.name);
    pi.setActiveTools([...new Set([...pi.getActiveTools(), ...names])]);
  };

  pi.on("session_start", async (_event, ctx) => {
    await surface?.close();
    ui = ctx.ui;
    hasUI = ctx.mode === "tui";
    models = () => ctx.modelRegistry.getAvailable().map((m) => `${m.provider}/${m.id}`);
    stopped = false;
    current = undefined;
    activated.clear();
    pageUrls.clear();
    showUrls();
    // Only the active branch, so abandoned branches' state stays out.
    // SAFETY: only this extension appends OPS_ENTRY entries, and it always appends an OpsEntry.
    const entries = ctx.sessionManager
      .getBranch()
      .flatMap((entry) => (entry.type === "custom" && entry.customType === OPS_ENTRY ? [entry.data as OpsEntry] : []));
    surface = new Surface(
      {
        persist: (entry) => pi.appendEntry(OPS_ENTRY, entry),
        notifyAgent: (workflow, content, action) => {
          const skill = SKILLS.get(workflow);
          const instructions = skill ? `\nWorkflow instructions: ${join(ROOT, "skills", skill, "SKILL.md")}` : "";
          pi.sendMessage<SurfaceMessageDetails>(
            { customType: MESSAGE_TYPE, content: `Surface · ${workflow} · ${content}${instructions}`, display: true, details: { workflow, action } },
            { triggerTurn: true, deliverAs: "followUp" },
          );
        },
        inform: (workflow, content, action) =>
          pi.sendMessage<SurfaceMessageDetails>(
            { customType: MESSAGE_TYPE, content: `Surface · ${workflow} · ${content}`, display: true, details: { workflow, action } },
            { triggerTurn: false, deliverAs: "nextTurn" },
          ),
        changed: (id) => {
          current = id;
          refreshStatus(id);
          trackUrl(id);
        },
        opened: (url) => {
          if (hasUI && !process.env.SURFACE_NO_OPEN) {
            void openBrowser(url);
          }
        },
        runner: spawnRunner,
        settings,
        models: () => models(),
      },
      workflows,
      WEB_ROOT,
      entries,
    );
    for (const failure of await surface.restore()) {
      ui.notify(`surface: could not reload ${failure.workflow}: ${failure.error}`, "warning");
    }
    // Entries are in session order, so the last one names the workflow used last.
    current = entries.findLast((entry) => surface!.hasState(entry.workflow))?.workflow;
    for (const workflow of workflows) {
      if (!surface.hasState(workflow.id)) {
        continue;
      }
      activate(workflow);
      refreshStatus(workflow.id);
      trackUrl(workflow.id);
    }
  });

  pi.on("session_shutdown", async () => {
    await surface?.close();
    surface = undefined;
    pageUrls.clear();
    showUrls();
  });

  const active = () => {
    if (!surface) {
      throw new Error("pi-surface is not running in this session");
    }
    return surface;
  };

  for (const workflow of workflows) {
    for (const tool of workflow.tools) {
      pi.registerTool({
        name: tool.name,
        label: tool.label,
        description: tool.description,
        promptSnippet: tool.promptSnippet,
        parameters: tool.parameters,
        executionMode: "sequential",
        defaultActive: tool.opens === true || tool.always === true,
        async execute(_id, params) {
          if (tool.opens) {
            activate(workflow);
            stopped = false;
            current = workflow.id;
          }
          try {
            // SAFETY: Pi parses tool-call arguments from JSON and checks them against the tool's schema.
            const input = params as Json;
            const diagrams = await mermaidErrors(input);
            if (diagrams.length) {
              throw new SurfaceError(`mermaid cannot parse these diagrams; fix them and call ${tool.name} again. Nothing was published.\n- ${diagrams.join("\n- ")}\nIn sequence diagrams a ";" ends a statement, so write #59; for a semicolon in message text.`);
            }
            const running = active().running(workflow.id);
            const outcome = await tool.run(running.session, input);
            await running.saved();
            const bundle = join(WEB_ROOT, "dist", `${workflow.id}.js`);
            const unbuilt = tool.opens && !existsSync(bundle) ? `\nWarning: the page bundle is missing; tell the user to run \`npm ci && npm run build\` in ${ROOT}.` : "";
            return {
              content: [{ type: "text" as const, text: outcome.text + unbuilt }],
              details: outcome.details,
              terminate: outcome.terminate,
            };
          } catch (error) {
            // Expected failures become tool errors the model can read and fix.
            if (error instanceof SurfaceError || error instanceof CommandError) {
              throw new Error(error.message);
            }
            throw error;
          }
        },
      });
    }
  }

  const launchDirect = async (arg: string, ctx: ExtensionContext): Promise<string | undefined> => {
    const command = arg.split(/\s+/, 1)[0];
    const args = arg.slice(command.length).trim();
    const options = { open: false };
    if (command === "review" && args) {
      const [mode, base, extra] = args.split(/\s+/);
      if (extra || (mode === "--uncommitted" ? base !== undefined : mode !== "--branch" || base?.startsWith("-"))) {
        throw new SurfaceError("use /surface review --uncommitted or /surface review --branch [base]");
      }
      const worktree = (await git(spawnRunner, ctx.cwd, "rev-parse", "--show-toplevel")).trim();
      const url = await active().typed(review).session.open({ worktree, base: mode === "--uncommitted" ? "HEAD" : base }, options);
      activate(review);
      return url;
    }
    if (command === "annotate") {
      const session = active().typed(artifact).session;
      if (args === "--last") {
        const entry = ctx.sessionManager.getBranch().findLast((item) => item.type === "message" && item.message.role === "assistant" && item.message.content.some((part) => part.type === "text" && part.text.trim()));
        if (entry?.type !== "message" || entry.message.role !== "assistant") {
          throw new SurfaceError("there is no assistant reply with text in this Pi session");
        }
        const markdown = entry.message.content.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n\n");
        const url = await session.annotate("Pi reply " + entry.id, markdown, options);
        activate(artifact);
        return url;
      }
      const { path, markdown } = await readMarkdown(ctx.cwd, args.replace(/^"(.+)"$|^'(.+)'$/, "$1$2"));
      const url = await session.annotate(path, markdown, options);
      activate(artifact);
      return url;
    }
    if (command === "forge" && args) {
      const pathArg = args.match(/^--draft\s+(.+)$/)?.[1]?.replace(/^"(.+)"$|^'(.+)'$/, "$1$2");
      if (!pathArg) {
        throw new SurfaceError("use /surface forge --draft <file.md>");
      }
      const { path, markdown } = await readMarkdown(ctx.cwd, pathArg);
      const url = await active().typed(forge).session.openExisting(path, markdown, options);
      activate(forge);
      return url;
    }
    return undefined;
  };

  const completions = [
    { value: "open", label: "open", description: "Open the current workflow's page in the surface.browser setting's browser" },
    { value: "stop", label: "stop", description: "Stop the page server; state is kept and /surface starts it again" },
    ...workflows.map((w) => ({ value: w.id, label: w.id, description: `Open the ${w.title} page` })),
    { value: "review --uncommitted", label: "review --uncommitted", description: "Review staged, unstaged, and untracked work against HEAD" },
    { value: "review --branch", label: "review --branch", description: "Review the working tree against the base branch's merge base" },
    { value: "forge --draft", label: "forge --draft", description: "Review a Markdown draft without a design interview" },
    { value: "annotate", label: "annotate", description: "Annotate a Markdown file without editing it" },
    { value: "annotate --last", label: "annotate --last", description: "Annotate the last Pi reply" },
  ];

  pi.registerCommand("surface", {
    description: `Open the pi-surface page for this session or one workflow's page, reopen the current workflow, or stop the server: /surface [${workflows.map((w) => w.id).join("|")}|open [workflow]|stop]`,
    getArgumentCompletions: (prefix) => completions.filter((c) => c.value.startsWith(prefix.trim())),
    handler: async (args, ctx) => {
      const arg = args.trim();
      if (arg === "stop") {
        const current = active();
        if (!current.serving) {
          ctx.ui.notify("surface: no server is running", "info");
          return;
        }
        stopped = true;
        await current.close();
        // The next server gets a new port and token, so these links are dead.
        pageUrls.clear();
        showUrls();
        ctx.ui.notify("surface: server stopped; /surface starts it again", "info");
        return;
      }
      const [verb, target] = arg.split(/\s+/, 2);
      // `open` with no workflow means the current one; the bare command and `/surface <id>` keep their own target.
      const id = verb === "open" ? target || current : arg || undefined;
      stopped = false;
      let url: string;
      try {
        url = await launchDirect(arg, ctx) ?? await active().url(id);
      } catch (error) {
        ctx.ui.notify(`surface: ${messageOf(error)}`, "error");
        return;
      }
      ctx.ui.notify(`surface: ${url}`, "info");
      await openBrowser(url);
      for (const workflow of workflows) {
        trackUrl(workflow.id);
      }
    },
  });

  pi.registerMessageRenderer<SurfaceMessageDetails>(MESSAGE_TYPE, (message, { outputPad }, theme) => {
    const content = Array.isArray(message.content) ? "" : message.content;
    const workflow = message.details?.workflow ?? "";
    const box = new Box(outputPad, 1, (t) => theme.bg("customMessageBg", t));
    box.addChild(new Text(`${theme.fg("accent", `◆ surface · ${workflow}`)} ${content.split("\n")[0].replace(/^Surface · [^·]+ · /, "")}`, 0, 0));
    return box;
  });
}

export default function surfaceExtension(pi: ExtensionAPI) {
  registerSurface(pi);
}
