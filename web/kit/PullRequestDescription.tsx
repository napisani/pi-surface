import { Markdown } from "./Markdown.tsx";
import css from "./PullRequestDescription.module.css";

export function PullRequestDescription({ body, label = "Description" }: { body: string | undefined; label?: string }) {
  return body?.trim() ? (
    <details className={css.body}>
      <summary>{label}</summary>
      <Markdown text={body} />
    </details>
  ) : null;
}
