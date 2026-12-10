import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

const Id = Type.String({ minLength: 1, maxLength: 80 });
const Label = Type.String({ minLength: 1, maxLength: 120 });
const Detail = Type.Optional(Type.String({ maxLength: 800 }));
const Source = Type.Optional(Type.Object({ label: Label, url: Type.String({ maxLength: 800 }) }));
const Participant = Type.Object({ id: Id, label: Label, detail: Detail });
const commonStep = { id: Id, label: Label, elapsed: Type.Optional(Label), detail: Detail, source: Source };
const Step = Type.Union([
  Type.Object({ kind: Type.Union([Type.Literal("call"), Type.Literal("return"), Type.Literal("async"), Type.Literal("retry")]), from: Id, to: Id, ...commonStep }),
  Type.Object({ kind: Type.Union([Type.Literal("work"), Type.Literal("wait"), Type.Literal("failure"), Type.Literal("commit")]), at: Id, ...commonStep }),
]);
const Trace = Type.Object({ id: Id, label: Label, detail: Detail, steps: Type.Array(Step, { minItems: 1, maxItems: 40 }) });

export const Sequence = Type.Object({
  participants: Type.Array(Participant, { minItems: 1, maxItems: 8 }),
  traces: Type.Array(Trace, { minItems: 1, maxItems: 8 }),
});
export type Sequence = Static<typeof Sequence>;
export type SequenceStep = Static<typeof Step>;

const Module = Type.Object({ id: Id, label: Label, parent: Type.Optional(Id), detail: Detail, record: Detail, source: Source });
const Connection = Type.Object({ from: Id, to: Id, label: Label, detail: Detail });

export const SystemMap = Type.Object({
  nodes: Type.Array(Module, { minItems: 1, maxItems: 100 }),
  edges: Type.Array(Connection, { maxItems: 240 }),
});
export type SystemMap = Static<typeof SystemMap>;

function duplicate(items: ReadonlyArray<{ id: string }>): string | undefined {
  const seen = new Set<string>();
  for (const { id } of items) {
    if (seen.has(id)) {
      return id;
    }
    seen.add(id);
  }
  return undefined;
}

function sourceProblem(source?: { url: string }): string | undefined {
  if (!source) {
    return undefined;
  }
  try {
    const url = new URL(source.url);
    if (url.protocol === "https:" && !url.username && !url.password) {
      return undefined;
    }
  } catch {
    return "source URL must be an absolute HTTPS link";
  }
  return "source URL must be an absolute HTTPS link without credentials";
}

function sequenceProblem(sequence: Sequence): string | undefined {
  const repeated = duplicate(sequence.participants) ?? duplicate(sequence.traces);
  if (repeated !== undefined) {
    return `repeated participant or trace id: ${repeated}`;
  }
  const participants = new Set(sequence.participants.map(({ id }) => id));
  for (const trace of sequence.traces) {
    const repeatedStep = duplicate(trace.steps);
    if (repeatedStep !== undefined) {
      return `${trace.id}: repeated step id ${repeatedStep}`;
    }
    for (const step of trace.steps) {
      const endpoints = "at" in step ? [step.at] : [step.from, step.to];
      const unknown = endpoints.find((id) => !participants.has(id));
      const unsafe = sourceProblem(step.source);
      if (unknown !== undefined || unsafe) {
        return `${trace.id} / ${step.id}: ${unsafe ?? `unknown participant ${unknown}`}`;
      }
    }
  }
  return undefined;
}

function systemMapProblem(map: SystemMap): string | undefined {
  const repeated = duplicate(map.nodes);
  if (repeated !== undefined) {
    return `repeated module id: ${repeated}`;
  }
  const nodes = new Map(map.nodes.map((node) => [node.id, node]));
  for (const node of map.nodes) {
    const unsafe = sourceProblem(node.source);
    if (unsafe) {
      return `${node.id}: ${unsafe}`;
    }
    const seen = new Set([node.id]);
    for (let parent = node.parent; parent !== undefined; parent = nodes.get(parent)?.parent) {
      if (!nodes.has(parent)) {
        return `${node.id}: unknown parent ${parent}`;
      }
      if (seen.has(parent)) {
        return `${node.id}: containment cycle through ${parent}`;
      }
      seen.add(parent);
    }
  }
  const loose = map.edges.find((edge) => !nodes.has(edge.from) || !nodes.has(edge.to) || edge.from === edge.to);
  return loose ? `connection ${loose.from} → ${loose.to} needs two distinct known modules` : undefined;
}

type ArchitectureVisual = (Sequence & { kind: "sequence" }) | (SystemMap & { kind: "systemMap" });

export function architectureVisualProblem(visual: ArchitectureVisual): string | undefined {
  return visual.kind === "sequence" ? sequenceProblem(visual) : systemMapProblem(visual);
}

export function decodeArchitectureVisual(kind: ArchitectureVisual["kind"], json: string): ArchitectureVisual | { error: string } {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return { error: `${kind}: not valid JSON` };
  }
  if (kind === "sequence" && Value.Check(Sequence, value)) {
    const error = sequenceProblem(value);
    return error ? { error: `${kind}: ${error}` } : { ...value, kind };
  }
  if (kind === "systemMap" && Value.Check(SystemMap, value)) {
    const error = systemMapProblem(value);
    return error ? { error: `${kind}: ${error}` } : { ...value, kind };
  }
  const [problem] = Value.Errors(kind === "sequence" ? Sequence : SystemMap, value);
  return { error: `${kind}: ${problem?.instancePath || "input"} ${problem?.message ?? "is invalid"}` };
}
