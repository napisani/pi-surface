import { cleanup, fireEvent, screen } from "@testing-library/react";
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import type { CodeRef } from "../../src/kit/code.ts";
import type { TourStep } from "../../src/kit/tour.ts";
import { renderSurface } from "../../test/web/surface.tsx";
import { Tour } from "./Tour.tsx";

const realFetch = globalThis.fetch;
// The code panel loads its file over the page's blob route; there is no server here.
beforeEach(() => {
  globalThis.fetch = async () => new Response("const a = 1;\n");
});
afterEach(() => {
  cleanup();
  globalThis.fetch = realFetch;
});

const step = (n: number): TourStep => ({
  id: `s${n}`,
  title: `Step ${n}`,
  body: "Body",
  refs: [
    { path: `src/f${n}.ts`, startLine: 1, endLine: 2, rev: "head" },
    { path: `src/f${n}.test.ts`, startLine: 4, endLine: 4, rev: "head" },
  ],
});
const steps = [step(1), step(2), step(3)];

function mount(go: (at: number) => void, at = 2) {
  const renderRef = (ref: CodeRef) => <code>{ref.path}</code>;
  return renderSurface(<Tour steps={steps} at={at} go={go} overview={<p>Why it changed</p>} renderRef={renderRef} extras={<textarea aria-label="ask" />} />, {});
}

test("no key changes the step, in the ask box or out of it", () => {
  const seen: number[] = [];
  mount((i) => seen.push(i));
  const layout = screen.getByRole("navigation");
  const ask = screen.getByLabelText("ask");
  for (const target of [layout, ask]) {
    for (const key of ["j", "k", "ArrowLeft", "ArrowRight"]) {
      fireEvent.keyDown(target, { key });
    }
  }
  assert.deepEqual(seen, []);
});

test("the Prev and Next buttons still move between steps", () => {
  const seen: number[] = [];
  mount((i) => seen.push(i));
  fireEvent.click(screen.getByRole("button", { name: "← Prev" }));
  fireEvent.click(screen.getByRole("button", { name: "Next →" }));
  assert.deepEqual(seen, [1, 3]);
});

test("a step shows every one of its ranges, and the last step leads back to the overview", () => {
  const seen: number[] = [];
  mount((i) => seen.push(i), 3);
  assert.ok(screen.getByText("src/f3.ts"));
  assert.ok(screen.getByText("src/f3.test.ts"));
  fireEvent.click(screen.getByRole("button", { name: "Back to the overview" }));
  assert.deepEqual(seen, [0]);
});

test("the overview comes first and starts the tour at step 1", () => {
  const seen: number[] = [];
  mount((i) => seen.push(i), 0);
  assert.ok(screen.getByText("Why it changed"));
  assert.equal(screen.getByRole("button", { name: "← Prev" }).hasAttribute("disabled"), true);
  fireEvent.click(screen.getByRole("button", { name: "1. Step 1 →" }));
  assert.deepEqual(seen, [1]);
});
