import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { type SurfaceHost, Surface } from "../../../../src/host/surface.ts";
import type { OpsEntry } from "../../../../src/host/workflow.ts";
import { postAction } from "../../../../test/sse.ts";
import { findingsInput, gitIn } from "../../../../test/review/fixtures.ts";
import type { PageAction } from "../../../../src/kit/review/actions.ts";
import { emptyState, type ReviewState } from "../../../../src/kit/review/state.ts";
import { pointer } from "../../../../src/host/patch.ts";
import { InboxSession } from "../session.ts";
import { scopeOf } from "../state.ts";
import workflow from "../workflow.ts";
import { inboxFixture } from "./fixtures.ts";

test("an inbox routes two PRs with the same number to separate code, tasks and drafts", async (t) => {
  const fixture = inboxFixture();
  const entries: OpsEntry[] = [];
  const messages: string[] = [];
  const host: SurfaceHost = {
    runner: fixture.runner,
    persist: (entry) => entries.push(entry),
    notifyAgent: (id, content) => messages.push(`${id}: ${content}`),
  };
  const definition = { ...workflow, create: (ctx: Parameters<typeof workflow.create>[0]) => new InboxSession(ctx, fixture.cache) };
  const web = fileURLToPath(new URL("../../../../web", import.meta.url));
  const surface = new Surface(host, [definition], web);
  t.after(async () => { await surface.close(); fixture.cleanup(); });
  const { session } = surface.typed(definition);
  const open = workflow.tools.find((tool) => tool.opens)!;
  const opened = await open.run(session, {});
  assert.equal(opened.terminate, true);
  assert.deepEqual(session.state.prs.map((pr) => [pr.role, pr.decision]), [["requested", "APPROVED"], ["requested", "CHANGES_REQUESTED"], ["authored", null]]);
  assert.deepEqual(fixture.searches.toSorted(), [
    "search=is:pr is:open sort:updated-desc author:@me",
    "search=is:pr is:open sort:updated-desc user-review-requested:@me",
  ]);
  const a = scopeOf(fixture.one);
  const b = scopeOf(fixture.two);
  const url = await surface.url(workflow.id);
  const load = (scope: string) => postAction(url, { type: "inbox.load", scope });
  const act = (scope: string, action: PageAction) => postAction(url, { type: "scoped", scope, action });
  const read = (name: string, params: Record<string, string>) => fetch(new URL(`r/${name}?${new URLSearchParams(params)}`, url));

  assert.equal((await read("diff", {})).status, 400);
  assert.equal((await load(a)).status, 202);
  assert.equal((await act(a, { type: "walkthrough.run" })).status, 202);
  assert.equal((await act(a, { type: "review.run" })).status, 202);
  assert.match(messages[0], /Snapshot scope: acme\/widgets#42@/);
  assert.match(messages[0], /surface_review_inbox_walkthrough/);
  assert.match(messages[1], /surface_review_inbox_findings/);
  assert.equal((await load(b)).status, 202);

  const ref = { path: "src/auth.ts", rev: "head", startLine: 3, endLine: 3 };
  const publish = workflow.tools.find((tool) => tool.name === "surface_review_inbox_walkthrough")!;
  await publish.run(session, { scope: a, title: "First PR", summary: "Auth changes", steps: [{ title: "Comparison", body: "Read this comparison.", refs: [ref] }] });
  await workflow.tools.find((tool) => tool.name === "surface_review_inbox_findings")!.run(session, JSON.parse(JSON.stringify({ scope: a, ...findingsInput() })));
  const draft = workflow.tools.find((tool) => tool.name === "surface_review_inbox_comment_draft")!;
  const anchor = { path: "src/auth.ts", side: "RIGHT", line: 3 };
  await draft.run(session, { scope: a, anchor, body: "This remains on widgets." });
  assert.equal((await act(b, { type: "comment.create", anchor: { path: "src/auth.ts", side: "RIGHT", line: 1 }, body: "Draft on other" })).status, 202);
  assert.equal(session.review(a).state.walkthrough.title, "First PR");
  assert.equal(session.review(b).state.walkthrough.steps.length, 0);
  assert.ok(session.review(a).state.review.findings.length);
  assert.equal(session.review(b).state.review.findings.length, 0);
  assert.deepEqual(session.review(a).state.comments.map((c) => [c.id, c.body]), [["C1", "This remains on widgets."]]);
  assert.deepEqual(session.review(b).state.comments.map((c) => [c.id, c.body]), [["C1", "Draft on other"]]);
  assert.equal(fixture.posts.length, 0);

  assert.match(await (await read("diff", { scope: a })).text(), /log\(ok\)/);
  assert.match(await (await read("diff", { scope: b })).text(), /export const other/);
  assert.match(await (await read("blob", { scope: b, rev: "head", path: ref.path })).text(), /export const other/);
  assert.equal((await read("blob", { scope: a, rev: "work", path: ref.path })).status, 400);
  assert.equal(await (await read("grep", { scope: a, pattern: "log\\(ok\\)" })).text(), "src/auth.ts");
  assert.equal(await (await read("grep", { scope: a, pattern: "LOG" })).text(), "");
  assert.equal(await (await read("grep", { scope: b, pattern: "log" })).text(), "");
  assert.equal(gitIn(session.review(a).state.target!.worktree, "rev-parse", "--is-bare-repository"), "true");
  assert.equal(gitIn(fixture.first.root, "status", "--porcelain"), "");

  assert.equal((await act(a, { type: "comment.post", commentId: "C1" })).status, 202);
  await session.review(a).idle;
  assert.deepEqual(fixture.posts, [{ endpoint: "repos/acme/widgets/pulls/42/comments", body: {
    body: "This remains on widgets.", commit_id: fixture.one.head, line: 3, path: "src/auth.ts", side: "RIGHT",
  } }]);

  const resumed = new Surface(host, [definition], web, entries);
  t.after(() => resumed.close());
  const after = resumed.typed(definition).session;
  assert.match(await after.review(a).readDiff(), /log\(ok\)/);
  assert.equal(after.review(a).state.walkthrough.title, "First PR");
  assert.equal(after.review(b).state.comments[0].body, "Draft on other");
});

test("refresh shows new commits without moving an older draft or letting it post to the new head", async (t) => {
  const fixture = inboxFixture();
  const definition = { ...workflow, create: (ctx: Parameters<typeof workflow.create>[0]) => new InboxSession(ctx, fixture.cache) };
  const surface = new Surface({
    runner: fixture.runner, persist: () => undefined, notifyAgent: () => undefined,
  }, [definition], fileURLToPath(new URL("../../../../web", import.meta.url)));
  t.after(async () => { await surface.close(); fixture.cleanup(); });
  const { session } = surface.typed(definition);
  await session.refresh("acme/widgets");
  assert.deepEqual(session.state.prs.map((row) => [row.repo, row.role]), [["acme/widgets", "requested"], ["acme/widgets", "authored"]]);
  assert.ok(fixture.searches.every((search) => search.includes(" repo:acme/widgets ")));
  const old = scopeOf(session.state.prs[0]);
  await session.handleAction({ type: "inbox.load", scope: old });
  const review = session.review(old);
  review.draftComment({ anchor: { path: "src/auth.ts", line: 3, side: "RIGHT" }, body: "At the original head" });
  fixture.pushFirst();
  await review.handleAction({ type: "refresh" });
  assert.equal(review.state.pr?.remoteHeadSha, fixture.one.head);
  await review.handleAction({ type: "comment.post", commentId: "C1" });
  await review.idle;
  assert.match(review.state.comments[0].error ?? "", /PR has new commits/);

  await session.refresh();
  const latest = scopeOf(session.state.prs[0]);
  assert.notEqual(old, latest);
  await session.handleAction({ type: "inbox.load", scope: latest });
  assert.match(await session.review(latest).readDiff(), /afterPush/);
  assert.match(await review.readDiff(), /log\(ok\)/);
  assert.equal(session.review(latest).state.comments.length, 0);
  assert.equal(review.state.comments[0].body, "At the original head");

  const newReview = session.review(latest);
  newReview.draftComment({ anchor: { path: "src/auth.ts", line: 1, side: "RIGHT" }, body: "At the new head" });
  fixture.asUser("other");
  await newReview.handleAction({ type: "comment.post", commentId: "C1" });
  await newReview.idle;
  assert.match(newReview.state.comments[0].error ?? "", /this inbox belongs to @reviewer/);
  assert.equal(fixture.posts.length, 0);
  await assert.rejects(session.refresh(), /this inbox belongs to @reviewer/);
});

test("your own draft PR opens as a pinned snapshot like a requested one", async (t) => {
  const fixture = inboxFixture();
  const definition = { ...workflow, create: (ctx: Parameters<typeof workflow.create>[0]) => new InboxSession(ctx, fixture.cache) };
  const surface = new Surface({
    runner: fixture.runner, persist: () => undefined, notifyAgent: () => undefined,
  }, [definition], fileURLToPath(new URL("../../../../web", import.meta.url)));
  t.after(async () => { await surface.close(); fixture.cleanup(); });
  const { session } = surface.typed(definition);
  await session.refresh();
  assert.equal(session.status(), "2 requested · 1 yours · @reviewer");
  const scope = scopeOf(fixture.mine);
  await session.handleAction({ type: "inbox.load", scope });
  const review = session.review(scope);
  assert.deepEqual([review.state.target?.mode, review.state.pr?.number, review.state.pr?.isDraft], ["pinned", 7, true]);
  assert.match(await review.readDiff(), /token == expected/);
});

test("a snapshot saved before a review field existed gets it on resume", async (t) => {
  const fixture = inboxFixture();
  const definition = { ...workflow, create: (ctx: Parameters<typeof workflow.create>[0]) => new InboxSession(ctx, fixture.cache) };
  const scope = scopeOf(fixture.one);
  const saved: Partial<ReviewState> = emptyState();
  delete saved.verdicts;
  const entries: OpsEntry[] = [{ workflow: workflow.id, ops: [{ op: "add", path: pointer("snapshots", scope), value: saved }] }];
  const persisted: OpsEntry[] = [];
  const surface = new Surface({
    runner: fixture.runner, persist: (entry) => persisted.push(entry), notifyAgent: () => undefined,
  }, [definition], fileURLToPath(new URL("../../../../web", import.meta.url)), entries);
  t.after(async () => { await surface.close(); fixture.cleanup(); });
  assert.deepEqual(await surface.restore(), []);
  const { session } = surface.typed(definition);
  assert.deepEqual(session.state.snapshots[scope].verdicts, []);
  assert.equal(persisted.length, 1, "the upgrade is logged once, so the next resume replays it");
  await surface.restore();
  assert.equal(persisted.length, 1, "an up-to-date snapshot needs nothing");
});
