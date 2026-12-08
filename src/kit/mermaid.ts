// Parses the mermaid an agent tool call carries before the tool runs, so a syntax
// error returns to the agent as a tool error it can fix, not a broken diagram on the page.
import { Worker } from "node:worker_threads";
import { Type } from "typebox";
import { Value } from "typebox/value";
import type { Json } from "../host/decode.ts";

const FENCE = /```mermaid[^\n]*\n([\s\S]*?)```/g;

interface Found {
  where: string;
  source: string;
}

// Pi's loader maps "typebox" and "typebox/value" but not "typebox/guard", so values narrow through Value.Check.
const Text = Type.String();
const Record = Type.Record(Type.String(), Type.Unknown());
const MermaidVisual = Type.Object({ kind: Type.Literal("mermaid"), source: Type.String() });

function collect(value: Json, where: string, found: Found[]): void {
  if (Value.Check(Text, value)) {
    for (const match of value.matchAll(FENCE)) {
      found.push({ where: `${where} (mermaid fence)`, source: match[1] });
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => collect(item, `${where}[${i}]`, found));
    return;
  }
  if (!Value.Check(Record, value)) {
    return;
  }
  if (Value.Check(MermaidVisual, value)) {
    found.push({ where, source: value.source });
    return;
  }
  for (const [key, item] of Object.entries(value)) {
    // An edit's oldText quotes what it replaces, which may be the broken diagram being fixed.
    if (key !== "oldText") {
      collect(item, where ? `${where}.${key}` : key, found);
    }
  }
}

/** Mermaid's message cut to its first lines, plus the source line it names. */
function describe(message: string, source: string): string {
  const head = message.split("\n").slice(0, 3).join(" ");
  const line = /line (\d+)/.exec(message)?.[1];
  const text = line === undefined ? undefined : source.split("\n")[Number(line) - 1];
  return text === undefined ? head : `${head} (line ${line}: ${JSON.stringify(text.trim())})`;
}

let worker: Worker | undefined;
let nextId = 0;
const pending = new Map<number, (errors: (string | null)[] | undefined) => void>();

function parser(): Worker {
  if (!worker) {
    const started = new Worker(new URL("./mermaidWorker.ts", import.meta.url));
    started.on("message", ({ id, errors }: { id: number; errors: (string | null)[] }) => {
      pending.get(id)?.(errors);
      pending.delete(id);
      if (!pending.size) {
        started.unref();
      }
    });
    const fail = () => {
      worker = undefined;
      for (const settle of pending.values()) {
        settle(undefined);
      }
      pending.clear();
    };
    started.on("error", fail);
    started.on("exit", fail);
    worker = started;
  }
  return worker;
}

/** mermaid's message for each source, null when it parses, or undefined when the parser itself failed. */
async function parse(sources: string[]): Promise<(string | null)[] | undefined> {
  const id = nextId++;
  // Referenced only while a parse is pending, so an idle worker never keeps Pi running.
  const running = parser();
  running.ref();
  return new Promise((settle) => {
    pending.set(id, settle);
    running.postMessage({ id, sources });
  });
}

/**
 * One message per mermaid diagram in the tool call that mermaid cannot parse. When the
 * parser cannot run at all it reports nothing: the page still shows mermaid's error.
 */
export async function mermaidErrors(params: Json): Promise<string[]> {
  const found: Found[] = [];
  collect(params, "", found);
  if (!found.length) {
    return [];
  }
  const results = await parse(found.map((f) => f.source)).catch(() => undefined);
  return (results ?? []).flatMap((message, i) => (message === null ? [] : [`${found[i].where}: ${describe(message, found[i].source)}`]));
}
