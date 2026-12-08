import { setHashValues } from "../../../../web/kit/hooks/useHashState.ts";
import { Button } from "../../../../web/kit/primitives/Button.tsx";
import { Panel } from "../../../../web/kit/primitives/Panel.tsx";
import { ARTIFACT_KINDS, ARTIFACT_NAMES, type Plan } from "../state.ts";
import css from "./PlanAttention.module.css";

export function PlanAttention({ plan }: { plan: Plan }) {
  const reports = plan.reports.filter((report) => !report.acknowledged && (report.deviations.length || report.status === "blocked"));
  const docs = ARTIFACT_KINDS.filter((kind) => {
    const draft = plan.artifacts[kind];
    return draft?.final && !draft.writing && !draft.review;
  });
  const slicesReady = plan.slices.length > 0 && !plan.slicesApprovedAt;
  if (!reports.length && !docs.length && !slicesReady) {
    return null;
  }
  return (
    <Panel className={css.panel}>
      <h3>Needs your attention</h3>
      <ul>
        {reports.map((report) => (
          <li key={report.id}>
            <Button size="small" kind="ghost" onClick={() => setHashValues({ tab: "slices", focus: `report-${report.id}` })}>
              {report.sliceId}: {report.deviations.length ? "Review deviation" : "Review blocker"}
            </Button>
            <span>{report.deviations[0]?.text ?? report.note}</span>
          </li>
        ))}
        {slicesReady ? <li><Button size="small" kind="ghost" onClick={() => setHashValues({ tab: "slices", focus: "approve-slices" })}>Review slice breakdown</Button></li> : null}
        {docs.map((kind) => <li key={kind}><Button size="small" kind="ghost" onClick={() => setHashValues({ tab: "docs", focus: `draft-${kind}` })}>Review {ARTIFACT_NAMES[kind]}</Button></li>)}
      </ul>
    </Panel>
  );
}
