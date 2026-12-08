// The keybindings page: every binding as a keyboard per context, as a table,
// what upstream projects offer, and the change requests sent to the agent.
import { useHashChoice } from "../../../../web/kit/hooks/useHashState.ts";
import { PageHeader, type HeaderTab } from "../../../../web/kit/PageHeader.tsx";
import { tabCount } from "../../../../web/kit/tabCount.ts";
import { Banner } from "../../../../web/kit/primitives/Banner.tsx";
import { Button } from "../../../../web/kit/primitives/Button.tsx";
import { SendControl } from "../../../../web/kit/SendControl.tsx";
import { PageMain } from "../../../../web/kit/shell.tsx";
import { TabPanel } from "../../../../web/kit/TabPanel.tsx";
import { usePending } from "../../../../web/kit/store.ts";
import type { KeybindingsState } from "../state.ts";
import { BindingsView } from "./BindingsView.tsx";
import { useKeybindings, usePost } from "./hooks.ts";
import css from "./KeybindingsPage.module.css";
import { KeyboardView } from "./KeyboardView.tsx";
import { VIEWS, type View } from "./nav.ts";
import { RequestsView } from "./RequestsView.tsx";
import { UpstreamView } from "./UpstreamView.tsx";
import { useCatalog } from "./useCatalog.ts";

const selectCatalog = (s: KeybindingsState) => s.catalog;
const selectError = (s: KeybindingsState) => s.loadError;
const selectRound = (s: KeybindingsState) => s.round;
const selectPending = (s: KeybindingsState) => s.requests.filter((r) => r.status === "pending").length;
const selectSent = (s: KeybindingsState) => s.requests.some((r) => r.status === "sent");
const selectOpenProposals = (s: KeybindingsState) => s.proposals.filter((p) => p.status === "open").length;
const selectAnswered = (s: KeybindingsState) => s.requests.filter((r) => r.status === "needs-input").length;

function Actions() {
  const post = usePost();
  const pending = useKeybindings(selectPending);
  const sent = useKeybindings(selectSent);
  const round = useKeybindings(selectRound);
  const refreshing = usePending("refresh");
  return (
    <>
      <Button kind="ghost" size="small" disabled={refreshing} title="Re-run the extractor" onClick={() => void post({ type: "refresh" }, "refresh")}>
        {refreshing ? "Refreshing…" : "Refresh"}
      </Button>
      <SendControl
        pending={pending}
        sent={sent}
        round={round + (sent ? 0 : 1)}
        noun={["request", "requests"]}
        working="Agent is applying round"
        onSend={() => void post({ type: "requests.send" }, "send")}
        onRecall={() => void post({ type: "requests.recall" })}
      />
    </>
  );
}

export function KeybindingsPage() {
  const catalog = useKeybindings(selectCatalog);
  const loadError = useKeybindings(selectError);
  const openProposals = useKeybindings(selectOpenProposals);
  const pending = useKeybindings(selectPending);
  const answered = useKeybindings(selectAnswered);
  const { index, error } = useCatalog();
  const [view, setView] = useHashChoice<View>("view", "k", VIEWS);
  const tabs: readonly HeaderTab<View>[] = [
    { id: "k", label: "Keyboard" },
    { id: "b", label: "Bindings", count: catalog ? String(catalog.bindings) : "" },
    { id: "u", label: "Upstream", count: tabCount(openProposals) },
    { id: "r", label: "Requests", count: tabCount(pending + answered) },
  ];
  const title = catalog ? <span className={css.crumb}>{`${catalog.contexts} contexts · generated ${new Date(catalog.generatedAt).toLocaleString()}`}</span> : null;
  return (
    <>
      <PageHeader brand="keybindings" title={title} actions={<Actions />} tabs={tabs} tab={view} onTab={setView} />
      <PageMain className={css.main}>
        {loadError ? <Banner tone="err">{`The last refresh failed, so this is the previous catalog: ${loadError}`}</Banner> : null}
        {error ? <Banner tone="err">{`Could not load the catalog: ${error}`}</Banner> : null}
        {index ? (
          <>
            <TabPanel name="keyboard" visible={view === "k"}>
              <KeyboardView index={index} />
            </TabPanel>
            <TabPanel name="bindings" visible={view === "b"}>
              <BindingsView index={index} />
            </TabPanel>
            <TabPanel name="upstream" visible={view === "u"}>
              <UpstreamView index={index} />
            </TabPanel>
            <TabPanel name="requests" visible={view === "r"}>
              <RequestsView index={index} />
            </TabPanel>
          </>
        ) : null}
      </PageMain>
    </>
  );
}
