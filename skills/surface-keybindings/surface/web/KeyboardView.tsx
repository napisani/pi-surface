// One context at a time as a keyboard: pick the platform and a modifier
// combination, then a key to see and change what it does.
import { useCallback, useMemo } from "react";
import { cx } from "../../../../web/kit/cx.ts";
import { useHashChoice, useHashState } from "../../../../web/kit/hooks/useHashState.ts";
import { Segmented } from "../../../../web/kit/primitives/Segmented.tsx";
import { Text } from "../../../../web/kit/primitives/Text.tsx";
import { chordLabel, modLabel, MODS, modsKey, onPlatform, PLATFORM_LABEL, PLATFORMS, toolOn, toolsDiffer, type CatalogIndex, type Context, type Mod, type Platform } from "../catalog.ts";
import type { KeybindingsState } from "../state.ts";
import { ContextRail } from "./ContextRail.tsx";
import { useKeybindings } from "./hooks.ts";
import { Keyboard } from "./Keyboard.tsx";
import css from "./KeyboardView.module.css";
import { KeyDetail } from "./KeyDetail.tsx";
import { capText } from "./keyState.ts";
import { PLACED } from "./layout.ts";

const PLATFORM_OPTIONS = PLATFORMS.map((p) => ({ id: p, label: PLATFORM_LABEL[p] }));
const selectRequests = (s: KeybindingsState) => s.requests;
const selectChanges = (s: KeybindingsState) => s.changes;

/** "OmniWM on macOS (Hyprland (Omarchy) on Linux)" for a purpose served by a different tool per platform. */
function toolLine(context: Context, platform: Platform): string | undefined {
  if (!toolsDiffer(context)) {
    return undefined;
  }
  const others = PLATFORMS.filter((p) => p !== platform && context.platforms.includes(p)).map((p) => `${toolOn(context, p)} on ${PLATFORM_LABEL[p]}`);
  return `${toolOn(context, platform)} on ${PLATFORM_LABEL[platform]}${others.length ? ` (${others.join(", ")})` : ""}`;
}

function parseMods(text: string): Mod[] {
  return MODS.filter((m) => text.split("+").includes(m));
}

const LEGEND = { mine: "yours", upstream: "upstream default", open: "forwards to nothing", inactive: "not live", conflict: "bound twice", free: "free" } as const;

function Legend() {
  return (
    <div className={css.legend}>
      {(["mine", "upstream", "open", "inactive", "conflict", "free"] as const).map((tone) => (
        <span key={tone} className={css.swatchRow}>
          <span className={cx(css.swatch, css[tone])} />
          {LEGEND[tone]}
        </span>
      ))}
      <span className={css.swatchRow}>
        <span className={cx(css.swatch, css.changed)} />
        changed by the last refresh
      </span>
    </div>
  );
}

export function KeyboardView({ index }: { index: CatalogIndex }) {
  const first = index.catalog.contexts[0]?.id ?? "";
  const [contextId, setContext] = useHashState("ctx", first);
  const [os, setOs] = useHashChoice<Platform>("os", "macos", PLATFORMS);
  const [modsText, setModsText] = useHashState("mods", "");
  const [selected, setSelected] = useHashState("key", "");
  const requests = useKeybindings(selectRequests);
  const changes = useKeybindings(selectChanges);
  const context = index.contexts.get(contextId) ?? index.catalog.contexts[0];
  const platform = context && !context.platforms.includes(os) ? context.platforms[0] : os;
  const mods = useMemo(() => parseMods(modsText), [modsText]);
  const setMods = useCallback((next: readonly Mod[]) => setModsText(modsKey(next)), [setModsText]);

  const combos = useMemo(() => {
    const counts = new Map<string, number>([["", 0]]);
    for (const b of index.byContext.get(context?.id ?? "") ?? []) {
      if (onPlatform(b, platform)) {
        counts.set(modsKey(b.mods), (counts.get(modsKey(b.mods)) ?? 0) + 1);
      }
    }
    return [...counts].toSorted(([a], [b]) => a.split("+").filter(Boolean).length - b.split("+").filter(Boolean).length || a.localeCompare(b));
  }, [index, context, platform]);

  const combo = modsKey(mods);
  const requested = useMemo(
    () => new Set(requests.filter((r) => r.status !== "done" && r.status !== "declined" && r.anchor.context === context?.id && r.anchor.platform === platform && modsKey(r.anchor.mods) === combo).map((r) => r.anchor.key)),
    [requests, context, platform, combo],
  );
  const changed = useMemo(() => new Set(changes.filter((c) => c.context === context?.id && c.platforms.includes(platform) && modsKey(c.mods) === combo).map((c) => c.key)), [changes, context, platform, combo]);
  const unplaced = useMemo(() => (index.byContext.get(context?.id ?? "") ?? []).filter((b) => onPlatform(b, platform) && !PLACED.has(b.key)), [index, context, platform]);

  const selectContext = useCallback(
    (id: string) => {
      setContext(id);
      setModsText("");
    },
    [setContext, setModsText],
  );
  if (!context) {
    return null;
  }
  return (
    <div className={css.layout}>
      <ContextRail index={index} selected={context.id} platform={platform} onSelect={selectContext} />
      <div className={css.center}>
        <div className={css.toolbar}>
          <Segmented options={PLATFORM_OPTIONS} value={platform} onChange={setOs} />
          <div className={css.combos}>
            {combos.map(([key, count]) => (
              <button key={key} type="button" className={cx(css.combo, key === combo && css.on)} onClick={() => setModsText(key)}>
                {key ? parseMods(key).map((m) => modLabel(m, platform)).join("+") : "No modifier"}
                <span className={css.count}>{count || ""}</span>
              </button>
            ))}
          </div>
        </div>
        <div className={css.contextHead}>
          <h2>{context.label}</h2>
          <Text tone="dim">{[context.trigger, toolLine(context, platform), context.platforms.length === 1 ? `${PLATFORM_LABEL[context.platforms[0]]} only` : undefined, context.note].filter(Boolean).join(" · ")}</Text>
        </div>
        <Keyboard index={index} context={context.id} platform={platform} mods={mods} selected={selected} requested={requested} changed={changed} onSelect={setSelected} />
        <Legend />
        {unplaced.length ? (
          <div className={css.unplaced}>
            <h4>Keys not on the drawing</h4>
            {unplaced.map((b) => (
              <button
                key={b.id}
                type="button"
                className={css.unplacedRow}
                onClick={() => {
                  setMods(b.mods);
                  setSelected(b.key);
                }}
              >
                <span className={css.mono}>{chordLabel(b, platform)}</span>
                <span>{capText(b, index, platform)}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <KeyDetail index={index} context={context.id} platform={platform} mods={mods} keyName={selected} onMods={setMods} />
    </div>
  );
}
