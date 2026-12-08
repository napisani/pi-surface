import assert from "node:assert/strict";
import { test } from "node:test";
import { FIT, MAX_SCALE, MIN_SCALE, panBy, wheelFactor, zoomAt } from "../../web/kit/diagramView.ts";

test("zooming keeps the point under the cursor in place", () => {
  const view = zoomAt(FIT, 2, 100, 50);
  assert.deepEqual(view, { scale: 2, x: -100, y: -50 });
  // The diagram point (100, 50) maps back to the same viewport point.
  assert.equal(100 * view.scale + view.x, 100);
  assert.equal(50 * view.scale + view.y, 50);
});

test("zoom stops at its limits without drifting", () => {
  const max = zoomAt({ scale: MAX_SCALE, x: 10, y: 20 }, 2, 300, 300);
  assert.deepEqual(max, { scale: MAX_SCALE, x: 10, y: 20 });
  assert.equal(zoomAt(FIT, 0.01, 0, 0).scale, MIN_SCALE);
});

test("panning moves by the pointer's travel", () => {
  assert.deepEqual(panBy({ scale: 3, x: 5, y: 5 }, -10, 20), { scale: 3, x: -5, y: 25 });
});

test("scrolling up zooms in, down zooms out, and big deltas are capped", () => {
  assert.ok(wheelFactor(-10) > 1);
  assert.ok(wheelFactor(10) < 1);
  assert.equal(wheelFactor(1000), wheelFactor(50));
});
