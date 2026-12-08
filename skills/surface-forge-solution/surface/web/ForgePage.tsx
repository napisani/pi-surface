// The forge page: one design decision at a time on Questions, the whole
// design on Overview, with drafts of the spec and RFC and their approval.
import { cx } from "../../../../web/kit/cx.ts";
import { useHashChoice } from "../../../../web/kit/hooks/useHashState.ts";
import { PageHeader, type HeaderTab } from "../../../../web/kit/PageHeader.tsx";
import { PageMain } from "../../../../web/kit/shell.tsx";
import { TabPanel } from "../../../../web/kit/TabPanel.tsx";
import { usePending } from "../../../../web/kit/store.ts";
import type { ForgeState } from "../state.ts";
import css from "./ForgePage.module.css";
import { useForge, usePost } from "./hooks.ts";
import { VIEWS, type View } from "./nav.ts";
import { OverviewView } from "./OverviewView.tsx";
import { QuestionsView } from "./QuestionsView.tsx";

const TABS: readonly HeaderTab<View>[] = [
  { id: "q", label: "Questions" },
  { id: "o", label: "Overview" },
];

const selectTitle = (s: ForgeState) => s.title;
const selectRound = (s: ForgeState) => s.round;
const selectRfc = (s: ForgeState) => s.rfcRequested;

export function ForgePage() {
  const post = usePost();
  const title = useForge(selectTitle);
  const round = useForge(selectRound);
  const rfc = useForge(selectRfc);
  const toggling = usePending("rfc");
  const existing = useForge((s) => s.existingSource);
  const [view, setView] = useHashChoice<View>("view", existing ? "o" : "q", existing ? ["o"] : VIEWS);
  return (
    <>
      <PageHeader
        brand="forge"
        title={
          <span className={css.crumb}>
            {existing ? title : `${title} · round ${round}`}
          </span>
        }
        actions={existing ? undefined : (
          <button
            type="button"
            className={cx(css.rfc, rfc && css.on)}
            title="Also write an RFC alongside the tech spec"
            disabled={toggling}
            onClick={() => void post({ type: "rfc", requested: !rfc }, "rfc")}
          >
            {rfc ? "✓ RFC requested" : "+ Also write RFC"}
          </button>
        )}
        tabs={existing ? TABS.filter((tab) => tab.id === "o") : TABS}
        tab={view}
        onTab={setView}
      />
      <PageMain className={css.main}>
        <TabPanel name="questions" visible={view === "q"}>
          <QuestionsView />
        </TabPanel>
        <TabPanel name="overview" visible={view === "o"}>
          <OverviewView />
        </TabPanel>
      </PageMain>
    </>
  );
}
