// What upstream projects bind that might be worth adopting: ask the agent to
// compare, then accept, decline or defer each proposal and send them at once.
import { useState } from "react";
import { cx } from "../../../../web/kit/cx.ts";
import { Badge } from "../../../../web/kit/primitives/Badge.tsx";
import { Button } from "../../../../web/kit/primitives/Button.tsx";
import { EmptyState } from "../../../../web/kit/primitives/EmptyState.tsx";
import { Text } from "../../../../web/kit/primitives/Text.tsx";
import { usePending } from "../../../../web/kit/store.ts";
import type { CatalogIndex, Upstream } from "../catalog.ts";
import type { KeybindingsState, Proposal, Verdict } from "../state.ts";
import { useKeybindings, usePost } from "./hooks.ts";
import css from "./UpstreamView.module.css";

const selectProposals = (s: KeybindingsState) => s.proposals;
const selectSent = (s: KeybindingsState) => s.proposalsSent;

const STATUS_TONE = { open: "amber", accepted: "ok", declined: "muted", deferred: "info" } as const;

function ProposalCard({ proposal: p }: { proposal: Proposal }) {
  const post = usePost();
  const [note, setNote] = useState(p.note ?? "");
  const key = `decide:${p.id}`;
  const busy = usePending(key);
  const decide = (verdict: Verdict) => void post({ type: "proposal.decide", proposalId: p.id, verdict, note: note.trim() }, key);
  return (
    <div className={cx(css.card, css[p.status])}>
      <div className={css.head}>
        <span className={css.id}>{p.id}</span>
        <b>{p.title}</b>
        <Badge mini tone={STATUS_TONE[p.status]}>
          {p.status}
        </Badge>
        <Text small tone="faint">{`recommended: ${p.recommended}`}</Text>
      </div>
      <div className={css.compare}>
        <div>
          <h4>{p.upstream}</h4>
          <div className={css.chord}>{p.chord}</div>
          <div>{p.upstreamAction}</div>
        </div>
        <div>
          <h4>Yours today</h4>
          <div>{p.yours}</div>
        </div>
        <div>
          <h4>Accepting</h4>
          <div>{p.suggestion}</div>
        </div>
      </div>
      {p.status === "open" ? (
        <div className={css.decide}>
          <input placeholder="Optional note, kept in the decision log…" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button disabled={busy} onClick={() => decide("defer")}>
            Defer
          </Button>
          <Button disabled={busy} kind={p.recommended === "decline" ? "primary" : "plain"} onClick={() => decide("decline")}>
            Decline
          </Button>
          <Button disabled={busy} kind={p.recommended === "accept" ? "primary" : "plain"} onClick={() => decide("accept")}>
            Accept
          </Button>
        </div>
      ) : (
        <div className={css.decide}>
          {p.note ? <Text small tone="dim">{`Note: ${p.note}`}</Text> : null}
          <Button kind="ghost" size="small" onClick={() => void post({ type: "proposal.reopen", proposalId: p.id })}>
            Change decision
          </Button>
        </div>
      )}
    </div>
  );
}

function progress(open: number, sent: boolean): string {
  if (open) {
    return `${open} left to decide`;
  }
  return sent ? "Decisions sent" : "All decided";
}

/** Asks the agent to compare; the focus is optional, unlike a question. */
function CompareRow({ upstream }: { upstream: Upstream }) {
  const post = usePost();
  const [note, setNote] = useState("");
  const key = `compare:${upstream.id}`;
  const busy = usePending(key);
  const compare = async () => {
    if (await post({ type: "upstream.compare", upstream: upstream.id, note: note.trim() }, key)) {
      setNote("");
    }
  };
  return (
    <div className={css.decide}>
      <input placeholder="Optional focus, e.g. “only window management” or “the new 4.6 release”" value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && void compare()} />
      <Button kind="primary" disabled={busy} onClick={() => void compare()}>
        {`Compare with ${upstream.label}`}
      </Button>
    </div>
  );
}

export function UpstreamView({ index }: { index: CatalogIndex }) {
  const post = usePost();
  const proposals = useKeybindings(selectProposals);
  const sent = useKeybindings(selectSent);
  const sending = usePending("proposals.send");
  const open = proposals.filter((p) => p.status === "open").length;
  return (
    <div className={css.view}>
      <div className={css.upstreams}>
        {index.catalog.upstreams.length ? (
          index.catalog.upstreams.map((u) => (
            <div key={u.id} className={css.upstream}>
              <div>
                <b>{u.label}</b> <Text tone="dim">{u.version ?? ""}</Text>
              </div>
              <Text small tone="dim">{`${index.catalog.bindings.filter((b) => b.origin.kind === "upstream" && b.origin.name === u.id).length} bindings in the catalog`}</Text>
              <CompareRow upstream={u} />
            </div>
          ))
        ) : (
          <EmptyState small title="No upstream in the catalog">
            The extractor lists the upstream projects it read, such as an Omarchy checkout.
          </EmptyState>
        )}
      </div>
      {proposals.length ? (
        <>
          <div className={css.bar}>
            <Text tone="dim">{progress(open, sent)}</Text>
            <Button kind="primary" disabled={Boolean(open) || sent || sending} onClick={() => void post({ type: "proposals.send" }, "proposals.send")}>
              Send decisions
            </Button>
          </div>
          {proposals.map((p) => (
            <ProposalCard key={p.id} proposal={p} />
          ))}
        </>
      ) : (
        <EmptyState title="No proposals yet">Ask for a comparison above; the agent posts what is worth adopting here.</EmptyState>
      )}
    </div>
  );
}
