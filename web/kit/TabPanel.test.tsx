import { cleanup, render, screen } from "@testing-library/react";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { useEffect } from "react";
import { TabPanel } from "./TabPanel.tsx";

afterEach(cleanup);

function Viewer({ onMount }: { onMount(): () => void }) {
  useEffect(onMount, [onMount]);
  return <button>Diff viewer</button>;
}

test("a hidden diff tab keeps its viewer mounted", () => {
  const events: string[] = [];
  const mount = () => {
    events.push("mount");
    return () => void events.push("unmount");
  };
  const view = (visible: boolean) => <TabPanel name="files" visible={visible} keepDom><Viewer onMount={mount} /></TabPanel>;
  const { rerender } = render(view(true));
  const viewer = screen.getByRole("button", { name: "Diff viewer" });
  rerender(view(false));
  assert.equal(screen.queryByRole("button", { name: "Diff viewer" }), null);
  rerender(view(true));
  assert.equal(screen.getByRole("button", { name: "Diff viewer" }), viewer);
  assert.deepEqual(events, ["mount"]);
});

test("a normal hidden tab suspends its viewer's effects", () => {
  const events: string[] = [];
  const mount = () => {
    events.push("mount");
    return () => void events.push("unmount");
  };
  const view = (visible: boolean) => <TabPanel name="overview" visible={visible}><Viewer onMount={mount} /></TabPanel>;
  const { rerender } = render(view(true));
  rerender(view(false));
  assert.equal(screen.queryByRole("button", { name: "Diff viewer" }), null);
  assert.deepEqual(events, ["mount", "unmount"]);
  rerender(view(true));
  assert.deepEqual(events, ["mount", "unmount", "mount"]);
});
