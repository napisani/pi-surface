import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { DiagramViewer } from "./DiagramViewer.tsx";

const svg = '<svg viewBox="0 0 100 100"><text x="10" y="20">Diagram</text></svg>';

afterEach(cleanup);

test("fullscreen uses a native modal and restores focus to its opener", () => {
  render(<DiagramViewer svg={svg} />);
  const opener = screen.getByRole("button", { name: "Expand" });
  opener.focus();
  fireEvent.click(opener);
  const dialog = screen.getByRole("dialog", { name: "Diagram" });
  assert.ok(dialog instanceof HTMLDialogElement);
  assert.equal(dialog.open, true);
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  assert.equal(dialog.open, false);
  assert.equal(document.activeElement, opener);
});

test("pointer activation restores Expand even when clicking did not focus it", () => {
  render(<><button>Previous focus</button><DiagramViewer svg={svg} /></>);
  screen.getByRole("button", { name: "Previous focus" }).focus();
  const opener = screen.getByRole("button", { name: "Expand" });
  fireEvent.click(opener);
  const dialog = screen.getByRole("dialog", { name: "Diagram" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  assert.equal(document.activeElement === opener, true);
});

test("Tab and Shift+Tab wrap within fullscreen controls", () => {
  render(<DiagramViewer svg={svg} />);
  fireEvent.click(screen.getByRole("button", { name: "Expand" }));
  const dialog = screen.getByRole("dialog", { name: "Diagram" });
  const first = within(dialog).getByRole("button", { name: "Zoom out" });
  const last = within(dialog).getByRole("button", { name: "Close" });
  first.focus();
  fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
  assert.equal(document.activeElement, last);
  fireEvent.keyDown(last, { key: "Tab" });
  assert.equal(document.activeElement, first);
});

test("native Escape cancellation closes fullscreen and restores the opener", () => {
  render(<DiagramViewer svg={svg} />);
  const opener = screen.getByRole("button", { name: "Expand" });
  opener.focus();
  fireEvent.click(opener);
  const dialog = screen.getByRole("dialog", { name: "Diagram" });
  const event = new Event("cancel", { cancelable: true });
  fireEvent(dialog, event);
  assert.equal(event.defaultPrevented, true);
  assert.equal(screen.queryByRole("dialog"), null);
  assert.equal(document.activeElement, opener);
});

test("inline touch gestures are left to native document scrolling", () => {
  const { container } = render(<DiagramViewer svg={svg} />);
  const viewport = container.querySelector(".viewport");
  const stage = container.querySelector(".stage");
  assert.ok(viewport instanceof HTMLElement);
  assert.ok(stage instanceof HTMLElement);
  let captures = 0;
  viewport.setPointerCapture = () => { captures++; };
  const before = stage.style.transform;
  fireEvent.pointerDown(viewport, { button: 0, pointerType: "touch", pointerId: 1, clientX: 10, clientY: 10 });
  fireEvent.pointerMove(viewport, { pointerType: "touch", pointerId: 1, clientX: 50, clientY: 40 });
  assert.equal(captures, 0);
  assert.equal(stage.style.transform, before);
});

test("inline mouse dragging still pans the drawing", () => {
  const { container } = render(<DiagramViewer svg={svg} />);
  const viewport = container.querySelector(".viewport");
  const stage = container.querySelector(".stage");
  assert.ok(viewport instanceof HTMLElement);
  assert.ok(stage instanceof HTMLElement);
  let captured: number | undefined;
  viewport.setPointerCapture = (id) => { captured = id; };
  fireEvent.pointerDown(viewport, { button: 0, pointerType: "mouse", pointerId: 1, clientX: 10, clientY: 10 });
  fireEvent.pointerMove(viewport, { pointerType: "mouse", pointerId: 1, clientX: 50, clientY: 40 });
  fireEvent.pointerUp(viewport, { pointerType: "mouse", pointerId: 1 });
  assert.equal(captured, 1);
  assert.equal(stage.style.transform, "translate(40px, 30px) scale(1)");
});
