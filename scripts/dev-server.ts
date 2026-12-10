// Serves one workflow's page with fixtures and no Pi session. A scripted agent
// answers page events; for review and feedback a fake gh answers GitHub calls
// (writes are logged, never sent), so every flow can be clicked through.
//   node scripts/dev-server.ts                                # review: local changes, no PR
//   DEV_WORKFLOW=review DEV_MODE=pr node scripts/dev-server.ts      # someone else's PR, pinned
//   DEV_WORKFLOW=review DEV_MODE=pr-live node scripts/dev-server.ts # your own PR, live working tree
//   DEV_WORKFLOW=stack node scripts/dev-server.ts             # three PRs with simulated owning agents
//   DEV_WORKFLOW=review-inbox node scripts/dev-server.ts      # requested reviews in two repos
//   DEV_WORKFLOW=feedback node scripts/dev-server.ts          # a PR with review feedback
//   DEV_WORKFLOW=feedback DEV_MODE=chat node scripts/dev-server.ts  # local work, feedback from chat
//   DEV_WORKFLOW=forge node scripts/dev-server.ts             # a design session with a draft
//   DEV_WORKFLOW=entropy node scripts/dev-server.ts           # simplifications to accept or decline
//   DEV_WORKFLOW=keybindings node scripts/dev-server.ts       # every keybinding; DEV_CATALOG=<file> loads another catalog
//   DEV_WORKFLOW=artifact node scripts/dev-server.ts          # a document with live blocks, comments and versions
/* oxlint-disable no-console -- a dev tool whose output is its console log */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Json } from "../src/host/decode.ts";
import { spawnRunner } from "../src/host/runner.ts";
import { Surface } from "../src/host/surface.ts";
import type { AnyWorkflow, SurfaceAction } from "../src/host/workflow.ts";
import type { ForgeAction } from "../skills/surface-forge-solution/surface/actions.ts";
import { cacheIsolation, SPEC_DIMENSIONS } from "../skills/surface-forge-solution/surface/test/fixtures.ts";
import forgeWorkflow from "../skills/surface-forge-solution/surface/workflow.ts";
import type { PageAction as ReviewAction } from "../src/kit/review/actions.ts";
import * as reviewFixtures from "../test/review/fixtures.ts";
import reviewWorkflow from "../skills/surface-code-review/surface/workflow.ts";
import type { InboxAction } from "../skills/surface-pr-review-inbox/surface/actions.ts";
import { InboxSession } from "../skills/surface-pr-review-inbox/surface/session.ts";
import { inboxFixture } from "../skills/surface-pr-review-inbox/surface/test/fixtures.ts";
import reviewInboxWorkflow from "../skills/surface-pr-review-inbox/surface/workflow.ts";
import type { PageAction as FeedbackAction } from "../skills/surface-pr-feedback/surface/actions.ts";
import type { AnalysisInput } from "../skills/surface-pr-feedback/surface/state.ts";
import * as feedbackFixtures from "../skills/surface-pr-feedback/surface/test/fixtures.ts";
import feedbackWorkflow from "../skills/surface-pr-feedback/surface/workflow.ts";
import type { PlanAction } from "../skills/surface-plan-large-change/surface/actions.ts";
import { choice } from "../skills/surface-plan-large-change/surface/test/fixtures.ts";
import planWorkflow from "../skills/surface-plan-large-change/surface/workflow.ts";
import type { EntropyAction } from "../skills/surface-reduce-entropy/surface/actions.ts";
import { inlineLoader, isoDatesOnly } from "../skills/surface-reduce-entropy/surface/test/fixtures.ts";
import entropyWorkflow from "../skills/surface-reduce-entropy/surface/workflow.ts";
import type { KeybindingsAction } from "../skills/surface-keybindings/surface/actions.ts";
import type { Catalog } from "../skills/surface-keybindings/surface/catalog.ts";
import { CATALOG_PATH, omarchyProposals } from "../skills/surface-keybindings/surface/test/fixtures.ts";
import keybindingsWorkflow from "../skills/surface-keybindings/surface/workflow.ts";
import type { ArtifactAction } from "../skills/surface-artifact/surface/actions.ts";
import { cacheArtifact } from "../skills/surface-artifact/surface/test/fixtures.ts";
import artifactWorkflow from "../skills/surface-artifact/surface/workflow.ts";

import stackWorkflow from "../skills/surface-stack-coordinator/surface/workflow.ts";
import { stackFixture } from "../skills/surface-stack-coordinator/surface/test/fixture.ts";

