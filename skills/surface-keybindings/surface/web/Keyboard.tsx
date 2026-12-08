import { memo, useMemo } from "react";
import { cx } from "../../../../web/kit/cx.ts";
import { modsKey, type CatalogIndex, type Mod, type Platform } from "../catalog.ts";
import css from "./Keyboard.module.css";
import { capText, keyTone, shown } from "./keyState.ts";
import { ROWS, type KeyCap } from "./layout.ts";

export interface KeyboardProps {
  index: CatalogIndex;
  context: string;
  platform: Platform;
  mods: readonly Mod[];
  selected: string;
  /** Keys with an unsent or open change request, by key name. */
  requested: ReadonlySet<string>;
  /** Keys the last refresh changed, by key name. */
  changed: ReadonlySet<string>;
  onSelect(key: string): void;
}

const MAC_CAP = new Map([["Super", "Cmd"], ["Alt", "Opt"]]);

function capLabel(cap: KeyCap, platform: Platform): string {
  return (platform === "macos" ? MAC_CAP.get(cap.label) : undefined) ?? cap.label;
}

/** The keyboard for one context, modifier combination and platform. */
export const Keyboard = memo(function Keyboard({ index, context, platform, mods, selected, requested, changed, onSelect }: KeyboardProps) {
  const duplicates = useMemo(() => index.duplicates(context, platform), [index, context, platform]);
  const combo = modsKey(mods);
  return (
    <div className={css.kb}>
      {ROWS.map((row, r) => (
        <div key={r} className={css.row}>
          {row.map((cap, c) => {
            const style = { flexGrow: cap.width ?? 1 };
            if (!cap.key) {
              return <div key={c} className={cx(css.cap, cap.label ? css.mod : css.gap)} style={style}>{capLabel(cap, platform)}</div>;
            }
            const key = cap.key;
            const all = index.onKey(context, key, platform);
            const here = all.filter((b) => modsKey(b.mods) === combo);
            const top = shown(here);
            const others = all.length - here.length;
            return (
              <button
                key={c}
                type="button"
                style={style}
                title={here.map((b) => `${b.action}${b.inactive ? ` (not live: ${b.inactive})` : ""}`).join("\n") || "Free"}
                className={cx(css.cap, css[keyTone(here, duplicates, index, platform)], key === selected && css.sel, changed.has(key) && css.changed)}
                onClick={() => onSelect(key)}
              >
                <span className={css.label}>
                  {capLabel(cap, platform)}
                  {others ? <span className={css.more} title={`${others} more with other modifiers`}>{`+${others}`}</span> : null}
                  {requested.has(key) ? <span className={css.req} title="Has a change request" /> : null}
                </span>
                <span className={css.action}>{top ? capText(top, index, platform) : ""}</span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
});
