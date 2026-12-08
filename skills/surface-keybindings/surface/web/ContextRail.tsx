import { memo, useMemo } from "react";
import { cx } from "../../../../web/kit/cx.ts";
import { onPlatform, toolOn, toolsDiffer, type CatalogIndex, type Platform } from "../catalog.ts";
import css from "./ContextRail.module.css";

/** Every context, grouped as the catalog lists them, with its live binding count. */
export const ContextRail = memo(function ContextRail({ index, selected, platform, onSelect }: { index: CatalogIndex; selected: string; platform: Platform; onSelect(id: string): void }) {
  const groups = useMemo(() => {
    const out = new Map<string, typeof index.catalog.contexts>();
    for (const c of index.catalog.contexts) {
      out.set(c.group, [...(out.get(c.group) ?? []), c]);
    }
    return [...out];
  }, [index]);
  return (
    <nav className={css.rail}>
      {groups.map(([group, contexts]) => (
        <div key={group} className={css.group}>
          <h4>{group}</h4>
          {contexts.map((c) => {
            const count = (index.byContext.get(c.id) ?? []).filter((b) => !b.inactive && onPlatform(b, platform)).length;
            return (
              <button key={c.id} type="button" className={cx(css.item, c.id === selected && css.on, !c.platforms.includes(platform) && css.off)} onClick={() => onSelect(c.id)}>
                <span className={css.name}>{c.label}</span>
                <span className={css.count}>{count || ""}</span>
                {c.trigger ? <span className={css.trigger}>{c.trigger}</span> : null}
                {toolsDiffer(c) ? <span className={css.trigger}>{toolOn(c, platform) ?? "nothing on this platform"}</span> : null}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
});