const workflowId = process.env.DEV_WORKFLOW ?? "review";
const mode = process.env.DEV_MODE ?? (workflowId === "feedback" ? "pr" : "local");
const stack = workflowId === "stack" ? stackFixture() : undefined;
const inbox = workflowId === "review-inbox" ? inboxFixture() : undefined;
if (inbox) {
  process.once("exit", inbox.cleanup);
  process.once("SIGINT", () => process.exit(0));
  process.once("SIGTERM", () => process.exit(0));
}
const WORKFLOWS = new Map<string, AnyWorkflow>([
  ["stack", stackWorkflow],
  ["forge", forgeWorkflow],
  ["review", reviewWorkflow],
  ["review-inbox", { ...reviewInboxWorkflow, create: (ctx) => new InboxSession(ctx, inbox?.cache) }],
  ["feedback", feedbackWorkflow],
  ["plan", planWorkflow],
  ["entropy", entropyWorkflow],
  ["keybindings", keybindingsWorkflow],
  ["artifact", artifactWorkflow],
]);
// Plans and artifacts are written under throwaway roots so the dev server never touches ~/Work.
const plansRoot = mkdtempSync(join(tmpdir(), "surface-dev-plans-"));
const artifactsRoot = mkdtempSync(join(tmpdir(), "surface-dev-artifacts-"));
const workflow = WORKFLOWS.get(workflowId);
if (!workflow) {
  throw new Error(`DEV_WORKFLOW must be one of ${[...WORKFLOWS.keys()].join(", ")}`);
}

const later = (fn: () => void, ms = 1200) =>
  setTimeout(() => {
    Promise.resolve()
      .then(fn)
      .catch((error) => console.error(error));
  }, ms);

let agent: (action: SurfaceAction) => void = () => undefined;
const surface = new Surface(
  {
    persist: () => undefined,
    notifyAgent: (id, content, action) => {
      console.log(`\n[agent would receive]\nSurface · ${id} · ${content}\n`);
      agent(action);
    },
    runner: stack?.runner ?? inbox?.runner ?? spawnRunner,
    settings: () => ({ surface: { plans: { root: plansRoot }, artifacts: { root: artifactsRoot } } }),
    models: () => ["openai-codex/gpt-6-luna", "openai-codex/gpt-5.5", "claude-bridge/claude-sonnet-5-5"],
  },
  [workflow],
  fileURLToPath(new URL("../web", import.meta.url)),
);

