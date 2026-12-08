import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { GitHubDraft } from "../../src/kit/github-draft.ts";
import { DraftCard, type DraftCardProps } from "./DraftCard.tsx";

afterEach(cleanup);

const draft = (over: Partial<GitHubDraft>): GitHubDraft => ({ body: "Looks off", status: "draft", assisting: false, updatedAt: "t", ...over });
const noop = () => undefined;
const base: Omit<DraftCardProps, "draft"> = {
  kind: "draft",
  head: <b>C1</b>,
  busy: false,
  asks: [],
  placeholder: "Draft body",
  onSave: async () => true,
  onAssist: async () => true,
  onStopAssist: noop,
  onDelete: noop,
  errorPrefix: "GitHub refused",
};

test("an assisting draft offers Stop waiting", () => {
  render(<DraftCard {...base} draft={draft({ assisting: true })} />);
  assert.ok(screen.getByRole("button", { name: "Stop waiting" }));
});

test("a posted draft has no actions", () => {
  render(<DraftCard {...base} draft={draft({ status: "posted" })} />);
  assert.equal(screen.queryByRole("button"), null);
});

test("a failed draft shows the error with its prefix", () => {
  render(<DraftCard {...base} draft={draft({ status: "failed", error: "422" })} />);
  assert.ok(screen.getByText("GitHub refused: 422"));
});

test("editing stays open after a refused save and closes after a successful one", async () => {
  const bodies: string[] = [];
  render(<DraftCard {...base} draft={draft({})} onSave={async (body) => bodies.push(body) > 1} />);
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  const field = screen.getByPlaceholderText("Draft body");
  fireEvent.change(field, { target: { value: "Updated draft" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
  assert.equal(screen.getByPlaceholderText("Draft body"), field);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
  assert.deepEqual(bodies, ["Updated draft", "Updated draft"]);
  assert.equal(screen.queryByPlaceholderText("Draft body"), null);
});

test("revision stays open after a refused request and closes after an accepted one", async () => {
  const requests: string[] = [];
  render(<DraftCard {...base} draft={draft({})} onAssist={async (instruction) => requests.push(instruction) > 1} />);
  fireEvent.click(screen.getByRole("button", { name: /AI revise/ }));
  const field = screen.getByPlaceholderText("Tell the agent what to change");
  fireEvent.change(field, { target: { value: "Make it shorter" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send to Pi" })));
  assert.equal(screen.getByPlaceholderText("Tell the agent what to change"), field);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send to Pi" })));
  assert.deepEqual(requests, ["Make it shorter", "Make it shorter"]);
  assert.equal(screen.queryByPlaceholderText("Tell the agent what to change"), null);
});
