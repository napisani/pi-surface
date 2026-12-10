import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { runWorkflow } from "../../../../test/harness.ts";
import { decode } from "../../../../src/host/decode.ts";
import { PageReceipt, reportOpenedPage } from "../../../../src/kit/stackPageReply.ts";
import { parseAction } from "../actions.ts";
import workflow from "../workflow.ts";
import { stackFixture } from "./fixture.ts";

const repo = "example/dates";
function harness(t: TestContext) {
  const h = runWorkflow(workflow);
  const f = stackFixture();
  h.session.ctx.runner = f.runner;
  t.after(h.close);
  return { ...h, ...f, open: () => h.session.open("/work/1", repo, 2) };
}
const cascade = {
  type: "cascade",
  repo,
  number: 2,
  method: "merge",
  text: "Use the new date helpers.",
} as const;

test("middle seed discovers both ends; a cascade sends only its suffix and advances on a verified report", async (t) => {
  const h = harness(t);
  await h.open();
  assert.deepEqual(
    h.store.state.rows.map((pr) => pr.number),
    [1, 2, 3],
  );
  assert.equal(h.store.state.rows[1].threads, 1);
  await h.session.handleAction(cascade);
  const id = h.store.state.cascade!.id;
  assert.deepEqual(
    h.sent.map((s) => s.agent),
    ["a2"],
  );
  assert.match(h.sent[0].prompt, /skill:merge-parent-into-branch/);
  await assert.rejects(h.session.report(id, "m9", true, "done"), /Stale/);
  await h.session.report(id, "m1", true, "pushed");
  assert.deepEqual(
    h.sent.map((s) => s.agent),
    ["a2", "a3"],
  );
  assert.ok(h.sent.every((s) => s.prompt.includes(cascade.text)));
  await h.session.report(id, "m2", true, "pushed");
  assert.equal(h.store.state.cascade!.phase, "complete");
  assert.deepEqual(h.replay(), h.store.state);
});

for (const failure of ["diverged", "blocked", "stop"]) {
  test(failure + " never dispatches a descendant", async (t) => {
    const h = harness(t);
    await h.open();
    await h.session.handleAction({ ...cascade, method: "rebase" });
    assert.match(h.sent[0].prompt, /skill:rebase-from-parent/);
    const id = h.store.state.cascade!.id;
    if (failure === "stop") {
      await h.session.handleAction({ type: "stop", id });
      await assert.rejects(h.session.report(id, "m1", true, "done"), /Stale/);
    } else if (failure === "blocked") {
      await h.session.report(id, "m1", false, "Conflict needs input");
    } else {
      h.remote.ancestry = "diverged";
      await assert.rejects(h.session.report(id, "m1", true, "done"), /does not contain/);
    }
    assert.equal(h.sent.length, 1);
    assert.notEqual(h.store.state.cascade!.phase, "running");
  });
}

test("a new descendant after opening is not silently omitted or dispatched", async (t) => {
  const h = harness(t);
  await h.open();
  h.prs.push({ ...h.prs[2], number: 4, baseRefName: "change-3", headRefName: "change-4" });
  await assert.rejects(h.session.handleAction(cascade), /remaining stack changed/);
  assert.equal(h.sent.length, 0);
});

test("a renamed owner or second agent prevents dispatch; refresh keeps landed rows", async (t) => {
  const h = harness(t);
  await h.open();
  h.agents[1].id = "replacement";
  await assert.rejects(h.session.handleAction(cascade), /owner changed/);
  h.agents.push({ ...h.agents[1], id: "extra" });
  await assert.rejects(h.session.handleAction(cascade), /dedicated session/);
  assert.equal(h.sent.length, 0);
  h.prs[0].state = "MERGED";
  h.prs[1].baseRefName = "main";
  await h.session.handleAction({ type: "refresh" });
  assert.deepEqual(
    h.store.state.rows.map((pr) => pr.state),
    ["MERGED", "OPEN", "OPEN"],
  );
});

