import { readFileSync } from "node:fs";

const source = new URL("keys.json", import.meta.url);
const keys = JSON.parse(readFileSync(source, "utf8"));
const platforms = ["macos", "linux"];

process.stdout.write(JSON.stringify({
  version: 1,
  generatedAt: new Date().toISOString(),
  contexts: [
    { id: "terminal", label: "Terminal", layer: 1, group: "Terminal", platforms, tools: [{ label: "Demo terminal", platforms }] },
  ],
  bindings: keys.map(({ id, key, mods, action }) => ({
    id, context: "terminal", key, mods, action, actionId: id, platforms, origin: { kind: "mine" },
  })),
  upstreams: [],
}));
