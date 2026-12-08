// One comment in a document's margin: the passage or block it points at, the
// conversation with the agent, and a reply box once the agent has answered.
import type { DocComment } from "../../src/kit/docComments.ts";
import type { DocAction } from "../../src/kit/docActions.ts";
import { cx } from "./cx.ts";
import css from "./DocCommentCard.module.css";
import { Markdown } from "./Markdown.tsx";
import { AskRow } from "./primitives/AskRow.tsx";
import { Working } from "./primitives/Working.tsx";
import { ROUND_LABEL } from "./roundLabel.ts";
import { createSurfaceHooks } from "./store.ts";
import { anchorLabel } from "./anchorLabel.ts";

const { usePost } = createSurfaceHooks<unknown, DocAction>();

export interface DocRef {
  kind: string;
  id: string;
  label: string;
}

const STATUS_CLASS = { pending: css.pending, sent: css.sent, done: css.done, declined: css.declined, "needs-input": css.input } satisfies Record<DocComment["status"], string>;


export interface DocCommentCardProps {
  comment: DocComment;
  doc: DocRef;
  focused: boolean;
  /** Its passage is gone from the document. */
  detached?: boolean;
  onFocus(): void;
}

export function DocCommentCard({ comment: c, doc, focused, detached = false, onFocus }: DocCommentCardProps) {
  const post = usePost();
  const settled = c.status === "done" || c.status === "declined";
  const answered = settled || c.status === "needs-input";
  const last = c.messages.at(-1);
  const key = `doc-follow:${c.id}`;
  const head = (
    <div className={css.head}>
      <b className={css.id}>{c.id}</b>
      <span className={cx(css.status, STATUS_CLASS[c.status])}>{ROUND_LABEL[c.status]}</span>
      {c.status === "pending" && c.messages.length === 1 ? (
        <button
          type="button"
          className={css.x}
          title="Delete this comment"
          aria-label={`Delete ${c.id}`}
          onClick={(e) => {
            e.stopPropagation();
            void post({ type: "doc.comment.delete", docKind: doc.kind, docId: doc.id, commentId: c.id });
          }}
        >
          ×
        </button>
      ) : null}
    </div>
  );
  if (settled && !focused) {
    return (
      <button type="button" className={cx(css.card, css.folded)} onClick={onFocus} title="Show the conversation">
        {head}
        <span className={css.gist}>{last?.text}</span>
      </button>
    );
  }
  return (
    <div className={cx(css.card, focused && css.focused, detached && css.detached)} onClick={onFocus}>
      {head}
      <blockquote className={cx(css.quote, c.anchor.block && css.block)}>{detached ? `No longer in the text: ${anchorLabel(c.anchor)}` : anchorLabel(c.anchor)}</blockquote>
      <ol className={css.thread}>
        {c.messages.map((m, i) => (
          <li key={`${m.at}:${i}`} className={css[m.role]}>
            <span className={css.who}>{m.role === "user" ? "You" : "Agent"}</span>
            <Markdown text={m.text} />
          </li>
        ))}
      </ol>
      {c.status === "sent" ? <Working>The agent is revising…</Working> : null}
      {answered ? <AskRow placeholder={c.status === "needs-input" ? "Answer the agent" : "Reply"} label="Reply" pendingKey={key} onSend={(text) => post({ type: "doc.comment.followUp", docKind: doc.kind, docId: doc.id, commentId: c.id, text }, key)} /> : null}
    </div>
  );
}
