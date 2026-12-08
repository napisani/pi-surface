// The walkthrough's first page: why the change exists, what it changes, the route, and what the route skips.
import { useMemo } from "react";
import type { PrFile } from "../../../src/kit/git.ts";
import type { Walkthrough } from "../../../src/kit/review/state.ts";
import { Markdown } from "../Markdown.tsx";
import { Visuals } from "../Visuals.tsx";
import css from "./TourOverview.module.css";
import { useNav } from "./nav.ts";

export interface TourOverviewProps {
  tour: Walkthrough;
  files: readonly PrFile[];
  go(at: number): void;
}

export function TourOverview({ tour, files, go }: TourOverviewProps) {
  const nav = useNav();
  const skipped = useMemo(() => {
    const covered = new Set(tour.steps.flatMap((s) => s.refs.map((r) => r.path)));
    return files.filter((f) => !covered.has(f.path));
  }, [tour.steps, files]);
  return (
    <>
      <span className={css.eyebrow}>Overview</span>
      <h2 className={css.title}>{tour.title ?? "Walkthrough"}</h2>
      {tour.summary ? (
        <div className={css.prose}>
          <Markdown text={tour.summary} />
        </div>
      ) : null}
      {tour.visual ? <Visuals visuals={[tour.visual]} /> : null}
      <h3>The route</h3>
      <ol className={css.route}>
        {tour.steps.map((s, i) => (
          <li key={s.id}>
            <button type="button" className={css.stop} onClick={() => go(i + 1)}>
              <span className={css.n}>{i + 1}</span>
              <b>{s.title}</b>
              <span className={css.where}>{[...new Set(s.refs.map((r) => r.path))].join(", ")}</span>
            </button>
          </li>
        ))}
      </ol>
      {skipped.length ? (
        <>
          <h3>Not in the tour ({skipped.length})</h3>
          <ul className={css.skipped}>
            {skipped.map((f) => (
              <li key={f.path}>
                <button type="button" className={css.file} title="Open in Files" onClick={() => nav.jumpTo({ path: f.path, side: f.status === "deleted" ? "LEFT" : "RIGHT", line: 1 })}>
                  {f.path}
                </button>
                <span className={css.where}>
                  {f.status} · +{f.additions} −{f.deletions}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
}
