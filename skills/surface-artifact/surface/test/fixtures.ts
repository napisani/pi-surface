// An artifact that exercises every kind of block: prose, a mermaid diagram,
// a JSON visual, a live TSX simulator and a live HTML table.

export const SIMULATOR = `import { useMemo } from "react";
import { sendToAgent, useBlockState } from "surface";

const SIZES = [64, 128, 256, 512, 1024];

/** Hit rate of an LRU cache over a Zipf-like workload, by the classic che approximation. */
function hitRate(size: number, skew: number, keys: number): number {
  const weights = Array.from({ length: keys }, (_, i) => 1 / Math.pow(i + 1, skew));
  const total = weights.reduce((a, b) => a + b, 0);
  const p = weights.map((w) => w / total);
  let lo = 0, hi = keys * 10;
  for (let i = 0; i < 40; i++) {
    const t = (lo + hi) / 2;
    const filled = p.reduce((s, q) => s + (1 - Math.exp(-q * t)), 0);
    if (filled < size) lo = t; else hi = t;
  }
  return p.reduce((s, q) => s + q * (1 - Math.exp(-q * lo)), 0);
}

export default function Simulator() {
  const [skew, setSkew] = useBlockState("skew", 0.9);
  const [keys, setKeys] = useBlockState("keys", 4000);
  const rates = useMemo(() => SIZES.map((size) => hitRate(size, skew, keys)), [skew, keys]);
  const w = 520, h = 180, pad = 28;
  const x = (i: number) => pad + (i * (w - pad * 2)) / (SIZES.length - 1);
  const y = (r: number) => h - pad - r * (h - pad * 2);
  return (
    <div style={{ padding: 16, display: "grid", gap: 12 }}>
      <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
        <label>Skew {skew.toFixed(2)} <input type="range" min={0.5} max={1.5} step={0.05} value={skew} onChange={(e) => setSkew(Number(e.target.value))} /></label>
        <label>Distinct keys {keys} <input type="range" min={500} max={20000} step={500} value={keys} onChange={(e) => setKeys(Number(e.target.value))} /></label>
      </div>
      <svg width={w} height={h} style={{ background: "var(--panel2)", borderRadius: 8 }}>
        <polyline fill="none" stroke="var(--amber-ink)" strokeWidth={2} points={rates.map((r, i) => x(i) + "," + y(r)).join(" ")} />
        {rates.map((r, i) => (
          <g key={i}>
            <circle cx={x(i)} cy={y(r)} r={4} fill="var(--amber)" />
            <text x={x(i)} y={y(r) - 10} fill="var(--ink)" fontSize={11} textAnchor="middle">{Math.round(r * 100)}%</text>
            <text x={x(i)} y={h - 8} fill="var(--faint)" fontSize={11} textAnchor="middle">{SIZES[i]}</text>
          </g>
        ))}
      </svg>
      <button onClick={() => sendToAgent("Use this workload for the sizing section", { skew, keys })}>Use this workload in the doc</button>
    </div>
  );
}`;

export const TABLE = `<style>
table{border-collapse:collapse;width:100%;font:13px var(--sans)}
td,th{padding:8px 12px;border-bottom:1px solid var(--line);text-align:left}
tr:hover td{background:var(--panel2)}
button{background:var(--panel2);color:var(--ink);border:1px solid var(--line);border-radius:6px;padding:3px 8px;cursor:pointer}
</style>
<table>
  <tr><th>Policy</th><th>Memory</th><th>Hit rate at 256</th><th></th></tr>
  <tr><td>LRU</td><td>1×</td><td>71%</td><td><button data-p="LRU">Pick</button></td></tr>
  <tr><td>LFU</td><td>1.4×</td><td>76%</td><td><button data-p="LFU">Pick</button></td></tr>
  <tr><td>TinyLFU</td><td>1.1×</td><td>79%</td><td><button data-p="TinyLFU">Pick</button></td></tr>
</table>
<script>
for (const b of document.querySelectorAll("button")) {
  b.onclick = () => { surface.setState("picked", b.dataset.p); surface.send("I picked " + b.dataset.p); };
}
</script>`;

export function cacheArtifact(): string {
  return [
    "# Cache sizing for the session store",
    "",
    "The session store misses too often under load. This explores how big the cache must be, and which eviction policy earns its memory.",
    "",
    "## How a read flows",
    "",
    "```mermaid",
    "sequenceDiagram",
    "  participant A as API",
    "  participant C as cache",
    "  participant S as session store",
    "  A->>C: get(session)",
    "  C-->>A: hit",
    "  A->>S: read on miss",
    "```",
    "",
    "## A miss, step by step",
    "",
    "```sequence",
    '{"participants":[{"id":"api","label":"API"},{"id":"cache","label":"Cache"},{"id":"store","label":"Database"}],"traces":[{"id":"miss","label":"Cache miss","steps":[{"id":"get","kind":"call","from":"api","to":"cache","label":"Look up session"},{"id":"miss","kind":"return","from":"cache","to":"api","label":"No cached value"},{"id":"read","kind":"call","from":"api","to":"store","label":"Read stored session"},{"id":"wait","kind":"wait","at":"store","label":"Wait for read slot","detail":"The API cannot reply before the database read."},{"id":"reply","kind":"return","from":"store","to":"api","label":"Return session"}]},{"id":"hit","label":"Cache hit","steps":[{"id":"get","kind":"call","from":"api","to":"cache","label":"Look up session"},{"id":"hit","kind":"return","from":"cache","to":"api","label":"Return cached session"}]}]}',
    "```",
    "",
    "## The cache boundary",
    "",
    "```systemMap",
    '{"nodes":[{"id":"runtime","label":"Session runtime","detail":"Session reads run here."},{"id":"handler","parent":"runtime","label":"Request handler"},{"id":"policy","parent":"runtime","label":"Cache policy"},{"id":"data","label":"Data services"},{"id":"cache","parent":"data","label":"Cache"},{"id":"store","parent":"data","label":"Database","record":"Authoritative session record."}],"edges":[{"from":"handler","to":"policy","label":"Checks freshness"},{"from":"policy","to":"cache","label":"Reads cached session"},{"from":"handler","to":"store","label":"Reads on a miss"}]}',
    "```",
    "",
    "## Hit rate by cache size",
    "",
    "Drag the sliders to match the workload. The curve is the che approximation for LRU over a Zipf-like key distribution.",
    "",
    "```tsx:simulator",
    SIMULATOR,
    "```",
    "",
    "## Eviction policies",
    "",
    "```html:policies",
    TABLE,
    "```",
    "",
    "## Open questions",
    "",
    "- How skewed is production traffic? The access logs would tell.",
    "- Does TinyLFU's admission filter hurt new sessions right after login?",
    "",
  ].join("\n");
}
