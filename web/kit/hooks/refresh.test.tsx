import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { useState } from "react";
import { renderSurface } from "../../../test/web/surface.tsx";
import { useBlob } from "./useBlob.ts";
import { useLoadedPatches } from "./usePatches.ts";

afterEach(cleanup);

interface Page {
  rev: number;
  path: string;
}

const byRev = (s: Page) => String(s.rev);
const patch = (line: string) => `diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-old\n+${line}\n`;

/** Each fetch waits until the test resolves it, so a refresh can be caught mid-flight. */
function pendingFetches() {
  const waiting: ((text: string) => void)[] = [];
  globalThis.fetch = () => new Promise((resolve) => waiting.push((text) => resolve(new Response(text))));
  return async (text: string) => {
    await act(async () => waiting.shift()!(text));
  };
}

function Blob() {
  const [path, setPath] = useState("a.ts");
  return (
    <>
      <p>{useBlob("work", path).text ?? "(empty)"}</p>
      <button type="button" onClick={() => setPath("b.ts")}>
        other file
      </button>
    </>
  );
}

test("a refresh keeps a file's text on screen until the new read arrives", async () => {
  const answer = pendingFetches();
  const { setState } = renderSurface(<Blob />, { rev: 1, path: "a.ts" }, undefined, byRev);
  await answer("first");
  assert.ok(screen.getByText("first"));

  setState({ rev: 2, path: "a.ts" });
  assert.ok(screen.getByText("first"), "no blank frame while revision 2 loads");
  await answer("second");
  assert.ok(screen.getByText("second"));

  fireEvent.click(screen.getByText("other file"));
  assert.ok(screen.getByText("(empty)"), "another file never shows a.ts's text");
});

function Patches() {
  const loaded = useLoadedPatches();
  return <p>{loaded ? `revision ${loaded.revision}, ${loaded.patches.size} file` : "loading"}</p>;
}

test("a refresh keeps the last revision's diff, with its revision, until the next one loads", async () => {
  const answer = pendingFetches();
  const { setState } = renderSurface(<Patches />, { rev: 1, path: "a.ts" }, undefined, byRev);
  await answer(patch("one"));
  assert.ok(screen.getByText("revision 1, 1 file"));

  setState({ rev: 2, path: "a.ts" });
  assert.ok(screen.getByText("revision 1, 1 file"), "revision 1 stays until revision 2 arrives");
  await answer(patch("two"));
  assert.ok(screen.getByText("revision 2, 1 file"));
});
