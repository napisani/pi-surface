import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runWorkflow } from "../../../../test/harness.ts";
import planWorkflow from "../workflow.ts";
import { choice } from "./fixtures.ts";

function repo(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "plan-repo-")));
  execFileSync("git", ["init", "-q", root]);
  return root;
}

function setup() {
  const worktree = repo();
  const root = mkdtempSync(join(tmpdir(), "plans-root-"));
  const settings = { surface: { plans: { root } } };
  const h = runWorkflow(planWorkflow, "/nonexistent", { settings });
  const repoName = worktree.split("/").pop()!;
  return { ...h, worktree, root, settings, dir: join(root, repoName, "metering-v2"), plan: h.session };
}

test("a new plan is written outside the checkout, with markdown views regenerated from state.json", async () => {
  const { plan, worktree, dir, saved, close } = setup();
  try {
    await assert.rejects(plan.open({ worktree }), /name a plan: pass slug to open one, or a title to start a new one/);
    const opened = await plan.open({ worktree, title: "Metering v2", slug: "metering-v2", destination: "Usage is metered per tenant" });
    assert.equal(opened.created, true);
    assert.equal(opened.ref.dir, dir);
    const created = plan.map({ fog: { add: ["How to backfill old usage"] }, nodes: [{ type: "discuss", title: "Where does metering run?" }, { type: "research", title: "What does the billing API accept?", blockedBy: [] }] });
    assert.deepEqual(created, ["N1", "N2"]);
    plan.map({ nodes: [{ type: "discuss", title: "How is usage stored?", blockedBy: ["N1"] }, { type: "task", title: "Can we read prod usage?", fromFog: "F1", checklist: ["Request read access"] }] });
    await saved();
    const state = JSON.parse(readFileSync(join(dir, "state.json"), "utf8"));
    assert.deepEqual(state.nodes.map((n: { id: string; mode: string }) => [n.id, n.mode]), [
      ["N1", "HIL"],
      ["N2", "AFK"],
      ["N3", "HIL"],
      ["N4", "HIL"],
    ]);
    assert.equal(state.fog[0].graduatedTo, "N4");
    const map = readFileSync(join(dir, "map.md"), "utf8");
    assert.match(map, /^<!-- Generated from state.json/);
    assert.match(map, /## Frontier\n- N1 · discuss · HIL: Where does metering run\?\n- N2 · research · AFK/);
    assert.match(map, /N3 · discuss · HIL · blocked by N1: How is usage stored\?/);
    assert.match(map, /## Not yet specified \(fog\)\n_no fog_/, "graduated fog leaves the fog section");
    assert.deepEqual(readdirSync(join(dir, "decisions")).sort(), ["N1.md", "N2.md", "N3.md", "N4.md"]);
    assert.throws(() => plan.map({ nodes: [{ id: "N1", type: "discuss", title: "Where does metering run?", blockedBy: ["N3"] }] }), /blocking cycle: N1 -> N3 -> N1/);
  } finally {
    await close();
  }
});

test("a decision unblocks its dependents and wakes the agent; reopening it names what is downstream", async () => {
  const { plan, worktree, messages, close } = setup();
  try {
    await plan.open({ worktree, title: "Metering v2", slug: "metering-v2" });
    plan.map({ nodes: [{ type: "discuss", title: "Where does metering run?" }, { type: "discuss", title: "How is usage stored?", blockedBy: ["N1"] }] });
    plan.ask("N1", choice());
    await assert.rejects(plan.handleAction({ type: "node.decide", nodeId: "N2", text: "Postgres" }), /N2 waits on N1/);
    await plan.handleAction({ type: "node.decide", nodeId: "N1", optionId: "edge", note: "latency matters most" });
    assert.match(messages.at(-1)!.content, /^decided N1: At the edge\nPlan: "Metering v2" \(metering-v2\)/);
    assert.match(messages.at(-1)!.content, /This unblocks N2\./);
    assert.equal(plan.state.plan!.decisions[0].overrodeRecommendation, true);

    plan.slices([{ title: "Edge meter", deliverable: "Meter at the edge", acceptance: ["counts match"], touches: ["edge/"], dependsOn: [], size: "M", mode: "AFK", decisions: ["N1"], brief: "Do it" }]);
    await plan.handleAction({ type: "node.reopen", nodeId: "N1" });
    assert.match(messages.at(-1)!.content, /Downstream: nodes N2; slices S1\./);
    assert.equal(plan.state.plan!.decisions[0].status, "reopened");
  } finally {
    await close();
  }
});

test("a second session reads a locked plan, reports a slice through the inbox, and the writer takes it in", async () => {
  const first = setup();
  const second = runWorkflow(planWorkflow, "/nonexistent", { settings: first.settings });
  try {
    await first.plan.open({ worktree: first.worktree, title: "Metering v2", slug: "metering-v2" });
    first.plan.map({ nodes: [{ type: "discuss", title: "Where does metering run?" }] });
    first.plan.slices([{ title: "Edge meter", deliverable: "Meter", acceptance: ["ok"], touches: [], dependsOn: [], size: "S", mode: "AFK", decisions: ["N1"], brief: "b" }]);
    await first.saved();

    const opened = await second.session.open({ worktree: first.worktree, slug: "metering-v2" });
    assert.equal(opened.readOnly, true);
    assert.throws(() => second.session.map({ nodes: [{ type: "task", title: "x?" }] }), /another session .* is editing this plan/);

    const { ingested } = await second.session.report({ worktree: first.worktree, plan: "metering-v2", sliceId: "S1", status: "done", note: "Shipped", deviations: [{ text: "Edge has no clock sync", nodes: ["N1"] }] });
    assert.equal(ingested, false);
    assert.equal(first.plan.state.plan!.reports.length, 0);
    await first.plan.handleAction({ type: "refresh" });
    const [report] = first.plan.state.plan!.reports;
    assert.deepEqual([report.id, report.sliceId, report.status, report.deviations[0].nodes], ["P1", "S1", "done", ["N1"]]);
    assert.equal(first.plan.state.plan!.slices[0].status, "done");
    assert.ok(existsSync(join(first.dir, "inbox", "ingested")), "taken-in reports are filed away");
    await assert.rejects(second.session.report({ worktree: first.worktree, plan: "nope", sliceId: "S1", status: "done", note: "x" }), /no plan "nope" .*; plans there: metering-v2/);
  } finally {
    await second.close();
    await first.close();
  }
});

test("resume reopens the plan from what the session log remembered, not from logged plan state", async () => {
  const { plan, worktree, logged, settings, close } = setup();
  await plan.open({ worktree, title: "Metering v2", slug: "metering-v2" });
  plan.map({ nodes: [{ type: "discuss", title: "Where does metering run?" }] });
  await close();
  assert.deepEqual(
    logged.map((e) => e.ops.map((o) => o.path)),
    [["/ref"]],
    "only the plan's location reaches the session log",
  );
  const resumed = runWorkflow(planWorkflow, "/nonexistent", { settings, entries: logged });
  try {
    assert.deepEqual(await resumed.surface.restore(), []);
    assert.equal(resumed.session.state.plan!.nodes[0].title, "Where does metering run?");
    assert.equal(resumed.session.state.readOnly, false, "the closed session released its lock");
  } finally {
    await resumed.close();
  }
});

test("a second opinion on a node tells the agent where the node lives and how to revise it", async () => {
  const { plan, worktree, messages, dir, close } = setup();
  try {
    await plan.open({ worktree, title: "Metering v2", slug: "metering-v2" });
    plan.map({ nodes: [{ type: "discuss", title: "Where does metering run?" }] });
    plan.ask("N1", choice());
    await plan.handleAction({ type: "opinion.request", targetKind: "node", targetId: "N1", model: "openai-codex/gpt-6-luna", prompt: "Challenge it", maxPasses: 2 });
    const message = messages.at(-1)!.content;
    assert.match(message, /^second opinion O1 on N1 Where does metering run\? · pass 1 of 2\nPlan: "Metering v2"/);
    assert.ok(message.includes(join(dir, "decisions", "N1.md")));
    assert.match(message, /Publish its findings unchanged with surface_plan_opinion/);
    await planWorkflow.tools.find((t) => t.name === "surface_plan_opinion")!.run(plan, { opinionId: "O1", findings: [{ severity: "High", claim: "Edge cannot see tenant ids" }] });
    assert.equal(plan.state.plan!.opinions[0].status, "triage");
    await assert.rejects(plan.handleAction({ type: "opinion.request", targetKind: "nope", targetId: "x", model: "m", prompt: "p" }), /cannot target "nope"/);
  } finally {
    await close();
  }
});

test("comments on an artifact survive the agent's revision, go out as one batch, and the user's edits rewrite its file", async () => {
  const { plan, worktree, messages, dir, saved, close } = setup();
  try {
    await plan.open({ worktree, title: "Metering v2", slug: "metering-v2" });
    await plan.artifact("rfc", "# RFC\n\nWe meter at the edge.\n", false);
    const doc = { docKind: "artifact", docId: "rfc" };
    await plan.handleAction({ type: "doc.comment", ...doc, anchor: { quote: "at the edge", prefix: "We meter ", suffix: "." }, text: "The API knows the tenant." });
    await plan.artifact("rfc", "# RFC\n\nWe meter at the edge, for now.\n", false);
    assert.equal(plan.state.plan!.artifacts.rfc!.comments![0].id, "K1", "a republished artifact keeps its comments");

    await plan.handleAction({ type: "doc.comments.send", ...doc });
    const message = messages.at(-1)!.content;
    assert.match(message, /^comments on the RFC\nPlan: "Metering v2"/);
    assert.ok(message.includes(join(dir, "artifacts", "rfc.md")));
    plan.answerDocComments("artifact", "rfc", [{ commentId: "K1", status: "done", reply: "Moved metering into the API." }]);
    assert.equal(plan.state.plan!.artifacts.rfc!.comments![0].status, "done");

    await plan.handleAction({ type: "doc.edit", ...doc, markdown: "# RFC\n\nWe meter in the API.\n" });
    await saved();
    assert.equal(readFileSync(join(dir, "artifacts", "rfc.md"), "utf8"), "# RFC\n\nWe meter in the API.\n");
    await assert.rejects(plan.handleAction({ type: "doc.edit", docKind: "finding", docId: "N1", markdown: "x" }), /unknown node "N1"/);
  } finally {
    await close();
  }
});

test("starting research records the request, and the agent's run, findings and proposal answer it in the thread", async () => {
  const { plan, worktree, messages, close } = setup();
  try {
    await plan.open({ worktree, title: "Metering v2", slug: "metering-v2" });
    plan.map({ nodes: [{ type: "research", title: "What does the billing API accept?" }] });
    await assert.rejects(plan.handleAction({ type: "node.work", nodeId: "N1", kind: "propose" }), /no findings to propose a decision from yet/);
    await plan.handleAction({ type: "node.work", nodeId: "N1", kind: "research", focus: "check batch limits" });
    assert.match(messages.at(-1)!.content, /^research N1\n.*\nFocus: check batch limits\nResearch N1 .*Then propose the decision right away/s);
    const thread = () => plan.state.plan!.nodes[0].thread.map((m) => `${m.role}: ${m.text}`);
    assert.deepEqual(thread(), ["user: Asked an agent to research this: check batch limits"]);
    plan.node("N1", { run: { status: "running", note: "reading the docs", runIds: ["r1"] } });
    plan.node("N1", { run: { status: "done" }, result: { markdown: "Batches of 1,000." } });
    plan.ask("N1", choice());
    assert.deepEqual(thread().slice(1), ["agent: Started: reading the docs", "agent: The findings are in.", "agent: Proposed 2 options; I recommend In the API. Pick one above."]);
  } finally {
    await close();
  }
});

test("approved slices export to a tracker; their tickets survive a revision and keep the approval", async () => {
  const { plan, worktree, dir, messages, saved, close } = setup();
  try {
    await plan.open({ worktree, title: "Metering v2", slug: "metering-v2" });
    plan.map({ nodes: [{ type: "discuss", title: "Where does metering run?" }] });
    const slice = { title: "Edge meter", deliverable: "Meter", acceptance: ["ok"], touches: [], dependsOn: [], size: "S" as const, mode: "AFK" as const, decisions: ["N1"], brief: "b" };
    plan.slices([slice, { ...slice, title: "Backfill", dependsOn: ["S1"] }]);
    await assert.rejects(plan.handleAction({ type: "slices.export", tracker: "beads" }), /approve the slices before exporting them/);
    await plan.handleAction({ type: "slices.approve" });
    await plan.handleAction({ type: "slices.export", tracker: "beads" });
    assert.match(messages.at(-1)!.content, /^export the slices to beads\n/);
    assert.match(messages.at(-1)!.content, /No epic in beads yet\.\nS1 Edge meter: no ticket\. Brief: .*slices\/S1\.md\./);

    plan.tickets({ tracker: "beads", epic: { id: "bd-a3f8" }, slices: [{ sliceId: "S1", id: "bd-a3f8.1" }, { sliceId: "S2", id: "bd-a3f8.2" }] });
    assert.ok(plan.state.plan!.slicesApprovedAt, "recording tickets keeps the approval");
    assert.throws(() => plan.tickets({ tracker: "beads", epic: { id: "bd-a3f8" }, slices: [{ sliceId: "S9", id: "bd-x" }] }), /unknown slice "S9"/);
    await plan.handleAction({ type: "slices.export", tracker: "beads" });
    assert.match(messages.at(-1)!.content, /Epic: bd-a3f8\.\nS1 Edge meter: bd-a3f8\.1\./);
    await saved();
    assert.match(readFileSync(join(dir, "slices", "S1.md"), "utf8"), /## Ticket\nbeads bd-a3f8\.1, under bd-a3f8/);
    assert.match(readFileSync(join(dir, "map.md"), "utf8"), /Tracked in beads under bd-a3f8\./);

    plan.slices([{ ...slice, id: "S1", brief: "revised" }]);
    assert.equal(plan.state.plan!.slices[0].ticket?.id, "bd-a3f8.1");

    plan.tickets({ tracker: "linear", epic: { id: "metering-v2", url: "https://linear.app/p/metering-v2" }, slices: [] });
    assert.equal(plan.state.plan!.slices[0].ticket, undefined, "a beads ticket does not carry over to Linear");
  } finally {
    await close();
  }
});