test("forks, branching paths, cycles and mismatched origins are not eligible stacks", async (t) => {
  const h = harness(t);
  h.prs[1].isCrossRepository = true;
  await assert.rejects(h.open(), /not a fork/);
  h.prs[1].isCrossRepository = false;
  h.prs[2].baseRefName = "change-1";
  await assert.rejects(h.open(), /Ambiguous stack/);
  h.prs[0].baseRefName = "change-2";
  await assert.rejects(h.open(), /Cycle/);
  h.remote.origin = "git@github.com:other/dates.git";
  await assert.rejects(h.open(), /origin/);
  assert.equal(h.sent.length, 0);
});

test("worker receipts fill separate per-PR links and survive refresh, rediscovery and replay", async (t) => {
  const h = harness(t);
  await h.open();
  const workerPr = { owner: "example", repo: "dates", number: 2 };
  const dispatch = (task: "review" | "feedback") =>
    h.session.handleAction({ type: "dispatch", repo, number: 2, task, text: "" });
  const url = (kind: string) => "http://127.0.0.1:43177/" + "a".repeat(24) + "/" + kind + "/";
  const reply = async (kind: "review" | "feedback") => {
    const request = h.store.state.rows[1].pages?.[kind]?.request;
    assert.ok(request);
    assert.ok(h.sent.some((send) => send.agent === "a2" && send.prompt.includes(request)));
    const warning = await reportOpenedPage(
      { agent: "a4", request },
      workerPr,
      kind,
      url(kind),
      "/work/2",
      h.runner,
    );
    assert.equal(warning, "");
    const send = h.sent.at(-1)!;
    assert.equal(send.agent, "a4");
    return decode(PageReceipt, JSON.parse(send.prompt.split("\n").at(-1)!), "receipt");
  };
  await dispatch("review");
  await dispatch("feedback");
  const feedback = await reply("feedback");
  const review = await reply("review");
  assert.throws(() => h.session.recordPage({ ...review, number: 1 }), /mismatched/);
  assert.throws(() => h.session.recordPage({ ...review, repo: "other/dates" }), /mismatched/);
  assert.throws(() => h.session.recordPage({ ...review, url: feedback.url }), /local Surface URL/);
  assert.throws(
    () => h.session.recordPage({ ...review, url: "https://example.com/review/" }),
    /local Surface URL/,
  );
  h.session.recordPage(feedback);
  h.session.recordPage(review);
  await h.session.handleAction({ type: "refresh" });
  await h.open();
  assert.deepEqual(h.store.state.rows[1].pages, {
    review: { url: review.url },
    feedback: { url: feedback.url },
  });
  assert.equal(h.store.state.rows[0].pages, undefined);
  assert.deepEqual(h.replay(), h.store.state);
  await dispatch("review");
  assert.throws(() => h.session.recordPage(review), /Stale/);
  assert.equal(h.store.state.rows[1].pages?.review?.url, review.url);
  const newer = await reply("review");
  h.agents[1].id = "different";
  await h.session.handleAction({ type: "refresh" });
  assert.equal(h.store.state.rows[1].pages, undefined);
  assert.throws(() => h.session.recordPage(newer), /Stale/);
});

test("review, feedback and raw prompts go only to the selected PR", async (t) => {
  const h = harness(t);
  await h.open();
  const dispatch = (task: "review" | "feedback" | "prompt") =>
    h.session.handleAction({
      type: "dispatch",
      repo,
      number: 3,
      task,
      text: "Are imports compatible?",
    });
  await dispatch("review");
  await dispatch("feedback");
  await dispatch("prompt");
  assert.match(h.sent[0].prompt, /surface-code-review/);
  assert.match(h.sent[1].prompt, /surface-pr-feedback/);
  assert.match(h.sent[2].prompt, /Are imports compatible/);
  assert.deepEqual(
    h.sent.map((s) => s.agent),
    ["a3", "a3", "a3"],
  );
  assert.throws(() => parseAction({ type: "enqueue", number: 1 }), /unknown action/);
});