async function startReview(): Promise<string> {
  const { addLocalWork, fakeGh, findingsInput, makeRepo } = reviewFixtures;
  const repo = process.env.DEV_REPO ? { root: process.env.DEV_REPO, baseSha: process.env.DEV_BASE!, headSha: process.env.DEV_HEAD! } : makeRepo();
  if (!process.env.DEV_REPO && mode !== "pr") {
    addLocalWork(repo.root);
  }
  fakeGh(repo, [
    { id: 11, path: "src/auth.ts", line: 2, side: "RIGHT", body: "Should an empty token log too?", user: { login: "reviewer" }, html_url: "https://example.invalid/11", created_at: "2026-10-20T10:00:00Z" },
    { id: 12, in_reply_to_id: 11, path: "src/auth.ts", line: 2, side: "RIGHT", body: "No, that path is hot.", user: { login: "dev" }, html_url: "https://example.invalid/12", created_at: "2026-10-20T11:00:00Z" },
  ]);
  const review = surface.typed(reviewWorkflow).session;
  agent = (sent) => {
    // SAFETY: the dev server runs one workflow, so every action it hears is that workflow's.
    const action = sent as ReviewAction;
      if (action.type === "review.run") {
        later(() => review.setTaskStatus("review", "running", "6 lenses running"), 600);
        later(() => review.postFindings(process.env.DEV_REPO ? { ...findingsInput(), findings: [] } : findingsInput()), 2500);
      } else if (action.type === "walkthrough.run") {
        const rev = review.state.target?.mode === "live" ? "work" : "head";
        later(() =>
          review.postWalkthrough({
            title: "Loosening the token check",
            summary: [
              "`check` decides whether a caller's token matches the expected one. It used a strict compare, so a token of a different type never matched. This change makes the compare loose and logs every result, which lets more inputs through.",
              "",
              "- The compare in `check` switches from `===` to `==` and keeps the result in `ok`.",
              "- Each call logs its result.",
              "- A new test file exists, but its test asserts nothing yet.",
              "",
              "The tour starts at the compare, then shows what it replaced, then the test that should pin it down. The renamed doc is left out.",
            ].join("\n"),
            visual: { kind: "mermaid", label: "Where the check sits", source: "flowchart LR\n  C[caller] -->|token| K[check]\n  K -->|ok| L[log]\n  K -->|ok| C\n  T[auth.test.ts] -.->|should cover| K" },
            steps: [
              {
                title: "The compare now coerces types",
                body: "This is the behavior change. `==` converts both sides to a common type before comparing, so a number token can now match a string. Check whether any caller passes a token that is not a string.",
                refs: [
                  { path: "src/auth.ts", rev, startLine: 3, endLine: 5 },
                  { path: "src/auth.test.ts", rev, startLine: 1, endLine: 1, note: "The test that should cover it." },
                ],
                visual: { kind: "mermaid", label: "Before / after", source: "flowchart LR\n  T[token] -->|before: ===| S[strict]\n  T -->|after: ==| L[coerced]" },
              },
              { title: "What it replaced", body: "The old strict compare returned false whenever the types differed.", refs: [{ path: "src/auth.ts", rev: "base", startLine: 3, endLine: 3 }] },
              { title: "The new test", body: "It runs, but asserts nothing yet, so it would not catch a loose compare.", refs: [{ path: "src/auth.test.ts", rev, startLine: 1, endLine: 1 }] },
            ],
          }),
        );
      } else if (action.type === "requests.send") {
        const sent = review.state.requests.filter((r) => r.status === "sent");
        later(() => {
          const updates = sent.map((r) => {
            if (!r.anchor || r.anchor.side === "LEFT") {
              return r.messages.length > 1
                ? { requestId: r.id, status: "done" as const, reply: "Done across the change." }
                : { requestId: r.id, status: "needs-input" as const, reply: "Which files should this cover?" };
            }
            // Stand-in for a real edit: note the request above the anchored line.
            const file = join(repo.root, r.anchor.path);
            const lines = readFileSync(file, "utf8").split("\n");
            lines.splice(r.anchor.line - 1, 0, `// ${r.id}: ${r.messages.at(-1)!.text}`);
            writeFileSync(file, lines.join("\n"));
            return { requestId: r.id, status: "done" as const, reply: `Added a note above line ${r.anchor.line}.`, anchor: { path: r.anchor.path, side: "RIGHT" as const, line: r.anchor.line } };
          });
          void review.updateRequests(updates);
        }, 1500);
      } else if (action.type === "findings.autoComment") {
        for (const id of action.findingIds) {
          later(() => review.draftComment({ findingId: id, body: `Drafted for ${id}: this needs a look.`, note: "short and direct" }));
        }
      } else if (action.type === "comment.assist" || (action.type === "comment.create" && action.then !== undefined && action.then !== "post")) {
        const id = action.type === "comment.assist" ? action.commentId : review.state.comments.at(-1)!.id;
        later(() => review.draftComment({ commentId: id, body: "`==` coerces types here.\n\n```suggestion\n  const ok = token === expected;\n```", note: "added a suggestion" }));
      } else if (action.type === "question.ask" || action.type === "question.followUp") {
        const id = action.type === "question.followUp" ? action.questionId : review.state.questions.at(-1)!.id;
        later(() =>
          review.questionReply(id, "`log` records every result, including failures, so a bad token shows up in the logs.", [
            { kind: "mermaid", label: "Call flow", source: "sequenceDiagram\n  participant H as handler\n  participant C as check\n  participant L as log\n  H->>C: check(token, expected)\n  C->>L: log(ok)\n  C-->>H: ok", look: "log runs on every call, not only on failure." },
          ]),
        );
      } else if (action.type === "finding.ask") {
        later(() => review.findingReply(action.findingId, "Nothing upstream narrows the types.", [{ kind: "callTree", label: "Call path", text: "handler\n  parseHeader   -> string\n  check(token, expected)\n    token == expected   <- coerces" }]));
      }
    
  };
  const url = await review.open(mode.startsWith("pr") ? { worktree: repo.root, pr: "42", live: mode === "pr-live" } : { worktree: repo.root, base: mode === "uncommitted" ? "HEAD" : undefined });
  if (mode === "uncommitted") {
    review.postWalkthrough({
      title: "Review the token check",
      summary: "Read the token check and attach a question directly to a line.",
      steps: [{ title: "The token check", body: "This is where the comparison happens.", refs: [{ path: "src/auth.ts", rev: "work", startLine: 2, endLine: 5 }] }],
    });
  }
  return url;
}

async function startReviewInbox(): Promise<string> {
  const { session } = surface.typed(reviewInboxWorkflow);
  agent = (sent) => {
    // SAFETY: this server only listens to the inbox workflow's actions.
    const action = sent as InboxAction;
    if (action.type !== "scoped") {
      return;
    }
    const review = session.review(action.scope);
    if (action.action.type === "walkthrough.run") {
      later(() => review.postWalkthrough({
        title: `Walkthrough: ${review.state.pr?.title}`,
        summary: "Start at the implementation, then check its test.",
        steps: [{ title: "Token check", body: "Start with the first changed file.", refs: [{ path: "src/auth.ts", rev: "head", startLine: 1, endLine: 1 }] }],
      }));
    }
  };
  return session.open(undefined);
}

