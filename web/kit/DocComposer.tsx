// A new comment being written, in the margin beside the passage or block it
// is about.
import { useState } from "react";
import type { DocAction } from "../../src/kit/docActions.ts";
import type { DocAnchor } from "../../src/kit/docText.ts";
import { type DocRef } from "./DocCommentCard.tsx";
import { anchorLabel } from "./anchorLabel.ts";
import css from "./DocComposer.module.css";
import { Button } from "./primitives/Button.tsx";
import { createSurfaceHooks, usePending } from "./store.ts";

const { usePost } = createSurfaceHooks<unknown, DocAction>();

export function DocComposer({ anchor, doc, onDone }: { anchor: DocAnchor; doc: DocRef; onDone(): void }) {
  const post = usePost();
  const [text, setText] = useState("");
  const busy = usePending("doc-comment");
  const send = async () => {
    if (text.trim() && (await post({ type: "doc.comment", docKind: doc.kind, docId: doc.id, anchor, text }, "doc-comment"))) {
      onDone();
    }
  };
  return (
    <div className={css.composer}>
      <blockquote className={css.quote}>{anchorLabel(anchor)}</blockquote>
      <textarea
        autoFocus
        rows={3}
        aria-label="Comment"
        placeholder={anchor.block ? "What should change in this block?" : "What should change here?"}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            void send();
          } else if (e.key === "Escape") {
            onDone();
          }
        }}
      />
      <div className={css.row}>
        <span className={css.keys}>⌘↵ to add</span>
        <Button size="small" kind="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button size="small" kind="primary" disabled={busy || !text.trim()} onClick={() => void send()}>
          Add comment
        </Button>
      </div>
    </div>
  );
}
