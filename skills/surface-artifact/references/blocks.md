# Blocks

Fenced blocks in an artifact render as pictures or as running views. Pick the plainest kind that answers the question; a picture the user already knows reads faster than an app.

| Fence | Draws | Use for |
|---|---|---|
| ` ```mermaid ` | mermaid source | flows, sequences, ER and state diagrams |
| ` ```wireframe ` | the wireframe language below | the shape of a screen |
| ` ```graph ` ` ```matrix ` ` ```stateMachine ` ` ```archDiff ` ` ```heatmap ` | one JSON object, the fields below | components, option comparisons, lifecycles, before/after architecture, concentration |
| ` ```sequence ` ` ```systemMap ` | native diagrams with selectable events or modules | execution order across owners; architecture at several levels of detail |
| ` ```html:<id> ` | a live sandboxed HTML page | a quick interactive table or form, no build step |
| ` ```tsx:<id> ` | a live React component | simulations, charts, explorers, interface prototypes |

A fence with any other language, including a bare ` ```tsx ` or ` ```html `, stays code. Use that for code examples.

## JSON visuals

One JSON object per fence. A block with bad JSON shows its error instead of the picture.

- `graph`: `{ "nodes": [{ "id", "label", "group"?, "tone"?, "note"? }], "edges": [{ "from", "to", "label"?, "dashed"? }] }`. `tone` is one of open, active, done, blocked, fog, warn, bad, added, removed, muted.
- `matrix`: `{ "rows": [..], "columns": [..], "cells": [[{ "value", "tone"?, "note"? }]] }`, one row of cells per row label. `tone` is good, bad or warn.
- `stateMachine`: `{ "states": [{ "id", "label", "initial"?, "final"?, "bad"? }], "transitions": [{ "from", "to", "event", "bad"? }] }`, exactly one initial state.
- `archDiff`: `{ "before": <graph>, "after": <graph>, "changed"?: [ids] }`. Nodes only in after read as added; only in before, as removed.
- `heatmap`: `{ "rows": [..], "columns": [..], "values": [[numbers]] }`, higher is hotter.

## Architecture exploration

Use `sequence` when the reader asks *who does what, and in what order?* Put actors in column order. Keep the steps short; select a step on the page to see its explanation and source. Use a separate trace for a branch, a retry path, or an old implementation. Time labels come from the author; row height does not encode elapsed time.

```sequence
{
  "participants": [{"id":"api","label":"API"},{"id":"worker","label":"Worker"}],
  "traces": [{"id":"write","label":"Write with approval","steps":[
    {"id":"open","kind":"call","from":"api","to":"worker","label":"Propose change"},
    {"id":"hold","kind":"wait","at":"worker","label":"Wait for approval","detail":"No write runs while this waits."},
    {"id":"finish","kind":"return","from":"worker","to":"api","label":"Return receipt"}
  ]}]
}
```

- Participants and traces can carry `detail`. Steps are in display order. `call`, `return`, `async`, and `retry` take `from`/`to`; `work`, `wait`, `failure`, and `commit` take `at`.
- A step can add `elapsed` (a display label such as `43.2 s`), `detail`, and `source: { "label": "Read the handler", "url": "https://…" }`. Source links must be absolute HTTPS URLs without credentials.

Use `systemMap` when the reader asks *which parts live inside this system, and where does it connect?* Put a few top-level boundaries first; the first is selected initially. Add modules beneath them using `parent` and connect the actual endpoints with verbs. A closed boundary groups its external connections; selecting a child shows that child's neighbors rather than all of its siblings' edges.

```systemMap
{
  "nodes": [
    {"id":"app","label":"Application"},
    {"id":"api","parent":"app","label":"API","detail":"Checks who may write."},
    {"id":"storage","label":"Storage"},
    {"id":"journal","parent":"storage","label":"Journal","record":"One receipt per accepted operation."}
  ],
  "edges": [{"from":"api","to":"journal","label":"Commits receipt"}]
}
```

`nodes` have unique IDs and may add `detail`, `record`, or an HTTPS `source` with the same shape as in `sequence`. `edges` refer to known module IDs and may add `detail`. Connections inside the selected boundary are available when you open the relevant child.

## Wireframes

One part per line; two spaces of indent nest a part in the one above. A line is a kind, then any of: a `"quoted label"`, flags, `key=value`, `#id`. Containers: `panel`, `header` (`flush`), `row`, `stack`, `card`, `box`, `grid` (`cols=2..6`). Content: `title`, `text` (`strong`), `button` (`primary`), `badge`, `disclosure`, `input`, `image` (`ratio=wide|square`), `fill`, `lines` (`n=`), `icon`, `divider`, `note`. Lists: `list`, `tabs`, `nav` (`vertical`, `active=2`) hold `- item` lines. `w=1..12` is a part's share of its row; `repeat=3` draws it three times.

## Live blocks

The `<id>` after the colon names the block: lowercase letters, digits and dashes, unique in the artifact. Keep it across revisions: saved values, pins and comments attach to it.

Each block runs in its own iframe with no network and no access to the page: it cannot fetch, load scripts or fonts, or reach the server. Put the data it needs inline. It sizes itself to its content, up to 1600px tall.

The sandbox defines the page's colors as CSS variables (`--panel`, `--panel2`, `--line`, `--ink`, `--dim`, `--faint`, `--amber`, `--amber-ink`, `--teal`, `--rose`, `--violet`, `--blue`, `--green`, `--crit`, `--sans`, `--mono`) and styles buttons and inputs to match. Use them so the block looks like part of the document; the background is dark.

### tsx

The default export is a React component; it renders into the block. A block can import only `react`, `react-dom/client` and `surface`. Write anything else inline: SVG for charts, plain functions for the math. The build fails on any other import, and its errors come back from `surface_artifact_write` with line numbers.

```tsx:hit-rate
import { useMemo } from "react";
import { sendToAgent, useBlockState } from "surface";

export default function HitRate() {
  const [size, setSize] = useBlockState("size", 256);
  const rate = useMemo(() => 1 - Math.exp(-size / 300), [size]);
  return (
    <div style={{ padding: 16, display: "grid", gap: 10 }}>
      <label>Cache size {size} <input type="range" min={64} max={2048} step={64} value={size} onChange={(e) => setSize(Number(e.target.value))} /></label>
      <p>Hit rate {Math.round(rate * 100)}%</p>
      <button onClick={() => sendToAgent("Size the cache at this point", { size })}>Use this size</button>
    </div>
  );
}
```

From `surface`:

- `useBlockState(key, initial)`: like `useState`, but the value is saved with the artifact, survives reloads and revisions, and reaches you with every message. Use it for every choice the user makes in the block; use plain `useState` for transient UI.
- `sendToAgent(text, data?)`: wakes you with `the <id> block sent: <text>` and the data. Call it only from a user's click, for a request the user is making ("Use this size", "Write up option B"). The page drops calls more frequent than one every two seconds.

### html

A self-contained page with inline `<style>` and `<script>`. The same bridge is on `window.surface`: `surface.state` (saved values), `surface.setState(key, value)`, `surface.send(text, data)`, and a `surface-state` event when saved values arrive.

### Limits

- Values and attached data are plain JSON, at most 16,000 characters each.
- An uncaught error shows in the block with a button that sends it to you.
- A revision that changes a block's source rebuilds and reloads it; its saved values carry over.
