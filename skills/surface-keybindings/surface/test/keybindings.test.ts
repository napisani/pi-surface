import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { registerSurface } from "../../../../extension/index.ts";
import { fakePi } from "../../../../test/harness.ts";
import { openStream, postAction } from "../../../../test/sse.ts";
import { CatalogIndex } from "../catalog.ts";
import { diffCatalogs } from "../session.ts";
import type { KeybindingsState } from "../state.ts";
import keybindingsWorkflow from "../workflow.ts";
import { catalog } from "./fixtures.ts";

process.env.SURFACE_NO_OPEN = "1";

const tabE = { context: "kanata:tab", key: "E", mods: [], platform: "linux" } as const;

test("a change round reaches the agent with the key's current binding, and its update reloads the catalog", async (t) => {
  const file = join(mkdtempSync(join(tmpdir(), "keys-")), "catalog.json");
  const before = catalog();
  writeFileSync(file, JSON.stringify(before));
  const host = fakePi();
  registerSurface(host.pi, [keybindingsWorkflow]);
  await host.emit("session_start");
  // The page server keeps the process alive; a failed assertion must still close it.
  t.after(() => host.emit("session_shutdown"));

  const opened = await host.tools.get("surface_keybindings_open")!.execute("call-1", { cwd: tmpdir(), command: ["cat", file] });
  assert.equal(opened.terminate, true);
  const url: string = opened.details.url;
  assert.equal(JSON.parse(await (await fetch(new URL("r/catalog", url))).text()).bindings.length, before.bindings.length);

  const stream = await openStream<KeybindingsState>(new URL("events", url).href);
  try {
    await stream.next();
    assert.equal((await postAction(url, { type: "request.add", anchor: tabE, text: "Open the file manager" })).status, 202);
    await stream.next();
    assert.equal(host.sent.length, 0, "adding a request does not wake the agent");
    assert.equal((await postAction(url, { type: "requests.send" })).status, 202);
    await stream.next();
  } finally {
    stream.close();
  }
  const message = String(host.sent[0]?.message.content);
  assert.match(message, /round 1:\n- R1 at Tab\+E in Tab layer on Linux; bound now: Sends Super\+E \[.*windows\.kbd:\d+\]/);

  const after = catalog();
  const bound = after.bindings.find((b) => b.context === "kanata:tab" && b.key === "E" && b.platforms.includes("linux"))!;
  Object.assign(bound, { action: "Open the file manager", actionId: "open-files", emits: undefined });
  writeFileSync(file, JSON.stringify(after));
  const updated = await host.tools.get("surface_keybindings_request_update")!.execute("call-2", { updates: [{ requestId: "R1", status: "done", reply: "Tab+E opens Nautilus." }] });
  assert.match(updated.content[0].text, /1 binding\(s\) changed:\n- changed kanata:tab E: Sends Super\+E → Super\+E → Open the file manager/);
});

test("a catalog that does not match the format is refused before the page reads it", async (t) => {
  const file = join(mkdtempSync(join(tmpdir(), "keys-")), "bad.json");
  writeFileSync(file, JSON.stringify({ version: 1, contexts: [], bindings: [{ id: "x" }], upstreams: [] }));
  const host = fakePi();
  registerSurface(host.pi, [keybindingsWorkflow]);
  await host.emit("session_start");
  t.after(() => host.emit("session_shutdown"));
  await assert.rejects(host.tools.get("surface_keybindings_open")!.execute("call-1", { cwd: tmpdir(), command: ["cat", file] }), /keybinding catalog/);
});

test("the index follows a forwarded chord to where it lands and finds chords bound twice", () => {
  const index = new CatalogIndex(catalog());
  const tabH = index.at("kanata:tab", { key: "H", mods: [] }, "linux")[0];
  assert.equal(index.receivers(tabH.emits!, 0, "linux")[0]?.action, "Focus window left");
  assert.ok(index.duplicates("tmux:prefix", "macos").size === 0, "a rebound tmux key marks the earlier binding not live");
  const twice = structuredClone(catalog());
  twice.bindings.push({ ...tabH, id: "copy" });
  assert.ok(new CatalogIndex(twice).duplicates("kanata:tab", "linux").has("copy"));
  assert.deepEqual(diffCatalogs(undefined, twice), []);
});