async function startFeedback(): Promise<string> {
  const { analysis, fakeGh, makeRepo } = feedbackFixtures;
  const repo = makeRepo();
  const gh = fakeGh(repo);
  process.on("SIGINT", () => {
    console.log("gh writes:", JSON.stringify(gh.writes(), null, 2));
    process.exit(0);
  });
  const TRIAGE = new Map<string, Partial<AnalysisInput>>(Object.entries({
  "PF-1": { promised: true, promisedFix: "Switch the compare back to ===." },
  "PF-2": {
    recommendation: "respond",
    meaning: "Bob can't find where `log` comes from. Nothing in this file imports it.",
    rationale: "A real bug: `log` is undefined at runtime, so `check` throws on every call.",
    risk: "Low",
    importance: "High",
    nextStep: "Import log from ./logger, then reply naming the import.",
    visuals: [{ kind: "callTree", label: "Call path", text: "handler\n  check(token, expected)\n    log(ok)   <- ReferenceError: log is not defined", look: "Every call reaches log, so this fails on the happy path too." }],
  },
  "PF-3": { meaning: "Bob wants a test proving an empty token is rejected.", rationale: "Cheap, and it pins the guard on line 2.", nextStep: "Add a test that check('', 'x') returns false.", refs: [{ path: "src/auth.ts", rev: "head", startLine: 2, endLine: 2, note: "The guard the test should cover." }] },
  "PF-4": { recommendation: "skip", meaning: "Carol wants the docs to mention the loose compare.", rationale: "PF-1 makes the compare strict again, so there is nothing to document.", importance: "Low", nextStep: "Reply that the compare is strict again after PF-1." },
}));
  const feedback = surface.typed(feedbackWorkflow).session;
  agent = (sent) => {
    // SAFETY: the dev server runs one workflow, so every action it hears is that workflow's.
    const action = sent as FeedbackAction;
      const state = () => feedback.state;
      if (action.type === "triage.run") {
        const ids = action.itemIds ?? state().items.filter((i) => !i.hidden && !i.analysis).map((i) => i.id);
        later(() => feedback.postAnalyses(ids.map((id) => analysis(id, TRIAGE.get(id) ?? { meaning: "A reviewer note.", recommendation: "respond" })), true));
      } else if (action.type === "item.ask") {
        later(() =>
          feedback.answer(action.itemId, "The reviewer is right: nothing narrows the types before the compare, so `'1' == 1` passes.", [
            { kind: "data", label: "Cases", tables: [{ headers: ["token", "expected", "== result"], rows: [["'1'", "1", "true"], ["''", "0", "true"]], highlight: { "0": "bad", "1": "bad" } }] },
          ]),
        );
      } else if (action.type === "fixes.send") {
        const sent = state().items.filter((i) => i.fix?.status === "sent");
        later(async () => {
          const file = join(repo.root, "src/auth.ts");
          writeFileSync(file, readFileSync(file, "utf8").replace("token == expected", "token === expected"));
          await feedback.updateFixes(
            sent.map((i) =>
              i.id === "PF-1"
                ? { itemId: i.id, status: "done" as const, reply: "Back to `===` on line 3.", files: ["src/auth.ts"] }
                : { itemId: i.id, status: "needs-input" as const, reply: "Should the test go in src/auth.test.ts or a new file?" },
            ),
          );
        }, 1500);
      } else if (action.type === "commits.propose") {
        const fixed = state().items.filter((i) => i.fix?.status === "done");
        later(() => feedback.proposeCommits([{ message: "Compare tokens strictly again", items: fixed.map((i) => i.id), paths: [...new Set(fixed.flatMap((i) => i.fix!.files))] }]));
      } else if (action.type === "reply.assist") {
        later(() => feedback.draftReply(action.itemId, "Switched back to `===` in 4f2a19c.", "named the commit"));
      } else if (action.type === "replies.autoDraft") {
        action.itemIds.forEach((id, n) => later(() => feedback.draftReply(id, `Drafted for ${id}: fixed, see the commit.`, "one line"), 800 + n * 400));
      }
    
  };
  const opened = mode === "chat" ? await feedback.open({ worktree: repo.root, base: "main" }) : await feedback.open({ worktree: repo.root, pr: "42" });
  if (mode === "chat") {
    feedback.addChatItemsForTriage([{ body: "Rename ok to matches; ok says nothing.", author: "Sam", ref: { path: "src/auth.ts", rev: "work", startLine: 3, endLine: 3 } }]);
  }
  const ids = feedback.state.items.filter((i) => !i.hidden && !i.analysis).map((i) => i.id);
  later(() => {
    feedback.postAnalyses(ids.map((id) => analysis(id, TRIAGE.get(id) ?? { meaning: "Sam finds the name ok vague.", recommendation: "fix" })), true);
    if (mode === "demo" && ids[0]) {
      feedback.draftReply(ids[0], "Thanks. The comparison is intentional; I can add a test to make it clear.");
    }
  }, 250);
  return opened.url;
}

