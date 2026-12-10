import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { renderSurface } from "../../../../test/web/surface.tsx";
import { discover } from "../github.ts";
import { bindOwners } from "../owners.ts";
import { emptyState } from "../state.ts";
import { stackFixture } from "../test/fixture.ts";
import { StackPage } from "./StackPage.tsx";

afterEach(() => {
  cleanup();
  window.location.hash = "";
});
test("navigation keeps instructions scoped to each PR; starting from the middle posts its method and supplement", async () => {
  const { runner } = stackFixture();
  const repo = "example/dates";
  const rows = await bindOwners(
    runner,
    "/work/1",
    await discover(runner, "/work/1", repo, "main", 2),
  );
  const reviewUrl = "http://127.0.0.1:50001/" + "r".repeat(24) + "/review/";
  const feedbackUrl = "http://127.0.0.1:50002/" + "f".repeat(24) + "/feedback/";
  rows[0].pages = { review: { url: reviewUrl } };
  rows[1].pages = { feedback: { url: feedbackUrl } };
  const { posts } = renderSurface(<StackPage />, {
    ...emptyState(),
    repo,
    rows,
    trunk: "main",
    updated: new Date().toISOString(),
  });
  const choose = async (name: RegExp) =>
    act(async () => {
      fireEvent.click(screen.getByRole("button", { name }));
    });
  const nav = screen.getByRole("navigation", { name: "PR landing order" });
  const review = screen.getByRole("link", { name: "Review for PR #1" });
  const feedback = screen.getByRole("link", { name: "Feedback for PR #2" });
  assert.equal(review.getAttribute("href"), reviewUrl);
  assert.equal(feedback.getAttribute("href"), feedbackUrl);
  assert.ok(nav.contains(review) && nav.contains(feedback));
  assert.equal(screen.queryByRole("link", { name: "Review for PR #2" }), null);
  fireEvent.change(screen.getByLabelText("Prompt for #1"), { target: { value: "root only" } });
  await choose(/#2.*Use the parser/);
  assert.equal(screen.getByLabelText<HTMLTextAreaElement>("Prompt for #2").value, "");
  fireEvent.change(screen.getByLabelText("Method"), { target: { value: "rebase" } });
  fireEvent.change(screen.getByLabelText(/Instructions for every step/), {
    target: { value: "Check date usage" },
  });
  await choose(/Start rebase cascade from #2/);
  assert.deepEqual(
    posts.map((p) => p.action),
    [{ type: "cascade", repo, number: 2, method: "rebase", text: "Check date usage" }],
  );
  await choose(/#1.*Extract the date parser/);
  assert.equal(screen.getByLabelText<HTMLTextAreaElement>("Prompt for #1").value, "root only");
});
