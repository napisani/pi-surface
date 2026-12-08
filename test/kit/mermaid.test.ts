import assert from "node:assert/strict";
import { test } from "node:test";
import { mermaidErrors } from "../../src/kit/mermaid.ts";

const step = (source: string) => ({ title: "t", visual: { kind: "mermaid", label: "Flow", source } });

test("a semicolon in a sequence message is reported with the field and the line it breaks", async () => {
  const broken = "sequenceDiagram\nparticipant U as User\nU->>L: Report status; check the file separately if asked";
  const errors = await mermaidErrors({ title: "Tour", steps: [step("flowchart LR\n  A --> B"), step(broken)] });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^steps\[1\]\.visual: Parse error on line 3/);
  assert.match(errors[0], /line 3: "U->>L: Report status; check the file separately if asked"/);
  assert.deepEqual(await mermaidErrors({ steps: [step(broken.replace(";", "#59;"))] }), []);
});

test("mermaid fences inside markdown are parsed too; other text is left alone", async () => {
  const markdown = "Intro\n\n```mermaid\nflowchart LR\n  A -->\n```\n\nNo diagram here: ```ts\nconst a = 1;\n```";
  const errors = await mermaidErrors({ markdown });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^markdown \(mermaid fence\): Parse error/);
  assert.deepEqual(await mermaidErrors({ text: "plain", n: 3, none: null }), []);
  const fix = { edits: [{ oldText: "```mermaid\nflowchart LR\n  A -->\n```", newText: "```mermaid\nflowchart LR\n  A --> B\n```" }] };
  assert.deepEqual(await mermaidErrors(fix), [], "an edit may quote the broken diagram it replaces");
});

test("labels that mermaid sanitizes while parsing do not count as errors", async () => {
  const labelled = "flowchart LR\n  A[token] --> B{==}\n  B -->|coerced| C[ok <b>now</b>]";
  assert.deepEqual(await mermaidErrors({ visual: { kind: "mermaid", label: "Flow", source: labelled } }), []);
});
