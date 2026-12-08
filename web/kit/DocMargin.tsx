// A document's comment margin: each card level with the passage it is about,
// a hairline from the passage's edge to its card, and the cards whose passage
// is gone listed below.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cx } from "./cx.ts";
import css from "./DocMargin.module.css";
import { layoutMargin, marginHeight, type MarginItem } from "./richdoc/marginLayout.ts";

/** The space between the document and its margin; connectors are drawn across it. */
export const MARGIN_GUTTER = 28;
const GUESS_HEIGHT = 72;
/** Where a connector meets its card, below the card's top. */
const CARD_DROP = 15;

export interface MarginCard {
  id: string;
  /** The passage's top in the margin's coordinates, or null when it is gone from the document. */
  anchor: number | null;
  /** Where the card's connector starts, from the body's top left; the focused card's reaches back to the passage. */
  reach?: { right: number; mid: number };
  content: ReactNode;
}

export interface DocMarginProps {
  cards: readonly MarginCard[];
  focused?: string;
  /** Floats at this height above the cards, e.g. the button that starts a comment on the selection. */
  overlay?: { top: number; content: ReactNode } | null;
  /** The document is too narrow for a margin: cards flow in a list below it. */
  stacked: boolean;
  label: string;
  children?: ReactNode;
}

/** A line from the passage (or the document's edge) across the gutter to the card; x is in the gutter's coordinates. */
function connector(a: number, top: number, from: number): string {
  const t = top + CARD_DROP;
  const mid = MARGIN_GUTTER / 2;
  return `M${from} ${a} L0 ${a} C${mid} ${a} ${mid} ${t} ${MARGIN_GUTTER} ${t}`;
}

export function DocMargin({ cards, focused, overlay, stacked, label, children }: DocMarginProps) {
  const aside = useRef<HTMLElement>(null);
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(new Map());
  const [observer] = useState(
    () =>
      new ResizeObserver((entries) => {
        setHeights((prev) => {
          let next: Map<string, number> | undefined;
          for (const entry of entries) {
            // SAFETY: only card slots, which carry data-card, are observed.
            const id = (entry.target as HTMLElement).dataset.card ?? "";
            const h = Math.ceil(entry.borderBoxSize[0]?.blockSize ?? entry.contentRect.height);
            if (prev.get(id) !== h) {
              next ??= new Map(prev);
              next.set(id, h);
            }
          }
          return next ?? prev;
        });
      }),
  );
  useEffect(() => () => observer.disconnect(), [observer]);
  const observe = useCallback(
    (el: HTMLElement | null) => {
      if (!el) {
        return undefined;
      }
      observer.observe(el);
      return () => observer.unobserve(el);
    },
    [observer],
  );
  const placed = useMemo(() => cards.filter((c): c is MarginCard & { anchor: number } => c.anchor !== null), [cards]);
  const items = useMemo<MarginItem[]>(() => placed.map((c) => ({ id: c.id, anchor: c.anchor, height: heights.get(c.id) ?? GUESS_HEIGHT })), [placed, heights]);
  const tops = useMemo(() => layoutMargin(items, focused), [items, focused]);
  const detached = cards.filter((c) => c.anchor === null);
  // Where the gutter starts, from the body's left; reaches are measured from
  // it. A resize re-measures passages and hands in new cards, so cards suffice.
  const [gutterLeft, setGutterLeft] = useState(0);
  useLayoutEffect(() => {
    const left = (aside.current?.offsetLeft ?? MARGIN_GUTTER) - MARGIN_GUTTER;
    setGutterLeft((prev) => (prev === left ? prev : left));
  }, [cards, stacked]);
  if (stacked) {
    return (
      <aside className={cx(css.margin, css.stacked)} aria-label={label}>
        {children}
        {[...placed].sort((a, b) => a.anchor - b.anchor).map((c) => (
          <div key={c.id}>{c.content}</div>
        ))}
        {detached.map((c) => (
          <div key={c.id}>{c.content}</div>
        ))}
      </aside>
    );
  }
  const height = Math.max(marginHeight(items, tops), (overlay?.top ?? 0) + 40);
  const reachOf = (c: MarginCard) => (c.id === focused && c.reach ? Math.min(0, c.reach.right - gutterLeft + 6) : 0);
  return (
    <aside ref={aside} className={css.margin} aria-label={label}>
      <div className={css.track} style={{ height }}>
        <svg className={css.links} style={{ left: -MARGIN_GUTTER }} width={MARGIN_GUTTER} height={height} aria-hidden="true">
          {placed.map((c) => (
            <path key={c.id} className={cx(css.link, c.id === focused && css.linkFocused)} d={connector(c.reach?.mid ?? c.anchor + CARD_DROP, tops.get(c.id) ?? c.anchor, reachOf(c))} />
          ))}
        </svg>
        {placed.map((c) => (
          <div key={c.id} ref={observe} data-card={c.id} className={cx(css.slot, c.id === focused && css.raised)} style={{ transform: `translateY(${tops.get(c.id) ?? c.anchor}px)` }}>
            {c.content}
          </div>
        ))}
        {overlay ? (
          <div className={css.overlay} style={{ top: overlay.top }}>
            {overlay.content}
          </div>
        ) : null}
      </div>
      {children}
      {detached.length ? (
        <section className={css.detached} aria-label="Comments whose passage is gone">
          {detached.map((c) => (
            <div key={c.id}>{c.content}</div>
          ))}
        </section>
      ) : null}
    </aside>
  );
}