async function startForge(): Promise<string> {
  const forge = surface.typed(forgeWorkflow).session;
  agent = (sent) => {
    // SAFETY: the dev server runs one workflow, so every action it hears is that workflow's.
    const action = sent as ForgeAction;
    if (action.type === "followUp") {
      later(() => forge.reply(action.questionId, "Good question; the cache holds remote values only.", action.optionId));
    }
    if (action.type === "draft.review" && action.verdict === "changes") {
      later(() => forge.postDraft(action.kind, `${forge.state.drafts[action.kind]!.markdown}\n\n## Revision\nAddressed: ${action.note}`, { final: true, path: ".scratch/specs/dev.md" }));
    }
  };
  if (mode === "existing") {
    return forge.openExisting("docs/cache-plan.md", "# Cache rollout\n\nStart with one tenant.\n\n## Checks\n\nCompare hit rates before and after rollout.");
  }
  const designQuestion = cacheIsolation();
  Object.assign(designQuestion, { id: "D3", header: "Design shape", title: "Where should named workflow selections act in the secret-loading flow?", prerequisites: ["D1", "D2"] });
  designQuestion.options[0].label = "Filter merged values";
  designQuestion.options[1].label = "Select within each provider";
  const url = await forge.askRound([designQuestion], SPEC_DIMENSIONS);
  await forge.handleAction({ type: "answer", questionId: "D3", optionId: "isolate" });
  await forge.askRound([cacheIsolation()]);
  forge.reply("D7", "No. 'Cache' is the storage backend for remote values; a .env file would be a source.", "isolate");
  forge.postDraft("spec", [
  "# Named workflow selections",
  "",
  "## Summary",
  "Profiles filter the merged values after every provider has loaded, so one selection works the same for every provider.",
  "",
  "## Domain types",
  "```ts",
  "interface Profile { name: string; keys: string[] }",
  "type CacheScope = string // TBD(D7): per config, or shared",
  "```",
  "",
  "## Cache",
  "TBD(D7): whether one config can read another config's cached values. This section waits on that decision.",
  "",
  "## Failure handling",
  "- A missing key fails the run with exit code 2.",
  "- TBD: what happens when a provider times out. No question covers this yet.",
  "",
  "## Test plan",
  "| Behavior | Test |",
  "|---|---|",
  "| Filtering keeps only selected keys | `profile_test.go` |",
  "| Cache isolation | TBD(D7) |",
].join("\n"));
  if (mode === "final" || mode === "stale") {
    forge.postDraft("spec", forge.state.drafts.spec!.markdown.replace("exit code 2", "exit code 3"), { final: true, path: ".scratch/specs/dev.md" });
    if (mode === "stale") {
      await forge.handleAction({ type: "answer", questionId: "D7", optionId: "isolate" });
    }
    return `${url}#view=o`;
  }
  return url;
}

