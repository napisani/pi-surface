// The change requests, each with its thread, and what the last refresh moved.
import { useState } from "react";
import { Badge } from "../../../../web/kit/primitives/Badge.tsx";
import { ROUND_TONE } from "../../../../web/kit/primitives/badgeTones.ts";
import { Button } from "../../../../web/kit/primitives/Button.tsx";
import { EmptyState } from "../../../../web/kit/primitives/EmptyState.tsx";
import { LocationLink } from "../../../../web/kit/primitives/LocationLink.tsx";
import { Text } from "../../../../web/kit/primitives/Text.tsx";
import { RoundThread } from "../../../../web/kit/RoundThread.tsx";
import { ROUND_LABEL } from "../../../../web/kit/roundLabel.ts";
import { fullChord, PLATFORM_LABEL, type CatalogIndex } from "../catalog.ts";
import type { KeybindingsState, KeyRequest } from "../state.ts";
import { useKeybindings, usePost } from "./hooks.ts";
import { openKey } from "./nav.ts";
import css from "./RequestsView.module.css";

const selectRequests = (s: KeybindingsState) => s.requests;
const CHANGE_TONE = { added: "ok", removed: "err", changed: "warn" } as const;
const selectChanges = (s: KeybindingsState) => s.changes;

function RequestCard({ request: r, index }: { request: KeyRequest; index: CatalogIndex }) {
  const post = usePost();
  const [editing, setEditing] = useState(false);
  const context = index.contexts.get(r.anchor.context);
  return (
    <div className={css.card}>
      <div className={css.head}>
        <span className={css.id}>{r.id}</span>
        <LocationLink onClick={() => openKey(r.anchor.context, r.anchor.key, r.anchor.mods, r.anchor.platform)}>{fullChord(r.anchor, context, r.anchor.platform)}</LocationLink>
        <Text small tone="dim">{`${context?.label ?? r.anchor.context} · ${PLATFORM_LABEL[r.anchor.platform]}`}</Text>
        <Badge mini tone={ROUND_TONE[r.status]}>
          {ROUND_LABEL[r.status]}
        </Badge>
        {r.status === "pending" && !editing ? (
          <span className={css.tools}>
            <Button kind="ghost" size="small" onClick={() => setEditing(true)}>
              Edit
            </Button>
            <Button kind="ghost" size="small" onClick={() => void post({ type: "request.remove", requestId: r.id })}>
              Remove
            </Button>
          </span>
        ) : null}
      </div>
      <RoundThread
        work={r}
        editing={editing}
        onSave={async (text) => {
          const ok = await post({ type: "request.edit", requestId: r.id, text });
          if (ok) {
            setEditing(false);
          }
          return ok;
        }}
        onCancel={() => setEditing(false)}
        followKey={`follow:${r.id}`}
        onFollowUp={(text) => post({ type: "request.followUp", requestId: r.id, text }, `follow:${r.id}`)}
      />
    </div>
  );
}

export function RequestsView({ index }: { index: CatalogIndex }) {
  const requests = useKeybindings(selectRequests);
  const changes = useKeybindings(selectChanges);
  return (
    <div className={css.view}>
      {changes.length ? (
        <section>
          <h3>{`The last refresh changed ${changes.length} binding${changes.length === 1 ? "" : "s"}`}</h3>
          <table className={css.changes}>
            <tbody>
              {changes.map((c, i) => {
                const context = index.contexts.get(c.context);
                return (
                  <tr key={i} onClick={() => openKey(c.context, c.key, c.mods, c.platforms[0])}>
                    <td>
                      <Badge mini tone={CHANGE_TONE[c.kind]}>
                        {c.kind}
                      </Badge>
                    </td>
                    <td className={css.mono}>{fullChord(c, context)}</td>
                    <td>{context?.label ?? c.context}</td>
                    <td className={css.before}>{c.before ?? ""}</td>
                    <td>{c.after ?? ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ) : null}
      {requests.length ? (
        requests.map((r) => <RequestCard key={r.id} request={r} index={index} />)
      ) : (
        <EmptyState title="No requests yet">Pick a key on the Keyboard tab and say what it should do. Requests wait here until you press Send in the header.</EmptyState>
      )}
    </div>
  );
}
