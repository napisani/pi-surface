// The box pinned to the bottom of the page for asking the agent to change the
// artifact, or asking it something, without anchoring to a passage.
import { Button } from "../../../../web/kit/primitives/Button.tsx";
import { useDraft, usePending } from "../../../../web/kit/store.ts";
import css from "./AskBar.module.css";
import { usePost } from "./hooks.ts";

export function AskBar({ slug, waiting }: { slug: string; waiting: boolean }) {
  const post = usePost();
  const key = `ask:${slug}`;
  const [text, setText] = useDraft(key);
  const busy = usePending(key);
  const send = async () => {
    const trimmed = text.trim();
    if (trimmed && !busy && (await post({ type: "ask", slug, text: trimmed }, key))) {
      setText("");
    }
  };
  return (
    <div className={css.dock}>
      <div className={css.column}>
      <div className={css.bar}>
        <textarea
          rows={Math.min(6, Math.max(1, text.split("\n").length))}
          aria-label="Ask the agent"
          placeholder={waiting ? "The agent is working; add to what you asked…" : "Ask for a change, or ask about the artifact…"}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <Button kind="primary" disabled={busy || !text.trim()} onClick={() => void send()}>
          Send
        </Button>
      </div>
      </div>
    </div>
  );
}
