import type { Row } from "../state.ts";
import css from "./StackPageLinks.module.css";

export function StackPageLinks({ row }: { row: Row }) {
  if (!row.pages) {
    return null;
  }
  return (
    <div className={css.links} aria-live="polite">
      {(["review", "feedback"] as const).map((kind) => {
        const page = row.pages?.[kind];
        if (!page) {
          return null;
        }
        const label = kind === "review" ? "Review" : "Feedback";
        return page.url ? (
          <a
            key={kind}
            href={page.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${label} for PR #${row.number}`}
          >
            {label} ↗
          </a>
        ) : (
          <span key={kind}>Waiting for {kind} link…</span>
        );
      })}
    </div>
  );
}