async function startPlan(): Promise<string> {
  const worktree = mkdtempSync(join(tmpdir(), "surface-dev-repo-"));
  execFileSync("git", ["init", "-q", worktree]);
  const plan = surface.typed(planWorkflow).session;
  const { url } = await plan.open({ worktree, title: "Usage metering v2", slug: "metering-v2", destination: "Every API request is metered per tenant, billed from one source of truth, with a backfill of the last 90 days." });
  plan.map({
    outOfScope: ["Changing prices", "Invoices UI"],
    fog: { add: ["How invoices reconcile against old usage", "Who owns the billing export once it moves"] },
    nodes: [
      { type: "discuss", title: "Where does metering run?", summary: "Edge workers see every request; the API knows the tenant." },
      { type: "research", title: "What does the billing provider's usage API accept?" },
      { type: "spike", title: "Can the event pipeline take 4k events a second?", blockedBy: ["N1"] },
      { type: "discuss", title: "How is usage stored for the backfill?", blockedBy: ["N1", "N2"] },
      { type: "task", title: "Can we read 90 days of production usage?", checklist: ["Request read access to the usage replica", "Confirm retention covers 90 days"] },
    ],
  });
  plan.ask("N1", choice());
  plan.node("N2", { run: { status: "running", note: "reading the provider docs", runIds: ["run-12"] } });
  plan.node("N1", {
    visuals: [
      { kind: "stateMachine", label: "Request lifecycle", states: [{ id: "in", label: "received", initial: true }, { id: "auth", label: "authorized" }, { id: "metered", label: "metered", final: true }, { id: "lost", label: "unmetered", bad: true }], transitions: [{ from: "in", to: "auth", event: "auth ok" }, { from: "in", to: "lost", event: "auth fails", bad: true }, { from: "auth", to: "metered", event: "handled" }] },
      { kind: "wireframe", label: "Usage page", source: ['header flush', '  title "Usage"', '  button "Export" primary', "row", "  nav vertical active=1", "    - By tenant", "    - By endpoint", "  stack w=9", "    grid cols=3", "      card repeat=3", "        lines n=2", "    image ratio=wide"].join("\n") },
    ],
  });
  plan.architecture({
    summary: "Today the API writes request logs that a nightly job sums into invoices. The target meters in the API middleware and streams events to a usage store the billing export reads.",
    current: { nodes: [{ id: "edge", label: "Edge workers" }, { id: "api", label: "API" }, { id: "logs", label: "Request logs" }, { id: "nightly", label: "Nightly sum job" }, { id: "billing", label: "Billing export" }], edges: [{ from: "edge", to: "api" }, { from: "api", to: "logs" }, { from: "logs", to: "nightly" }, { from: "nightly", to: "billing" }] },
    target: { nodes: [{ id: "edge", label: "Edge workers" }, { id: "api", label: "API" }, { id: "meter", label: "Meter middleware" }, { id: "stream", label: "Usage stream" }, { id: "store", label: "Usage store" }, { id: "billing", label: "Billing export" }], edges: [{ from: "edge", to: "api" }, { from: "api", to: "meter" }, { from: "meter", to: "stream" }, { from: "stream", to: "store" }, { from: "store", to: "billing" }] },
    changed: ["billing"],
    changes: [
      { component: "Meter middleware", kind: "add", decisions: ["N1"], note: "counts each request with its tenant" },
      { component: "Nightly sum job", kind: "remove", decisions: ["N4"], note: "replaced by the usage store" },
      { component: "Billing export", kind: "change", decisions: ["N4"], note: "reads the usage store, not logs" },
    ],
  });
  plan.slices([
    { title: "Meter middleware behind a flag", deliverable: "The API counts requests per tenant into the stream, off by default.", acceptance: ["Counts match logs within 0.1% in staging", "Flag off changes nothing"], touches: ["api/middleware", "api/config"], dependsOn: [], size: "M", mode: "AFK", decisions: ["N1"], brief: "Add the middleware after auth so tenants are known." },
    { title: "Usage store and backfill", deliverable: "A usage table filled from the stream and 90 days of logs.", acceptance: ["Backfill is idempotent"], touches: ["db/migrations", "jobs/backfill"], dependsOn: ["S1"], size: "L", mode: "HIL", decisions: ["N4"], brief: "Partition by day." },
    { title: "Billing export reads the store", deliverable: "The export reads usage from the store.", acceptance: ["Invoices match the old path for a month"], touches: ["billing/export"], dependsOn: ["S2"], size: "S", mode: "AFK", decisions: ["N4"], brief: "Run both paths and diff before switching." },
  ]);
  await plan.artifact(
    "rfc",
    [
      "# Usage metering v2",
      "",
      "## Problem",
      "Usage is summed nightly from logs, so invoices lag a day and miss rejected requests.",
      "",
      "## Proposal",
      "Meter each request in the API middleware, after auth, and stream the events to a usage store the billing export reads.",
      "",
      "```mermaid",
      "sequenceDiagram",
      "  participant C as client",
      "  participant A as API",
      "  participant M as meter",
      "  C->>A: request",
      "  A->>M: count(tenant)",
      "  A-->>C: response",
      "```",
      "",
      "## Delivery",
      "",
      "```graph",
      JSON.stringify({ nodes: [{ id: "S1", label: "S1 Meter middleware", tone: "active" }, { id: "S2", label: "S2 Usage store" }, { id: "S3", label: "S3 Billing export" }], edges: [{ from: "S1", to: "S2" }, { from: "S2", to: "S3" }] }),
      "```",
      "",
      "## Open questions",
      "- TBD(N1): where metering runs.",
      "- TBD(N4): how usage is stored for the backfill.",
      "",
    ].join("\n"),
    mode === "demo",
  );
  if (mode === "demo") {
    await plan.report({ worktree, plan: "metering-v2", sliceId: "S1", status: "blocked", note: "Staging logs omit tenant IDs.", deviations: [{ text: "The edge does not know the tenant until auth.", nodes: ["N1"] }] });
  }
  await surface.running(planWorkflow.id).saved();
  const opinionTool = (name: string, params: Json) => void planWorkflow.tools.find((t) => t.name === name)!.run(plan, params);
  agent = (sent) => {
    // SAFETY: the dev server runs one workflow, so every action it hears is that workflow's.
    const action = sent as PlanAction;
    if (action.type === "opinion.request") {
      const id = plan.state.plan!.opinions.at(-1)!.id;
      later(() => opinionTool("surface_plan_opinion", { opinionId: id, summary: "The edge option is underspecified.", runId: "run-rev-1", findings: [{ severity: "High", claim: "Edge workers cannot see tenant ids, so per-tenant counts need a join later.", suggestion: "Score the edge option's correctness lower." }, { severity: "Low", claim: "The flow lens does not show retries." }] }), 1500);
    } else if (action.type === "opinion.send") {
      later(() => {
        const o = plan.state.plan!.opinions.find((x) => x.id === action.opinionId)!;
        const sent2 = o.findings.filter((f) => f.verdict === "accept" && (!f.outcome || f.ruling === "reviewer"));
        opinionTool("surface_plan_opinion_update", { opinionId: o.id, updates: sent2.map((f, i) => ({ findingId: f.id, status: i === 0 ? ("done" as const) : ("declined" as const), reply: i === 0 ? "Lowered the edge option's tenant score and said why." : "Retries are out of scope for this node." })), before: "Edge: latency 5, ops 2", after: "Edge: latency 5, ops 2\nEdge: tenants 1 (no tenant ids at the edge)" });
      }, 1500);
    } else if (action.type === "opinion.ask") {
      later(() => opinionTool("surface_plan_opinion_update", { opinionId: action.opinionId, replies: [{ findingId: action.findingId, text: "Tenant ids arrive only after auth, which runs in the API." }] }));
    } else if (action.type === "node.work" && (action.kind === "research" || action.kind === "spike")) {
      later(() => plan.node(action.nodeId, { run: { status: "running", note: "research subagent started", runIds: ["run-20"] } }), 400);
      later(() => plan.node(action.nodeId, { run: { status: "done", note: "3 sources" }, result: { markdown: "The provider accepts batches of up to 1,000 events, idempotent by event id [docs](https://example.invalid).", visuals: [{ kind: "matrix", label: "Limits", rows: ["Batch size", "Rate", "Idempotency"], columns: ["Provider", "Need"], cells: [[{ value: "1,000" }, { value: "500", tone: "good" }], [{ value: "100/s" }, { value: "4/s", tone: "good" }], [{ value: "event id" }, { value: "required", tone: "warn" }]] }] } }), 2500);
    } else if (action.type === "node.work" && action.kind === "propose") {
      later(() => plan.ask(action.nodeId, choice()), 1200);
    } else if (action.type === "artifact.request") {
      later(() => void plan.artifact(action.kind, `# ${action.kind}\n\nWritten from ${plan.state.plan!.decisions.length} decisions.`, true));
    } else if (action.type === "doc.comments.send") {
      later(() => {
        const comments = plan.state.plan!.artifacts.rfc?.comments ?? [];
        plan.answerDocComments(action.docKind, action.docId, comments.filter((c) => c.status === "sent").map((c) => ({ commentId: c.id, status: "done" as const, reply: "Reworded that passage." })));
      }, 1500);
    } else if (action.type === "node.ask") {
      later(() => plan.node(action.nodeId, { text: "The API runs auth, so it is the first place the tenant is known." }));
    }
  };
  return url;
}

