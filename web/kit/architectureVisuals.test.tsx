import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { Sequence, SystemMap } from "../../src/kit/architectureVisuals.ts";
import { VisualBody } from "./VisualBody.tsx";
import { fenceVisual } from "./richdoc/previews.ts";

const sequence = {
  participants: [{ id: "api", label: "API" }, { id: "worker", label: "Worker" }],
  traces: [
    { id: "normal", label: "Normal", steps: [
      { id: "start", kind: "call", from: "api", to: "worker", label: "Request work" },
      { id: "wait", kind: "wait", at: "worker", label: "Wait for approval", detail: "No work is running." },
      { id: "end", kind: "return", from: "worker", to: "api", label: "Return result" },
    ] },
    { id: "loss", label: "After a crash", steps: [
      { id: "resume", kind: "retry", from: "api", to: "worker", label: "Resume work", elapsed: "30 s" },
    ] },
  ],
} satisfies Sequence;

const map = {
  nodes: [
    { id: "app", label: "Application" },
    { id: "submit", label: "Submit", parent: "app" },
    { id: "display", label: "Display", parent: "app" },
    { id: "storage", label: "Storage" },
    { id: "journal", label: "Journal", parent: "storage", record: "One durable result.", source: { label: "Open the journal", url: "https://example.com/journal" } },
  ],
  edges: [
    { from: "submit", to: "journal", label: "Persist receipt" },
    { from: "journal", to: "display", label: "Read receipt" },
    { from: "submit", to: "display", label: "Poll locally" },
  ],
} satisfies SystemMap;

afterEach(cleanup);

test("sequence fence shows ordered calls, waits and returns, then switches to an alternate trace", () => {
  const visual = fenceVisual("sequence", JSON.stringify(sequence));
  assert.ok(visual && "kind" in visual);
  render(<VisualBody visual={visual} />);
  const lanes = screen.getByRole("region", { name: /Sequence lanes/ });
  assert.deepEqual(within(lanes).getAllByRole("button").map((button) => button.getAttribute("aria-label")), ["Call: Request work. API to Worker", "Wait: Wait for approval. Worker", "Return: Return result. Worker to API"]);
  fireEvent.click(screen.getByRole("button", { name: /Wait: Wait for approval/ }));
  assert.equal(within(screen.getByRole("complementary", { name: "Selected event" })).getByText("No work is running.").textContent, "No work is running.");
  fireEvent.click(screen.getByRole("button", { name: "After a crash" }));
  assert.equal(screen.getByRole("button", { name: "After a crash" }).getAttribute("aria-pressed"), "true");
  assert.ok(screen.getByRole("button", { name: /Retry: Resume work/ }));
  assert.ok(screen.getByText("30 s"));
  assert.equal(screen.queryByRole("complementary"), null);
});

test("system map fence bundles descendant edges at a boundary and follows directed neighbors to code", () => {
  const visual = fenceVisual("systemmap", JSON.stringify(map));
  assert.ok(visual && "kind" in visual);
  render(<VisualBody visual={visual} />);
  assert.equal(within(screen.getByRole("group", { name: /Outgoing/ })).getByText("Persist receipt").textContent, "Persist receipt");
  assert.equal(screen.queryByText("Poll locally"), null, "internal edges are hidden at the boundary");
  fireEvent.click(within(screen.getByRole("group", { name: "Modules inside Application" })).getByRole("button", { name: "Submit" }));
  assert.ok(screen.getByRole("navigation", { name: "Module ancestry" }));
  assert.ok(screen.getByText("Poll locally"));
  assert.equal(screen.queryByText("Read receipt"), null, "a sibling's edge is not shown");
  fireEvent.click(within(screen.getByRole("group", { name: /Outgoing/ })).getByRole("button", { name: "Storage" }));
  fireEvent.click(within(screen.getByRole("group", { name: "Modules inside Storage" })).getByRole("button", { name: "Journal" }));
  assert.equal(screen.getByRole("link", { name: "Open the journal" }).getAttribute("href"), "https://example.com/journal");
});

test("malformed architecture data produces a readable error before reaching the renderer", () => {
  const error = (kind: string, json: string) => {
    const result = fenceVisual(kind, json);
    assert.ok(result && "error" in result);
    return result.error;
  };
  assert.match(error("sequence", JSON.stringify({ ...sequence, participants: [sequence.participants[0]] })), /unknown participant worker/);
  assert.match(error("sequence", JSON.stringify({ ...sequence, traces: [{ id: "bad", label: "Bad", steps: [null] }] })), /sequence:.*traces/);
  assert.match(error("systemmap", JSON.stringify({ nodes: [{ id: "a", parent: "b", label: "A" }, { id: "b", parent: "a", label: "B" }], edges: [] })), /containment cycle/);
  assert.match(error("systemmap", JSON.stringify({ nodes: [{ id: "a", label: "A", source: { label: "Open", url: "javascript:alert(1)" } }], edges: [] })), /absolute HTTPS link/);
  assert.match(error("systemmap", JSON.stringify({ ...map, edges: [{ from: "submit", to: "missing", label: "Save" }] })), /distinct known modules/);
});
