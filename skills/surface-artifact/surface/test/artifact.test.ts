import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runWorkflow } from "../../../../test/harness.ts";
import artifactWorkflow from "../workflow.ts";
import { cacheArtifact } from "./fixtures.ts";

function setup() {
  const root = mkdtempSync(join(tmpdir(), "artifacts-root-"));
  const settings = { surface: { artifacts: { root } } };
  const h = runWorkflow(artifactWorkflow, "/nonexistent", { settings });
  return { ...h, root, settings, artifacts: h.session };
}

const SLUG = "cache-sizing";
const textOf = (h: { messages: { content: string }[] }) => h.messages.map((m) => m.content).join("\n---\n");

test("a new artifact is written under the root with its first version, and opening needs a name", async () => {
  const h = setup();
  try {
    await assert.rejects(h.artifacts.open({}), /name an artifact: pass slug to open one, or a title/);
    await assert.rejects(h.artifacts.open({ title: "Cache sizing" }), /needs its first markdown/);
    const opened = await h.artifacts.open({ title: "Cache sizing", markdown: cacheArtifact() });
    assert.equal(opened.created, true);
    assert.deepEqual(opened.problems, []);
    await h.saved();
    assert.equal(readFileSync(join(h.root, SLUG, "artifact.md"), "utf8"), cacheArtifact());
    assert.equal(readFileSync(join(h.root, SLUG, "versions", "0001.md"), "utf8"), cacheArtifact());
    assert.deepEqual(
      opened.artifact.versions.map((v) => [v.n, v.by, v.note]),
      [[1, "agent", "First draft"]],
    );
    await assert.rejects(h.artifacts.open({}), /\(cache-sizing: Cache sizing\)/, "the error lists what exists");
  } finally {
    await h.close();
  }
});

test("edits must match once; build errors come back and stay on the artifact until fixed", async () => {
  const h = setup();
  try {
    await h.artifacts.open({ title: "Cache sizing", markdown: cacheArtifact() });
    await assert.rejects(h.artifacts.write(SLUG, { edits: [{ oldText: "not there", newText: "x" }], note: "n" }), /edit 1: oldText is not in the document/);
    await assert.rejects(h.artifacts.write(SLUG, { edits: [{ oldText: "the", newText: "x" }], note: "n" }), /matches more than once/);
    await assert.rejects(h.artifacts.write(SLUG, { note: "n" }), /either markdown .* or edits/);
    const broken = await h.artifacts.write(SLUG, { edits: [{ oldText: "export default function Simulator() {", newText: "export default function Simulator() { return <p>;" }], note: "Broke it" });
    assert.equal(broken.version.n, 2);
    assert.match(broken.problems[0], /^tsx:simulator: line/);
    assert.equal(h.artifacts.state.artifacts[SLUG].problems.length, 1);
    const fixed = await h.artifacts.write(SLUG, { markdown: cacheArtifact(), note: "Fixed it" });
    assert.deepEqual(fixed.problems, []);
    assert.deepEqual(h.artifacts.state.artifacts[SLUG].problems, []);
  } finally {
    await h.close();
  }
});

test("a block's saved values stay quiet; its message wakes the agent with the values and data", async () => {
  const h = setup();
  try {
    await h.artifacts.open({ title: "Cache sizing", markdown: cacheArtifact() });
    await h.artifacts.handleAction(artifactWorkflow.parseAction({ type: "live.state", docKind: "artifact", docId: SLUG, block: "simulator", key: "skew", value: 1.2 }));
    assert.equal(h.messages.length, 0);
    assert.deepEqual(h.artifacts.state.artifacts[SLUG].values, { simulator: { skew: 1.2 } });
    await h.artifacts.handleAction(artifactWorkflow.parseAction({ type: "live.event", docKind: "artifact", docId: SLUG, block: "simulator", text: "Use this workload", data: { skew: 1.2 } }));
    const message = textOf(h);
    assert.match(message, /^the simulator block sent: Use this workload\nartifact "Cache sizing" \(slug cache-sizing, v1\)/);
    assert.match(message, /Data: \{"skew":1.2\}/);
    assert.match(message, /- simulator: \{"skew":1.2\}/);
    assert.equal(h.artifacts.state.artifacts[SLUG].waiting, true);
    await h.artifacts.write(SLUG, { edits: [{ oldText: "## Open questions", newText: "## Workload\n\nSkew 1.2.\n\n## Open questions" }], note: "Used the workload" });
    const artifact = h.artifacts.state.artifacts[SLUG];
    assert.equal(artifact.waiting, false, "a new version answers");
    assert.deepEqual(
      artifact.notes.map((n) => [n.kind, n.text]),
      [
        ["version", "First draft"],
        ["event", "Use this workload"],
        ["version", "Used the workload"],
      ],
    );
    assert.throws(() => artifactWorkflow.parseAction({ type: "live.state", docKind: "artifact", docId: SLUG, block: "Not An Id", key: "k", value: 1 }), /block/);
    await assert.rejects(h.artifacts.handleAction(artifactWorkflow.parseAction({ type: "live.state", docKind: "artifact", docId: SLUG, block: "simulator", key: "big", value: "x".repeat(20_000) })), /keeps at most 16000/);
  } finally {
    await h.close();
  }
});