async function startEntropy(): Promise<string> {
  const entropy = surface.typed(entropyWorkflow).session;
  agent = (sent) => {
    // SAFETY: the dev server runs one workflow, so every action it hears is that workflow's.
    const action = sent as EntropyAction;
    if (action.type === "followUp") {
      later(() => entropy.reply(action.findingId, "Only the 2019 import fixtures use them; nothing in production."));
    }
  };
  const url = await entropy.post("src/config/ at main", [isoDatesOnly(), inlineLoader()]);
  if (mode === "demo") {
    await entropy.handleAction({ type: "decide", findingId: "F1", verdict: "accept" });
    return `${url}#view=o`;
  }
  return url;
}

async function startKeybindings(): Promise<string> {
  // The scripted agent edits a copy, so a round shows up as changed keys.
  const file = join(mkdtempSync(join(tmpdir(), "surface-dev-keys-")), "catalog.json");
  writeFileSync(file, readFileSync(process.env.DEV_CATALOG ?? CATALOG_PATH, "utf8"));
  const keys = surface.typed(keybindingsWorkflow).session;
  agent = (sent) => {
    // SAFETY: the dev server runs one workflow, so every action it hears is that workflow's.
    const action = sent as KeybindingsAction;
    if (action.type === "requests.send") {
      later(() => {
        const sentNow = keys.state.requests.filter((r) => r.status === "sent");
        // SAFETY: the copy is the fixture catalog, rewritten only here.
        const catalog = JSON.parse(readFileSync(file, "utf8")) as Catalog;
        const updates = sentNow.map((r) => {
          const text = r.messages.at(-1)!.text;
          if (/\?$/.test(text)) {
            return { requestId: r.id, status: "needs-input" as const, reply: "On both platforms, or only this one?" };
          }
          const { context, key, mods, platform } = r.anchor;
          const existing = catalog.bindings.find((b) => b.context === context && b.key === key && b.mods.join("+") === mods.join("+") && b.platforms.includes(platform));
          if (existing) {
            existing.action = text;
            existing.actionId = r.id;
            existing.origin = { kind: "mine" };
            delete existing.emits;
            delete existing.inactive;
          } else {
            catalog.bindings.push({ id: `${context}|${platform}|${[...mods, key].join("+")}`, context, key, mods, action: text, platforms: [platform], origin: { kind: "mine" }, source: { path: "dotfiles/keys.kbd", line: 1 } });
          }
          return { requestId: r.id, status: "done" as const, reply: `Bound it to: ${text}` };
        });
        writeFileSync(file, JSON.stringify(catalog));
        return keys.updateRound(updates);
      }, 2000);
    } else if (action.type === "upstream.compare") {
      later(() => keys.proposals(action.upstream, omarchyProposals()), 1500);
    }
  };
  const example = fileURLToPath(new URL("../skills/surface-keybindings/references/example", import.meta.url));
  const { url } = mode === "example" ? await keys.open(example, ["node", "extract.mjs"]) : await keys.open(process.cwd(), ["cat", file]);
  return url;
}

