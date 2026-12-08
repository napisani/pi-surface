import assert from "node:assert/strict";
import { test } from "node:test";
import { scopeOf, stackedOutside, stacksOf, type InboxPr } from "../state.ts";

let next = 1;
function pr(baseBranch: string, headBranch: string, extra: Partial<InboxPr> = {}): InboxPr {
  const number = next++;
  return {
    role: "requested", repo: "acme/widgets", number, title: `PR ${number}`, author: "alice", updatedAt: "t", isDraft: false, decision: null,
    base: "b".repeat(40), head: number.toString(16).padStart(40, "0"), baseBranch, headBranch, defaultBranch: "main", fromFork: false, ...extra,
  };
}
const placeOf = (places: ReturnType<typeof stacksOf>, p: InboxPr) => {
  const place = places.get(scopeOf(p));
  return place ? `${place.index} of ${place.members.length}` : "none";
};

test("a chain of PRs on each other's branches is one stack, bottom first, in any list order", () => {
  const bottom = pr("main", "a");
  const middle = pr("a", "b");
  const top = pr("b", "c");
  const lone = pr("main", "z");
  const places = stacksOf([top, lone, bottom, middle]);
  assert.deepEqual([bottom, middle, top, lone].map((p) => placeOf(places, p)), ["1 of 3", "2 of 3", "3 of 3", "none"]);
  assert.deepEqual(places.get(scopeOf(top))?.members, [bottom, middle, top]);
});

test("two PRs on one parent share the stack at the same level", () => {
  const parent = pr("main", "a");
  const left = pr("a", "l");
  const right = pr("a", "r");
  const places = stacksOf([right, left, parent]);
  assert.deepEqual(places.get(scopeOf(parent))?.members, [parent, left, right]);
});

test("forks, other repositories, the default branch and rows without branches never link", () => {
  const onMain = pr("main", "x");
  const forkNamedMain = pr("main", "main", { fromFork: true });
  const forkHead = pr("main", "feature", { fromFork: true });
  const onForkBranch = pr("feature", "y");
  const otherRepo = pr("main", "shared", { repo: "acme/other" });
  const onShared = pr("shared", "w");
  const old = [pr("", ""), pr("", "")];
  const places = stacksOf([onMain, forkNamedMain, forkHead, onForkBranch, otherRepo, onShared, ...old]);
  assert.equal(places.size, 0);
  assert.equal(stackedOutside(onForkBranch, places), true, "its parent branch is not a listed PR");
  assert.equal(stackedOutside(onMain, places), false);
  assert.equal(stackedOutside(old[0], places), false);
});

test("PRs sharing a head do not acquire dependents according to list order", () => {
  const main = pr("main", "shared");
  const release = pr("release", "shared");
  const dependent = pr("shared", "child");
  for (const order of [[main, release, dependent], [release, main, dependent]]) {
    const places = stacksOf(order);
    assert.equal(places.size, 0);
    assert.equal(stackedOutside(dependent, places), true);
  }
});

test("a stack whose bottom targets an unlisted release branch names that branch", () => {
  const bottom = pr("release", "feature");
  const top = pr("feature", "followup");
  const places = stacksOf([top, bottom]);
  assert.equal(placeOf(places, bottom), "1 of 2");
  assert.equal(stackedOutside(bottom, places), true);
  assert.equal(stackedOutside(top, places), false);
});

test("a cycle of bases still ends", () => {
  const a = pr("b-branch", "a-branch");
  const b = pr("a-branch", "b-branch");
  const above = pr("a-branch", "c-branch");
  const places = stacksOf([above, a, b]);
  assert.deepEqual([a, b, above].map((p) => places.get(scopeOf(p))?.members.length), [3, 3, 3]);
});
