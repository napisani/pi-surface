// How a key reads on the keyboard: what is bound there and the one line of
// text that fits on its cap.
import { chordLabel, type Binding, type CatalogIndex, type Platform } from "../catalog.ts";

export type KeyTone = "free" | "open" | "mine" | "upstream" | "inactive" | "conflict";

/** A binding that only forwards a chord, without an action of its own. */
const forwards = (b: Binding) => !b.actionId && b.emits !== undefined;

/**
 * The tone of a key from its bindings: a clash wins, then yours, then the
 * upstream's. A key that forwards a chord nothing later binds is open: free in
 * practice, though something is in the way.
 */
export function keyTone(bindings: readonly Binding[], duplicates: ReadonlySet<string>, index: CatalogIndex, platform: Platform): KeyTone {
  const live = bindings.filter((b) => !b.inactive);
  if (!bindings.length) {
    return "free";
  }
  if (live.some((b) => duplicates.has(b.id))) {
    return "conflict";
  }
  if (!live.length) {
    return "inactive";
  }
  const layer = index.contexts.get(live[0].context)?.layer ?? 0;
  if (live.every((b) => forwards(b) && !index.receivers(b.emits!, layer, platform).length)) {
    return "open";
  }
  return live.some((b) => b.origin.kind === "mine") ? "mine" : "upstream";
}

/**
 * The text for a binding's cap. A binding that only forwards a chord shows
 * what the chord does where it lands, which says more than the forwarding.
 */
export function capText(b: Binding, index: CatalogIndex, platform: Platform): string {
  if (b.actionId || !b.emits) {
    return b.action;
  }
  const layer = index.contexts.get(b.context)?.layer ?? 0;
  const lands = index.receivers(b.emits, layer, platform)[0];
  return lands ? lands.action : `→ ${chordLabel(b.emits, platform)}`;
}

/** The binding a cap shows: the live one, preferring yours. */
export function shown(bindings: readonly Binding[]): Binding | undefined {
  const live = bindings.filter((b) => !b.inactive);
  return live.find((b) => b.origin.kind === "mine") ?? live[0] ?? bindings[0];
}
