import { cleanup, fireEvent, screen } from "@testing-library/react";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { renderSurface } from "../../../test/web/surface.tsx";
import { emptyState, type ReviewPr, type ReviewState } from "../../../src/kit/review/state.ts";
import { PrVerdictControl } from "./PrVerdictControl.tsx";

afterEach(cleanup);

const pr: ReviewPr = { owner: "acme", repo: "widgets", number: 42, title: "Loosen token check", url: "u", author: "dev", body: "", baseRef: "main", headRef: "f", baseSha: "b".repeat(40), headSha: "h".repeat(40), isDraft: false, state: "OPEN" };

test("local changes have nothing to review", () => {
  const { container } = renderSurface(<PrVerdictControl />, emptyState());
  assert.equal(container.innerHTML, "");
});

test("a session without verdict support renders without offering a PR review", () => {
  for (const target of [null, pr]) {
    const { container, unmount } = renderSurface(<PrVerdictControl />, { pr: target });
    assert.equal(container.innerHTML, "");
    unmount();
  }
});

test("a change request needs a comment; the verdict posts with it", () => {
  const { posts } = renderSurface(<PrVerdictControl />, { ...emptyState(), pr });
  fireEvent.click(screen.getByRole("button", { name: "Review PR" }));
  fireEvent.click(screen.getByLabelText(/Request changes/));
  const submit = screen.getByRole("button", { name: "Submit review" });
  assert.equal(submit.hasAttribute("disabled"), true);
  fireEvent.change(screen.getByLabelText("Review comment"), { target: { value: "Keep the strict compare." } });
  fireEvent.click(submit);
  assert.deepEqual(posts, [{ action: { type: "pr.review", event: "REQUEST_CHANGES", body: "Keep the strict compare." }, key: "verdict" }]);
});

test("a failed review offers a retry with its verdict and text", () => {
  const state: ReviewState = { ...emptyState(), pr, verdicts: [{ event: "COMMENT", body: "Looks fine", status: "failed", error: "HTTP 422", at: "t" }] };
  renderSurface(<PrVerdictControl />, state);
  fireEvent.click(screen.getByRole("button", { name: "Review failed · retry" }));
  assert.equal(screen.getByLabelText<HTMLTextAreaElement>("Review comment").value, "Looks fine");
  assert.ok(screen.getByText(/HTTP 422/));
});

test("on your own PR the review can only be a comment", () => {
  const { posts } = renderSurface(<PrVerdictControl own />, { ...emptyState(), pr });
  fireEvent.click(screen.getByRole("button", { name: "Review PR" }));
  assert.equal(screen.queryByLabelText(/Approve/), null);
  fireEvent.change(screen.getByLabelText("Review comment"), { target: { value: "Self-review notes." } });
  fireEvent.click(screen.getByRole("button", { name: "Submit review" }));
  assert.deepEqual(posts.map((p) => p.action), [{ type: "pr.review", event: "COMMENT", body: "Self-review notes." }]);
});
