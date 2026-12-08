import type { DocAnchor } from "../../src/kit/docText.ts";

/** What a comment points at, short enough for a card. */
export function anchorLabel(anchor: DocAnchor): string {
  if (anchor.block) {
    return anchor.pin?.label ? `${anchor.block} · “${anchor.pin.label}”` : `the ${anchor.block} block`;
  }
  return anchor.quote.length > 140 ? `${anchor.quote.slice(0, 140)}…` : anchor.quote;
}
