// Every binding as a table to search and filter; a row opens its key.
import { useDeferredValue, useMemo } from "react";
import { cx } from "../../../../web/kit/cx.ts";
import { useHashState } from "../../../../web/kit/hooks/useHashState.ts";
import { Badge } from "../../../../web/kit/primitives/Badge.tsx";
import { chordLabel, fullChord, onPlatform, originLabel, PLATFORM_LABEL, PLATFORMS, toolOn, toolsDiffer, type CatalogIndex } from "../catalog.ts";
import css from "./BindingsView.module.css";
import { openKey } from "./nav.ts";

export function BindingsView({ index }: { index: CatalogIndex }) {
  const [query, setQuery] = useHashState("q", "");
  const [contextId, setContext] = useHashState("bctx", "");
  const [platform, setPlatform] = useHashState("bos", "");
  const [origin, setOrigin] = useHashState("borigin", "");
  const [showDead, setShowDead] = useHashState("dead", "1");
  const deferred = useDeferredValue(query);
  const os = PLATFORMS.find((p) => p === platform);
  const rows = useMemo(() => {
    const words = deferred.toLowerCase().split(/\s+/).filter(Boolean);
    return index.catalog.bindings.filter((b) => {
      const context = index.contexts.get(b.context);
      if ((contextId && b.context !== contextId) || (os && !onPlatform(b, os)) || (origin && (origin === "mine") !== (b.origin.kind === "mine")) || (showDead !== "1" && b.inactive)) {
        return false;
      }
      const text = `${fullChord(b, context)} ${b.action} ${context?.label ?? ""} ${toolOn(context, b.platforms[0]) ?? ""} ${b.emits ? chordLabel(b.emits) : ""}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [index, deferred, contextId, os, origin, showDead]);
  return (
    <div className={css.view}>
      <div className={css.filters}>
        <input className={css.search} placeholder="Search chords, actions, contexts…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select value={contextId} onChange={(e) => setContext(e.target.value)}>
          <option value="">All contexts</option>
          {index.catalog.contexts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <select value={platform} onChange={(e) => setPlatform(e.target.value)}>
          <option value="">Both platforms</option>
          {PLATFORMS.map((p) => (
            <option key={p} value={p}>
              {PLATFORM_LABEL[p]}
            </option>
          ))}
        </select>
        <select value={origin} onChange={(e) => setOrigin(e.target.value)}>
          <option value="">Any origin</option>
          <option value="mine">Yours</option>
          <option value="upstream">Upstream</option>
        </select>
        <label className={css.check}>
          <input type="checkbox" checked={showDead === "1"} onChange={(e) => setShowDead(e.target.checked ? "1" : "0")} /> Show bindings that are not live
        </label>
        <span className={css.count}>{`${rows.length} of ${index.catalog.bindings.length}`}</span>
      </div>
      <table className={css.table}>
        <thead>
          <tr>
            <th>Chord</th>
            <th>Context</th>
            <th>Does</th>
            <th>Sends</th>
            <th>Platforms</th>
            <th>Origin</th>
            <th>Source</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => {
            const context = index.contexts.get(b.context);
            return (
              <tr key={b.id} className={cx(b.inactive && css.dead)} onClick={() => openKey(b.context, b.key, b.mods, b.platforms[0])}>
                <td className={css.mono}>{fullChord(b, context)}</td>
                <td>
                  {context?.label ?? b.context}
                  {toolsDiffer(context) ? <div className={css.why}>{toolOn(context, b.platforms[0])}</div> : null}
                </td>
                <td>
                  {b.action}
                  {b.inactive ? <div className={css.why}>{`Not live: ${b.inactive}`}</div> : null}
                </td>
                <td className={css.mono}>{b.emits ? chordLabel(b.emits) : ""}</td>
                <td>{b.platforms.length === 2 ? "both" : PLATFORM_LABEL[b.platforms[0]]}</td>
                <td>
                  <Badge mini tone={b.origin.kind === "mine" ? "teal" : "violet"}>
                    {originLabel(b.origin)}
                  </Badge>
                </td>
                <td className={css.source}>{b.source ? `${b.source.path.split("/").pop()}:${b.source.line}` : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
