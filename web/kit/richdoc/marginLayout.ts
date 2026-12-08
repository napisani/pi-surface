// Where each comment card sits in a document's margin. Pure, so the Node
// tests cover it.

export interface MarginItem {
  id: string;
  /** The passage's top, in the margin's coordinates. */
  anchor: number;
  height: number;
}

export const CARD_GAP = 8;

/**
 * Card tops by id. Each card sits level with its passage unless the card above
 * pushes it down. The focused card sits level with its passage and the cards
 * above it move up to make room, unless that would push them above the top.
 */
export function layoutMargin(items: readonly MarginItem[], focused?: string, gap = CARD_GAP): Map<string, number> {
  const sorted = items.map((item, order) => ({ ...item, order })).sort((a, b) => a.anchor - b.anchor || a.order - b.order);
  const tops = new Array<number>(sorted.length);
  const placeDown = (from: number, floor: number) => {
    let next = floor;
    for (let i = from; i < sorted.length; i++) {
      tops[i] = Math.max(sorted[i].anchor, next);
      next = tops[i] + sorted[i].height + gap;
    }
  };
  const f = sorted.findIndex((item) => item.id === focused);
  if (f < 0) {
    placeDown(0, 0);
  } else {
    tops[f] = Math.max(sorted[f].anchor, 0);
    let ceiling = tops[f] - gap;
    for (let i = f - 1; i >= 0; i--) {
      tops[i] = Math.min(sorted[i].anchor, ceiling - sorted[i].height);
      ceiling = tops[i] - gap;
    }
    if (f > 0 && tops[0] < 0) {
      placeDown(0, 0);
    } else {
      placeDown(f + 1, tops[f] + sorted[f].height + gap);
    }
  }
  return new Map(sorted.map((item, i) => [item.id, tops[i]]));
}

/** The height the margin needs so no card hangs below it. */
export function marginHeight(items: readonly MarginItem[], tops: ReadonlyMap<string, number>): number {
  return items.reduce((h, item) => Math.max(h, (tops.get(item.id) ?? 0) + item.height), 0);
}
