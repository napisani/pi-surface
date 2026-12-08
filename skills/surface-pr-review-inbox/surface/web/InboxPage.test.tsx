import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { renderSurface } from "../../../../test/web/surface.tsx";
import { emptyInbox, type InboxPr, type InboxState } from "../state.ts";
import { InboxPage } from "./InboxPage.tsx";

afterEach(() => {
  cleanup();
  window.location.hash = "";
});

const row = (number: number, author: string, baseBranch: string, headBranch: string, role: InboxPr["role"] = "requested"): InboxPr => ({
  role, repo: "acme/widgets", number, title: `PR ${number}`, author, updatedAt: "2026-12-01T00:00:00Z", isDraft: false, decision: null,
  base: "b".repeat(40), head: String(number).padStart(40, "0"), baseBranch, headBranch, defaultBranch: "main", fromFork: false,
});
const state: InboxState = {
  ...emptyInbox(),
  login: "me",
  prs: [row(42, "alice", "main", "loosen"), row(9, "bob", "release-1", "fix"), row(7, "me", "loosen", "stricter", "authored")],
};
const rowOf = (title: string) => screen.getByRole("button", { name: title }).closest("tr")!;

test("stacked PRs show their place in the stack; a PR on an unlisted branch names it", () => {
  renderSurface(<InboxPage />, state);
  assert.match(rowOf("PR 42").textContent ?? "", /Stack 1 of 2/);
  assert.match(rowOf("PR 7").textContent ?? "", /Stack 2 of 2/);
  assert.match(rowOf("PR 9").textContent ?? "", /on release-1/);
  assert.doesNotMatch(rowOf("PR 9").textContent ?? "", /Stack/);
});

test("the author filter narrows both lists to one author, keeping each PR's stack place", async () => {
  renderSurface(<InboxPage />, state);
  const select = screen.getByLabelText<HTMLSelectElement>("Author");
  assert.deepEqual([...select.options].map((o) => o.textContent), ["All authors", "@alice (1)", "@bob (1)", "@me (1)"]);
  await act(async () => {
    fireEvent.change(select, { target: { value: "me" } });
    await new Promise((settle) => setTimeout(settle, 0));
  });
  assert.equal(screen.queryByRole("button", { name: "PR 42" }), null);
  assert.equal(screen.queryByRole("button", { name: "PR 9" }), null);
  assert.match(rowOf("PR 7").textContent ?? "", /Stack 2 of 2/);
  assert.match(screen.getByRole("heading", { level: 1 }).textContent ?? "", /1 of 3/);
});
