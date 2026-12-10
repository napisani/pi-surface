import { useMemo, useState } from "react";
import type { Sequence, SequenceStep } from "../../src/kit/architectureVisuals.ts";
import css from "./SequenceView.module.css";

const KIND_LABEL = {
  call: "Call",
  return: "Return",
  async: "Signal",
  retry: "Retry",
  work: "Work",
  wait: "Wait",
  failure: "Failure",
  commit: "Commit",
} satisfies Record<SequenceStep["kind"], string>;

/** Each row is one event, not a duration. The optional time label is evidence, not a layout input. */
export function SequenceView({ sequence }: { sequence: Sequence }) {
  const [traceId, setTraceId] = useState<string>();
  const [stepId, setStepId] = useState<string>();
  const trace = sequence.traces.find(({ id }) => id === traceId) ?? sequence.traces[0];
  const selected = trace?.steps.find(({ id }) => id === stepId);
  const lanes = useMemo(() => new Map(sequence.participants.map(({ id, label }, index) => [id, { index, label }])), [sequence.participants]);
  if (!trace) {
    return null;
  }
  const selectTrace = (id: string) => {
    setTraceId(id);
    setStepId(undefined);
  };
  return (
    <section className={css.view} aria-label="Execution sequence">
      <header className={css.header}>
        {sequence.traces.length > 1 ? (
          <div className={css.traces} role="group" aria-label="Traces">
            {sequence.traces.map((item) => (
              <button type="button" key={item.id} aria-pressed={trace.id === item.id} className={css.choice} onClick={() => selectTrace(item.id)}>
                {item.label}
              </button>
            ))}
          </div>
        ) : <strong>{trace.label}</strong>}
        {trace.detail ? <p className={css.intro}>{trace.detail}</p> : null}
      </header>
      <div className={css.viewport} tabIndex={0} role="region" aria-label="Sequence lanes; scroll sideways to see more actors">
        <div className={css.grid} style={{ minInlineSize: `${lanes.size * 7.5 + 6}rem`, gridTemplateColumns: `max-content repeat(${lanes.size}, minmax(7.5rem, 1fr))` }}>
          <div className={css.axis} aria-label="Read from top to bottom">↓ Time</div>
          {sequence.participants.map((participant, index) => (
            <div key={participant.id} className={css.participant} style={{ gridColumn: index + 2 }} title={participant.detail}>
              {participant.label}
            </div>
          ))}
          {sequence.participants.map(({ id }, index) => (
            <div key={id} className={css.lifeline} aria-hidden="true" style={{ gridColumn: index + 2, gridRow: `2 / ${trace.steps.length + 2}` }} />
          ))}
          {trace.steps.map((step, index) => {
            const from = lanes.get("at" in step ? step.at : step.from);
            const to = "to" in step ? lanes.get(step.to) : from;
            if (!from || !to) {
              return null;
            }
            const leftward = from.index > to.index;
            const span = Math.abs(from.index - to.index) + 1;
            const gridColumn = `${Math.min(from.index, to.index) + 2} / span ${span}`;
            const gridRow = index + 2;
            const isArrow = span > 1;
            const name = `${KIND_LABEL[step.kind]}: ${step.label}. ${from.label}${isArrow ? ` to ${to.label}` : ""}`;
            return (
              <div className={css.row} key={step.id}>
                <div className={css.ordinal} style={{ gridColumn: 1, gridRow }}>
                  {step.elapsed ?? String(index + 1).padStart(2, "0")}
                </div>
                <div className={css.event} style={{ gridColumn, gridRow }} data-kind={step.kind}>
                  {isArrow ? <div className={css.arrow} data-direction={leftward ? "left" : "right"} style={{ insetInline: `${50 / span}%` }} aria-hidden="true" /> : <i className={css.tick} aria-hidden="true" />}
                  <button type="button" aria-label={name} aria-pressed={step.id === selected?.id} className={css.step} onClick={() => setStepId(step.id === selected?.id ? undefined : step.id)}>
                    {step.kind === "call" || step.kind === "return" ? null : <span className={css.kind}>{KIND_LABEL[step.kind]}</span>}
                    <span>{step.label}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {selected ? (
        <aside className={css.detail} aria-label="Selected event" aria-live="polite">
          <strong>{selected.label}</strong>
          <span className={css.route}>{"at" in selected ? lanes.get(selected.at)?.label : `${lanes.get(selected.from)?.label} → ${lanes.get(selected.to)?.label}`}</span>
          {selected.detail ? <p>{selected.detail}</p> : null}
          {selected.source ? <a href={selected.source.url} target="_blank" rel="noreferrer">{selected.source.label}</a> : null}
        </aside>
      ) : null}
    </section>
  );
}
