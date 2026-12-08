// The keybinding catalog a project's extractor prints, and the lookups the
// page and the agent messages share. No Node imports: the page bundles it.

export type Platform = "macos" | "linux";
export const PLATFORMS: readonly Platform[] = ["macos", "linux"];
export const PLATFORM_LABEL = { macos: "macOS", linux: "Linux" } satisfies Record<Platform, string>;

export type Mod = "Ctrl" | "Alt" | "Shift" | "Super";
export const MODS: readonly Mod[] = ["Ctrl", "Alt", "Shift", "Super"];

export interface Chord {
  key: string;
  mods: Mod[];
}

export interface Context {
  id: string;
  label: string;
  /** Contexts with a lower layer see a keypress first. */
  layer: number;
  group: string;
  platforms: Platform[];
  trigger?: string;
  /** Written before each chord in the context, e.g. "Tab+Q". */
  prefix?: string;
  /** What serves the context's purpose on each platform, e.g. OmniWM on macOS. */
  tools: { label: string; platforms: Platform[] }[];
  note?: string;
}

export type Origin = { kind: "mine" } | { kind: "upstream"; name: string; version?: string };

export interface Binding {
  id: string;
  context: string;
  key: string;
  mods: Mod[];
  action: string;
  actionId?: string;
  /** The chord this binding sends on to the contexts below it. */
  emits?: Chord;
  platforms: Platform[];
  origin: Origin;
  /** Why the binding is not live, when it is not. */
  inactive?: string;
  source?: { path: string; line: number };
}

export interface Upstream {
  id: string;
  label: string;
  version?: string;
}

export interface Catalog {
  version: 1;
  generatedAt: string;
  contexts: Context[];
  bindings: Binding[];
  upstreams: Upstream[];
}

const MAC_MOD = { Ctrl: "Ctrl", Alt: "Opt", Shift: "Shift", Super: "Cmd" } satisfies Record<Mod, string>;

/** Modifiers in the platform's own words: Cmd and Opt on macOS. */
export function modLabel(mod: Mod, platform?: Platform): string {
  return platform === "macos" ? MAC_MOD[mod] : mod;
}

export function chordLabel(c: Chord, platform?: Platform): string {
  return [...c.mods.map((m) => modLabel(m, platform)), c.key].join("+");
}

export const modsKey = (mods: readonly Mod[]) => mods.join("+");

/** The chord as typed from outside its context, e.g. "Tab+Q+H" or "Prefix H". */
export function fullChord(b: Chord, context: Context | undefined, platform?: Platform): string {
  const chord = chordLabel(b, platform);
  if (!context?.prefix) {
    return chord;
  }
  return context.prefix === "Prefix" ? `Prefix ${chord}` : `${context.prefix}+${chord}`;
}

/** The tool that serves a context on one platform, e.g. "OmniWM". */
export function toolOn(context: Context | undefined, platform: Platform): string | undefined {
  return context?.tools.find((t) => t.platforms.includes(platform))?.label;
}

/** True when the platforms use different tools for the context's purpose. */
export const toolsDiffer = (context: Context | undefined) => (context?.tools.length ?? 0) > 1;

export const sameChord = (a: Chord, b: Chord) => a.key === b.key && modsKey(a.mods) === modsKey(b.mods);

export const onPlatform = (b: { platforms: readonly Platform[] }, platform: Platform) => b.platforms.includes(platform);

export const originLabel = (o: Origin) => (o.kind === "mine" ? "mine" : `${o.name}${o.version ? ` ${o.version}` : ""}`);

/** Lookups over one catalog, built once per catalog revision. */
export class CatalogIndex {
  readonly catalog: Catalog;
  readonly contexts: Map<string, Context>;
  readonly byContext: Map<string, Binding[]>;
  readonly byId: Map<string, Binding>;
  readonly byAction: Map<string, Binding[]>;

  constructor(catalog: Catalog) {
    this.catalog = catalog;
    this.contexts = new Map(catalog.contexts.map((c) => [c.id, c]));
    this.byId = new Map(catalog.bindings.map((b) => [b.id, b]));
    this.byContext = new Map();
    this.byAction = new Map();
    for (const b of catalog.bindings) {
      if (b.actionId) {
        this.byAction.set(b.actionId, [...(this.byAction.get(b.actionId) ?? []), b]);
      }
      const list = this.byContext.get(b.context) ?? [];
      list.push(b);
      this.byContext.set(b.context, list);
    }
  }

  /** Bindings on one key in a context and platform, every modifier combination. */
  onKey(context: string, key: string, platform: Platform): Binding[] {
    return (this.byContext.get(context) ?? []).filter((b) => b.key === key && onPlatform(b, platform));
  }

  at(context: string, chord: Chord, platform: Platform): Binding[] {
    return (this.byContext.get(context) ?? []).filter((b) => sameChord(b, chord) && onPlatform(b, platform));
  }

  /**
   * Where a chord sent from `layer` lands: the live bindings for it in each
   * later context on the platform, nearest first.
   */
  receivers(chord: Chord, layer: number, platform: Platform): Binding[] {
    return this.catalog.contexts
      .filter((c) => c.layer > layer && c.platforms.includes(platform))
      .toSorted((a, b) => a.layer - b.layer)
      .flatMap((c) => this.at(c.id, chord, platform).filter((b) => !b.inactive));
  }

  /** Live bindings in earlier contexts that send this chord on, e.g. Tab+1 sending Super+1. */
  senders(chord: Chord, layer: number, platform: Platform): Binding[] {
    return this.catalog.bindings.filter((b) => b.emits && !b.inactive && sameChord(b.emits, chord) && onPlatform(b, platform) && (this.contexts.get(b.context)?.layer ?? 0) < layer);
  }

  /** Live bindings for the same actions on a platform, in any context. */
  sameAction(bindings: readonly Binding[], platform: Platform): Binding[] {
    const ids = new Set(bindings.flatMap((b) => (b.actionId ? [b.actionId] : [])));
    return [...ids].flatMap((id) => this.byAction.get(id) ?? []).filter((b) => !b.inactive && onPlatform(b, platform));
  }

  /** Live bindings that share a chord in one context and platform, which only one of can win. */
  duplicates(context: string, platform: Platform): Set<string> {
    const seen = new Map<string, Binding[]>();
    for (const b of this.byContext.get(context) ?? []) {
      if (b.inactive || !onPlatform(b, platform)) {
        continue;
      }
      const k = `${modsKey(b.mods)}|${b.key}`;
      seen.set(k, [...(seen.get(k) ?? []), b]);
    }
    return new Set([...seen.values()].filter((list) => list.length > 1).flatMap((list) => list.map((b) => b.id)));
  }
}
