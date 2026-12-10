// The header's Review PR button: approve, request changes or comment on the PR as a whole.
import { useLayoutEffect, useRef, useState } from "react";
import type { PrVerdict, ReviewEvent, ReviewPr, ReviewState } from "../../../src/kit/review/state.ts";
import { Badge, type Tone } from "../primitives/Badge.tsx";
import { Button } from "../primitives/Button.tsx";
import { Spinner } from "../primitives/Spinner.tsx";
import { useDraft, usePending } from "../store.ts";
import { usePost, useReview } from "./hooks.ts";
import css from "./PrVerdictControl.module.css";

const EVENTS: readonly { id: ReviewEvent; label: string; hint: string }[] = [
  { id: "COMMENT", label: "Comment", hint: "General feedback without a verdict." },
  { id: "APPROVE", label: "Approve", hint: "Ready to merge as it is." },
  { id: "REQUEST_CHANGES", label: "Request changes", hint: "Must change before it merges." },
];
const DONE = {
  APPROVE: { label: "Approved", tone: "ok" },
  REQUEST_CHANGES: { label: "Changes requested", tone: "warn" },
  COMMENT: { label: "Reviewed", tone: "info" },
} satisfies Record<ReviewEvent, { label: string; tone: Tone }>;

const selectPr = (s: ReviewState) => s.pr;
const selectVerdicts = (s: ReviewState) => s.verdicts;

interface VerdictFormProps {
  pr: ReviewPr;
  own: boolean;
  failed?: PrVerdict;
  initialEvent: ReviewEvent;
  close(): void;
}

function VerdictForm({ pr, own, failed, initialEvent, close }: VerdictFormProps) {
  const post = usePost();
  const submitting = usePending("verdict");
  const [chosen, setEvent] = useState<ReviewEvent>(initialEvent);
  const [body, setBody] = useDraft("pr-verdict");
  const event = own ? "COMMENT" : chosen;
  const events = own ? EVENTS.filter((e) => e.id === "COMMENT") : EVENTS;
  const needsBody = event !== "APPROVE" && !body.trim();
  const submit = async () => {
    if (await post({ type: "pr.review", event, body }, "verdict")) {
      setBody("");
      close();
    }
  };
  return (
    <form className={css.form} method="dialog" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <h2 className={css.title}>
        Review #{pr.number} · {pr.title}
      </h2>
      <p className={css.sub}>
        Posts to GitHub as you, at commit <code>{pr.headSha.slice(0, 8)}</code>
        {pr.remoteHeadSha ? `; the PR has moved on to ${pr.remoteHeadSha.slice(0, 8)}` : ""}. Line comments still post on their own.
      </p>
      {own ? <p className={css.sub}>This is your PR, so GitHub accepts a comment but not an approval or a change request.</p> : null}
      {failed ? <p className={css.error}>The last attempt failed: {failed.error}</p> : null}
      <textarea aria-label="Review comment" rows={6} placeholder={event === "APPROVE" ? "Optional comment" : "Say what you found"} value={body} onChange={(e) => setBody(e.target.value)} />
      <fieldset className={css.events}>
        {events.map((option) => (
          <label key={option.id} className={css.event}>
            <input type="radio" name="event" value={option.id} checked={event === option.id} onChange={() => setEvent(option.id)} />
            <span>
              <b>{option.label}</b>
              <span className={css.hint}>{option.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className={css.actions}>
        <Button onClick={close}>Cancel</Button>
        <Button kind="primary" type="submit" disabled={submitting || needsBody} title={needsBody ? "GitHub needs a comment for this verdict" : undefined}>
          Submit review
        </Button>
      </div>
    </form>
  );
}

function LastVerdict({ verdict }: { verdict?: PrVerdict }) {
  if (verdict?.status === "posting") {
    return (
      <span className={css.status}>
        <Spinner /> Submitting review…
      </span>
    );
  }
  if (verdict?.status === "posted") {
    return (
      <a href={verdict.url} target="_blank" rel="noreferrer" title="Open the review on GitHub">
        <Badge tone={DONE[verdict.event].tone}>{DONE[verdict.event].label}</Badge>
      </a>
    );
  }
  return null;
}

/** `own` marks the signed-in user's own PR, which GitHub lets them comment on but not approve or block. */
export function PrVerdictControl({ own = false }: { own?: boolean }) {
  const pr = useReview(selectPr);
  const verdicts = useReview(selectVerdicts);
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [body, setBody] = useDraft("pr-verdict");
  useLayoutEffect(() => {
    const modal = dialog.current;
    if (open && modal && !modal.open) {
      modal.showModal();
    } else if (!open && modal?.open) {
      modal.close();
    }
  }, [open]);
  // A running host can serve a newer page bundle before it supports PR verdicts.
  if (!pr || !verdicts) {
    return null;
  }
  const last = verdicts.at(-1);
  const failed = last?.status === "failed" ? last : undefined;
  const show = () => {
    if (failed && !body.trim()) {
      setBody(failed.body);
    }
    setOpen(true);
  };
  return (
    <>
      <LastVerdict verdict={last} />
      <Button kind={failed ? "plain" : "ghost"} title={failed ? `The last review failed: ${failed.error ?? ""}` : "Approve, request changes or comment on the PR"} disabled={last?.status === "posting"} onClick={show}>
        {failed ? "Review failed · retry" : "Review PR"}
      </Button>
      <dialog ref={dialog} className={css.dialog} aria-label="Review the pull request" onCancel={(e) => { e.preventDefault(); setOpen(false); }}>
        {open ? <VerdictForm pr={pr} own={own} failed={failed} initialEvent={failed?.event ?? "APPROVE"} close={() => setOpen(false)} /> : null}
      </dialog>
    </>
  );
}
