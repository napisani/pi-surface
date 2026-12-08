// The selected key: what it does in this context, where a forwarded chord
// lands, what it does on the other platform, and asking for a change.
import { memo, useMemo } from "react";
import { Badge } from "../../../../web/kit/primitives/Badge.tsx";
import { AskRow } from "../../../../web/kit/primitives/AskRow.tsx";
import { EmptyState } from "../../../../web/kit/primitives/EmptyState.tsx";
import { Section } from "../../../../web/kit/primitives/Section.tsx";
import { Text } from "../../../../web/kit/primitives/Text.tsx";
import { ROUND_LABEL } from "../../../../web/kit/roundLabel.ts";
import { ROUND_TONE } from "../../../../web/kit/primitives/badgeTones.ts";
import { chordLabel, fullChord, modsKey, PLATFORM_LABEL, PLATFORMS, originLabel, toolOn, toolsDiffer, type Binding, type CatalogIndex, type Mod, type Platform } from "../catalog.ts";
import type { KeybindingsState } from "../state.ts";
import { useKeybindings, usePost } from "./hooks.ts";
import css from "./KeyDetail.module.css";

const selectRequests = (s: KeybindingsState) => s.requests;

function BindingRow({ binding: b, index, platform, depth }: { binding: Binding; index: CatalogIndex; platform: Platform; depth: number }) {
  const context = index.contexts.get(b.context);
  const lands = b.emits && depth < 2 ? index.receivers(b.emits, context?.layer ?? 0, platform) : [];
  return (
    <div className={css.binding}>
      <div className={css.head}>
        <b className={b.inactive ? css.dead : undefined}>{b.action}</b>
        <Badge mini tone={b.origin.kind === "mine" ? "teal" : "violet"}>
          {originLabel(b.origin)}
        </Badge>
        {b.inactive ? (
          <Badge mini tone="muted" title={b.inactive}>
            not live
          </Badge>
        ) : null}
      </div>
      {b.inactive ? <Text small tone="faint">{b.inactive}</Text> : null}
      {depth > 0 ? <Text small tone="dim">{`${context?.label ?? b.context}${toolsDiffer(context) ? ` (${toolOn(context, platform)})` : ""} · ${fullChord(b, context, platform)}`}</Text> : null}
      {b.source ? (
        <Text small mono tone="faint">
          {`${b.source.path}:${b.source.line}`}
        </Text>
      ) : null}
      {b.emits ? (
        <div className={css.emits}>
          <Text small tone="dim">{`Sends ${chordLabel(b.emits, platform)}`}</Text>
          {lands.length ? (
            lands.map((r) => <BindingRow key={r.id} binding={r} index={index} platform={platform} depth={depth + 1} />)
          ) : (
            <Text small tone="faint">
              Nothing later in the stack binds it, so the focused app gets it.
            </Text>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** A binding in another context or platform, named the way it is typed there. */
function ElsewhereRow({ binding: b, index, platform }: { binding: Binding; index: CatalogIndex; platform: Platform }) {
  const context = index.contexts.get(b.context);
  return (
    <div className={css.elsewhere}>
      <span className={css.mono}>{fullChord(b, context, platform)}</span>
      <Text small tone="dim">{`${context?.label ?? b.context}${toolsDiffer(context) ? ` (${toolOn(context, platform)})` : ""}`}</Text>
    </div>
  );
}

export interface KeyDetailProps {
  index: CatalogIndex;
  context: string;
  platform: Platform;
  mods: readonly Mod[];
  keyName: string;
  onMods(mods: readonly Mod[]): void;
}

export const KeyDetail = memo(function KeyDetail({ index, context: contextId, platform, mods, keyName, onMods }: KeyDetailProps) {
  const post = usePost();
  const requests = useKeybindings(selectRequests);
  const context = index.contexts.get(contextId);
  const chord = useMemo(() => ({ key: keyName, mods: [...mods] }), [keyName, mods]);
  if (!keyName || !context) {
    return (
      <aside className={css.detail}>
        <EmptyState small title="Pick a key">
          See what it does here, where it goes next, and ask for a change.
        </EmptyState>
      </aside>
    );
  }
  const here = index.at(contextId, chord, platform);
  const otherMods = index.onKey(contextId, keyName, platform).filter((b) => modsKey(b.mods) !== modsKey(mods));
  const elsewhere = PLATFORMS.filter((p) => p !== platform && context.platforms.includes(p)).map((p) => ({ p, bindings: index.at(contextId, chord, p) }));
  // A purpose served by different tools matches the other platform by action, not chord.
  const byAction = toolsDiffer(context);
  const senders = index.senders(chord, context.layer, platform);
  const onKey = requests.filter((r) => r.anchor.context === contextId && r.anchor.key === keyName && modsKey(r.anchor.mods) === modsKey(mods) && r.anchor.platform === platform);
  const name = fullChord(chord, context, platform);
  return (
    <aside className={css.detail}>
      <div className={css.title}>
        <span className={css.chord}>{name}</span>
        <Text small tone="dim">{`${context.label}${toolsDiffer(context) ? ` (${toolOn(context, platform)})` : ""} · ${PLATFORM_LABEL[platform]}`}</Text>
      </div>
      <Section title="Does">
        {here.length ? here.map((b) => <BindingRow key={b.id} binding={b} index={index} platform={platform} depth={0} />) : <Text tone="faint">Free</Text>}
      </Section>
      {senders.length ? (
        <Section title="Reached from">
          {senders.map((b) => (
            <ElsewhereRow key={b.id} binding={b} index={index} platform={platform} />
          ))}
        </Section>
      ) : null}
      {byAction ? (
        elsewhere.map(({ p }) => {
          const same = index.sameAction(here, p);
          return (
            <Section key={p} title={`Same action on ${PLATFORM_LABEL[p]}`}>
              {same.length ? same.map((b) => <ElsewhereRow key={b.id} binding={b} index={index} platform={p} />) : <Text tone="faint">{here.some((b) => b.actionId) ? "Not bound" : `No shared action to match on ${toolOn(context, p) ?? PLATFORM_LABEL[p]}`}</Text>}
            </Section>
          );
        })
      ) : (
        elsewhere.map(({ p, bindings }) => (
          <Section key={p} title={`On ${PLATFORM_LABEL[p]}`}>
            {bindings.length ? bindings.map((b) => <div key={b.id}>{b.action}</div>) : <Text tone="faint">Free</Text>}
          </Section>
        ))
      )}
      {otherMods.length ? (
        <Section title="Same key, other modifiers">
          <div className={css.chips}>
            {otherMods.map((b) => (
              <button key={b.id} type="button" className={css.chip} onClick={() => onMods(b.mods)} title={b.action}>
                <span className={css.mono}>{chordLabel(b, platform)}</span> {b.action}
              </button>
            ))}
          </div>
        </Section>
      ) : null}
      <Section title="Change it">
        {onKey.map((r) => (
          <div key={r.id} className={css.request}>
            <Badge mini tone={ROUND_TONE[r.status]}>{`${r.id} · ${ROUND_LABEL[r.status]}`}</Badge> {r.messages.at(-1)?.text}
          </div>
        ))}
        <AskRow
          placeholder={`What should ${name} do?`}
          pendingKey={`request:${contextId}:${name}`}
          label="Add request"
          onSend={(text) => post({ type: "request.add", anchor: { context: contextId, key: keyName, mods: [...mods], platform }, text }, `request:${contextId}:${name}`)}
        />
      </Section>
    </aside>
  );
});
