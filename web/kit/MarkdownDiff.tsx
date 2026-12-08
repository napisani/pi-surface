import { parseDiffFromFile } from "@pierre/diffs";
import { FileDiff } from "@pierre/diffs/react";
import { useMemo } from "react";
import { THEME } from "./diffTheme.ts";
import css from "./MarkdownDiff.module.css";

const OPTIONS = { theme: THEME, themeType: "dark", diffStyle: "unified", overflow: "wrap", disableFileHeader: true } as const;

export function MarkdownDiff({ before, after, label }: { before: string; after: string; label: string }) {
  const file = useMemo(() => before === after ? undefined : parseDiffFromFile(
    { name: "document.md", contents: before },
    { name: "document.md", contents: after },
  ), [before, after]);
  return (
    <section className={css.diff} aria-label={label}>
      <h4>{label}</h4>
      {file ? <FileDiff fileDiff={file} options={OPTIONS} /> : <p>No Markdown changes.</p>}
    </section>
  );
}
