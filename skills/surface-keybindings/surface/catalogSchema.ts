// The catalog's schema, checked against whatever the extractor prints before
// anything reads it.
import { Type } from "typebox";

const Platform = Type.Union([Type.Literal("macos"), Type.Literal("linux")]);
const Mod = Type.Union([Type.Literal("Ctrl"), Type.Literal("Alt"), Type.Literal("Shift"), Type.Literal("Super")]);
const Chord = Type.Object({ key: Type.String(), mods: Type.Array(Mod) });

export const CatalogSchema = Type.Object({
  version: Type.Literal(1),
  generatedAt: Type.String(),
  contexts: Type.Array(
    Type.Object({
      id: Type.String({ minLength: 1 }),
      label: Type.String(),
      layer: Type.Number(),
      group: Type.String(),
      platforms: Type.Array(Platform),
      trigger: Type.Optional(Type.String()),
      prefix: Type.Optional(Type.String()),
      tools: Type.Array(Type.Object({ label: Type.String(), platforms: Type.Array(Platform) })),
      note: Type.Optional(Type.String()),
    }),
  ),
  bindings: Type.Array(
    Type.Object({
      id: Type.String({ minLength: 1 }),
      context: Type.String(),
      key: Type.String(),
      mods: Type.Array(Mod),
      action: Type.String(),
      actionId: Type.Optional(Type.String()),
      emits: Type.Optional(Chord),
      platforms: Type.Array(Platform),
      origin: Type.Union([Type.Object({ kind: Type.Literal("mine") }), Type.Object({ kind: Type.Literal("upstream"), name: Type.String(), version: Type.Optional(Type.String()) })]),
      inactive: Type.Optional(Type.String()),
      source: Type.Optional(Type.Object({ path: Type.String(), line: Type.Integer() })),
    }),
  ),
  upstreams: Type.Array(Type.Object({ id: Type.String(), label: Type.String(), version: Type.Optional(Type.String()) })),
});
