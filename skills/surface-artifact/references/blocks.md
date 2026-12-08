# Blocks

Fenced blocks in an artifact render as pictures or as running views. Pick the plainest kind that answers the question; a picture the user already knows reads faster than an app.

| Fence | Draws | Use for |
|---|---|---|
| ` ```mermaid ` | mermaid source | flows, sequences, ER and state diagrams |
| ` ```wireframe ` | the wireframe language below | the shape of a screen |
| ` ```graph ` ` ```matrix ` ` ```stateMachine ` ` ```archDiff ` ` ```heatmap ` | one JSON object, the fields below | components, option comparisons, lifecycles, before/after architecture, concentration |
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