test("comments pinned on a block tell the agent where the user clicked", async () => {
  const h = setup();
  try {
    await h.artifacts.open({ title: "Cache sizing", markdown: cacheArtifact() });
    const anchor = { quote: "79%", prefix: "", suffix: "", block: "simulator", pin: { x: 0.36, y: 0.45, label: "79%" } };
    await h.artifacts.handleAction(artifactWorkflow.parseAction({ type: "doc.comment", docKind: "artifact", docId: SLUG, anchor, text: "Too optimistic" }));
    await h.artifacts.handleAction(artifactWorkflow.parseAction({ type: "doc.comments.send", docKind: "artifact", docId: SLUG }));
    const message = textOf(h);
    assert.match(message, /^comments on the artifact "Cache sizing"\nartifact "Cache sizing" \(slug cache-sizing, v1\)/);
    assert.match(message, /- K1 on block "simulator" at 36% across, 45% down, on "79%"/);
    assert.match(message, /surface_artifact_doc_comments/);
    h.artifacts.answerDocComments("artifact", SLUG, [{ commentId: "K1", status: "done", reply: "Lowered it" }]);
    assert.equal(h.artifacts.state.artifacts[SLUG].comments[0].status, "done");
    assert.equal(h.artifacts.state.artifacts[SLUG].waiting, false);
  } finally {
    await h.close();
  }
});

test("a revision keeps the turn open until the comments it answers are answered", async () => {
  const h = setup();
  try {
    await h.artifacts.open({ title: "Cache sizing", markdown: cacheArtifact() });
    const write = artifactWorkflow.tools.find((t) => t.name === "surface_artifact_write")!;
    await h.artifacts.handleAction(artifactWorkflow.parseAction({ type: "doc.comment", docKind: "artifact", docId: SLUG, anchor: { quote: "79%", prefix: "", suffix: "" }, text: "Too optimistic" }));
    await h.artifacts.handleAction(artifactWorkflow.parseAction({ type: "doc.comments.send", docKind: "artifact", docId: SLUG }));
    const owed = await write.run(h.artifacts, { slug: SLUG, markdown: `${cacheArtifact()}\nRevised.\n`, note: "Revised" });
    assert.equal(owed.terminate, false);
    assert.match(owed.text, /Now answer K1 with surface_artifact_doc_comments \(docKind "artifact", docId "cache-sizing"\)/);
    h.artifacts.answerDocComments("artifact", SLUG, [{ commentId: "K1", status: "done", reply: "Lowered it" }]);
    const clear = await write.run(h.artifacts, { slug: SLUG, markdown: cacheArtifact(), note: "Again" });
    assert.equal(clear.terminate, true);
    assert.match(clear.text, /End your turn\.$/);
  } finally {
    await h.close();
  }
});

test("restoring a version writes it as a new one by the user; the routes serve versions and bundles", async () => {
  const h = setup();
  try {
    await h.artifacts.open({ title: "Cache sizing", markdown: cacheArtifact() });
    await h.artifacts.write(SLUG, { markdown: "# Rewritten\n", note: "Rewrote" });
    await h.saved();
    await h.artifacts.handleAction(artifactWorkflow.parseAction({ type: "version.restore", slug: SLUG, n: 1 }));
    const artifact = h.artifacts.state.artifacts[SLUG];
    assert.deepEqual(
      artifact.versions.map((v) => [v.n, v.by, v.note]),
      [
        [1, "agent", "First draft"],
        [2, "agent", "Rewrote"],
        [3, "user", "Restored v1"],
      ],
    );
    assert.equal(artifact.markdown.trim(), cacheArtifact().trim());
    assert.equal(await h.artifacts.routes.version(new URLSearchParams({ slug: SLUG, n: "2" })), "# Rewritten\n");
    const bundle = JSON.parse(await h.artifacts.routes.bundle(new URLSearchParams({ slug: SLUG, block: "simulator" })));
    assert.equal(bundle.ok, true);
    await assert.rejects(h.artifacts.routes.bundle(new URLSearchParams({ slug: SLUG, block: "simulator", v: "2" })), /no tsx block "simulator"/, "version 2 had no blocks");
  } finally {
    await h.close();
  }
});

test("the user's typing becomes one version once they stop, and resume reloads what was open", async () => {
  const h = setup();
  await h.artifacts.open({ title: "Cache sizing", markdown: "# One\n" });
  await h.artifacts.handleAction(artifactWorkflow.parseAction({ type: "doc.edit", docKind: "artifact", docId: SLUG, markdown: "# One and a half\n" }));
  await h.artifacts.handleAction(artifactWorkflow.parseAction({ type: "doc.edit", docKind: "artifact", docId: SLUG, markdown: "# Two\n" }));
  assert.equal(h.artifacts.state.artifacts[SLUG].versions.length, 1, "no version while typing");
  await h.artifacts.write(SLUG, { edits: [{ oldText: "Two", newText: "Three" }], note: "Built on yours" });
  assert.deepEqual(
    h.artifacts.state.artifacts[SLUG].versions.map((v) => [v.n, v.by]),
    [
      [1, "agent"],
      [2, "user"],
      [3, "agent"],
    ],
    "the agent's write first files the user's burst as its own version",
  );
  await h.saved();
  assert.equal(readFileSync(join(h.root, SLUG, "versions", "0002.md"), "utf8"), "# Two\n");
  await h.close();
  assert.deepEqual(
    h.logged.map((e) => e.ops.map((o) => o.path)),
    [["/root", "/open/-"]],
    "only where the artifacts are reaches the session log",
  );
  const resumed = runWorkflow(artifactWorkflow, "/nonexistent", { settings: h.settings, entries: h.logged });
  try {
    assert.deepEqual(await resumed.surface.restore(), []);
    assert.equal(resumed.session.state.artifacts[SLUG].markdown, "# Three\n");
  } finally {
    await resumed.close();
  }
});
