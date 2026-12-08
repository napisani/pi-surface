import assert from "node:assert/strict";
import { test } from "node:test";
import { layoutMargin, marginHeight } from "../../web/kit/richdoc/marginLayout.ts";

const item = (id: string, anchor: number, height = 50) => ({ id, anchor, height });
const tops = (map: Map<string, number>) => Object.fromEntries(map);

test("cards sit level with their passages when they fit", () => {
  assert.deepEqual(tops(layoutMargin([item("K1", 100), item("K2", 400)])), { K1: 100, K2: 400 });
});

test("a card is pushed below the one above it", () => {
  assert.deepEqual(tops(layoutMargin([item("K1", 100), item("K2", 120), item("K3", 130)], undefined, 10)), { K1: 100, K2: 160, K3: 220 });
});

test("cards are ordered by passage, not by input order", () => {
  assert.deepEqual(tops(layoutMargin([item("K2", 300), item("K1", 100)])), { K1: 100, K2: 300 });
});

test("the focused card stays level with its passage and the cards above make room", () => {
  assert.deepEqual(tops(layoutMargin([item("K1", 100), item("K2", 120), item("K3", 130)], "K3", 10)), { K1: 10, K2: 70, K3: 130 });
});

test("the cards below the focused card follow it down", () => {
  assert.deepEqual(tops(layoutMargin([item("K1", 100), item("K2", 110)], "K1", 10)), { K1: 100, K2: 160 });
});

test("when the cards above cannot fit, everything flows down from the top", () => {
  assert.deepEqual(tops(layoutMargin([item("K1", 10), item("K2", 20)], "K2", 10)), { K1: 10, K2: 70 });
});

test("the margin is as tall as its lowest card", () => {
  const items = [item("K1", 100), item("K2", 120, 80)];
  assert.equal(marginHeight(items, layoutMargin(items, undefined, 10)), 240);
});