async function startArtifact(): Promise<string> {
  const artifacts = surface.typed(artifactWorkflow).session;
  agent = (sent) => {
    // SAFETY: the dev server runs one workflow, so every action it hears is that workflow's.
    const action = sent as ArtifactAction;
    const slug = action.type === "ask" || action.type === "version.restore" ? action.slug : action.docId;
    if (action.type === "doc.comments.send") {
      later(() => {
        if (action.docKind === "annotation") {
          const comments = artifacts.state.annotations?.[slug]?.comments.filter((c) => c.status === "sent") ?? [];
          artifacts.answerDocComments("annotation", slug, comments.map((c) => ({ commentId: c.id, status: "done", reply: "Pi received the note. The source was not edited." })));
          return;
        }
        const sentNow = artifacts.state.artifacts[slug].comments.filter((c) => c.status === "sent");
        artifacts.answerDocComments("artifact", slug, sentNow.map((c, i) => (i === 0 && c.anchor.block ? { commentId: c.id, status: "needs-input" as const, reply: "Should the curve use a log scale?" } : { commentId: c.id, status: "done" as const, reply: "Reworded that passage." })));
      }, 1500);
    } else if (action.type === "ask" || action.type === "live.event") {
      later(async () => {
        const text = action.text;
        await artifacts.write(slug, { edits: [{ oldText: "## Open questions", newText: `## Notes\n\n- ${text}\n\n## Open questions` }], note: `Noted: ${text.slice(0, 60)}` });
      }, 1500);
    }
  };
  if (mode === "annotate-file" || mode === "annotate-last") {
    const source = mode === "annotate-last" ? "Pi reply (fixture)" : "docs/cache-plan.md";
    return artifacts.annotate(source, "# Cache notes\n\nRun the benchmark separately for cold and warm starts.\n\nRecord median latency and hit rate.");
  }
  const { url } = await artifacts.open({ title: "Cache sizing", markdown: cacheArtifact(), note: "First draft" });
  await artifacts.write("cache-sizing", { edits: [{ oldText: "misses too often under load", newText: "misses about a third of reads under load" }], note: "Quantified the miss rate" });
  return mode === "demo" ? `${url}&v=1&compare=1` : url;
}

const START = new Map([
  ["stack", async () => {
    const session = surface.typed(stackWorkflow).session;
    agent = () => {
      const step = session.state.cascade;
      if (step?.phase === "running") {
        later(() => session.report(step.id, step.send, true, "Fixture branch updated"));
      }
    };
    return session.open("/work/1", "example/dates", 2);
  }],
  ["artifact", startArtifact],
  ["keybindings", startKeybindings],
  ["plan", startPlan],
  ["entropy", startEntropy],
  ["forge", startForge],
  ["feedback", startFeedback],
  ["review", startReview],
  ["review-inbox", startReviewInbox],
]);
const url = await START.get(workflowId)!();
console.log(`surface dev server (${workflowId}, ${mode}): ${url}`);
