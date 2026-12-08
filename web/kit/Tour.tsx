// A guided tour: an overview, then each step's explanation and visual above its code.
import type { ReactNode } from "react";
import type { CodeRef } from "../../src/kit/code.ts";
import type { TourStep } from "../../src/kit/tour.ts";
import { cx } from "./cx.ts";
import { useCommands, useKeyboard } from "./keyboardContext.ts";
import { Markdown } from "./Markdown.tsx";
import { Button } from "./primitives/Button.tsx";
import css from "./Tour.module.css";
import { Visuals } from "./Visuals.tsx";

export interface TourProps {
  steps: readonly TourStep[];
  /** 0 is the overview; n is step n. */
  at: number;
  go(at: number): void;
  overview: ReactNode;
  /** One of the step's ranges, e.g. a focused diff. */
  renderRef(ref: CodeRef, index: number): ReactNode;
  /** Sits beside the code heading, e.g. a split/unified toggle. */
  codeTools?: ReactNode;
  /** What sits under the code, e.g. questions about the step. */
  extras?: ReactNode;
  /** Opens the step's code in the page's diff; unset when it is outside the diff. */
  openCode?: () => void;
}

const where = (s: TourStep) => [...new Set(s.refs.map((r) => r.path))].join(", ");

function Rail({ steps, at, go }: Pick<TourProps, "steps" | "at" | "go">) {
  return (
    <nav className={css.rail} aria-label="Walkthrough steps">
      <ol className={css.pills}>
        <li>
          <button type="button" className={cx(css.pill, at === 0 && css.on)} aria-current={at === 0 ? "step" : undefined} onClick={() => go(0)}>
            Overview
          </button>
        </li>
        {steps.map((s, i) => (
          <li key={s.id}>
            <button type="button" className={cx(css.pill, at === i + 1 && css.on, at > i + 1 && css.past)} aria-current={at === i + 1 ? "step" : undefined} title={`${s.title}\n${where(s)}`} onClick={() => go(i + 1)}>
              <span className={css.n}>{i + 1}</span>
              <span className={css.pillTitle}>{s.title}</span>
            </button>
          </li>
        ))}
      </ol>
      <span className={css.nav}>
        <Button disabled={at === 0} onClick={() => go(at - 1)}>
          ← Prev
        </Button>
        <Button disabled={at === steps.length} onClick={() => go(at + 1)}>
          Next →
        </Button>
      </span>
    </nav>
  );
}

function NextUp({ steps, at, go }: Pick<TourProps, "steps" | "at" | "go">) {
  const next = steps[at];
  if (!next) {
    return (
      <div className={css.next}>
        <span className={css.eyebrow}>End of the walkthrough</span>
        <Button onClick={() => go(0)}>Back to the overview</Button>
      </div>
    );
  }
  return (
    <div className={css.next}>
      <span className={css.eyebrow}>{at === 0 ? "Start the tour" : "Next"}</span>
      <Button kind="primary" onClick={() => go(at + 1)}>
        {at + 1}. {next.title} →
      </Button>
    </div>
  );
}

export function Tour({ steps, at, go, overview, renderRef, codeTools, extras, openCode }: TourProps) {
  const step = at > 0 ? steps[at - 1] : undefined;
  const keyboard = useKeyboard();
  const stops = [{ id: "overview", label: "Overview", detail: "" }, ...steps.map((s, i) => ({ id: s.id, label: `${i + 1}. ${s.title}`, detail: where(s) }))];
  useCommands([
    { id: "tour.next", label: "Next walkthrough step", keys: ["]s"], disabled: at >= steps.length ? "Last step" : undefined, run: () => go(at + 1) },
    { id: "tour.previous", label: "Previous walkthrough step", keys: ["[s"], disabled: at <= 0 ? "Overview" : undefined, run: () => go(at - 1) },
    { id: "tour.find", label: "Find a walkthrough step", keys: ["<leader>fs"], run: () => keyboard?.pick("Walkthrough steps", stops.map((stop, i) => ({ ...stop, run: () => go(i) }))) },
    { id: "tour.code", label: "Open step in diff", keys: ["gf"], disabled: openCode ? undefined : "Code is outside this diff", run: () => openCode?.() },
  ]);
  return (
    <div className={css.tour}>
      <Rail steps={steps} at={at} go={go} />
      {step ? (
        <article className={css.panel}>
          <span className={css.eyebrow}>
            Step {at} of {steps.length} · {where(step)}
          </span>
          <h2 className={css.title}>{step.title}</h2>
          <div className={css.prose}>
            <Markdown text={step.body} />
          </div>
          {step.visual ? <Visuals key={step.id} visuals={[step.visual]} /> : null}
          <div className={css.codeHead}>
            <h3>The code</h3>
            {codeTools}
          </div>
          {step.refs.map((ref, i) => (
            <div key={`${step.id}:${i}`}>{renderRef(ref, i)}</div>
          ))}
          <div className={css.extras}>{extras}</div>
          <NextUp steps={steps} at={at} go={go} />
        </article>
      ) : (
        <article className={css.panel}>
          {overview}
          <NextUp steps={steps} at={0} go={go} />
        </article>
      )}
    </div>
  );
}
