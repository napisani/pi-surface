// The PR feedback page: Feedback, Changes, Commits and Replies tabs.
import { useMemo } from "react";
import { useCommands } from "../../../../web/kit/keyboardContext.ts";
import { useHashChoice } from "../../../../web/kit/hooks/useHashState.ts";
import { PageHeader, type HeaderTab } from "../../../../web/kit/PageHeader.tsx";
import { tabCount } from "../../../../web/kit/tabCount.ts";
import { PageTitle } from "../../../../web/kit/PageTitle.tsx";
import { PullRequestDescription } from "../../../../web/kit/PullRequestDescription.tsx";
import { PullRequestTitle } from "../../../../web/kit/PullRequestTitle.tsx";
import { RefreshButton } from "../../../../web/kit/RefreshButton.tsx";
import { TabPanel } from "../../../../web/kit/TabPanel.tsx";
import { Banner } from "../../../../web/kit/primitives/Banner.tsx";
import { Text } from "../../../../web/kit/primitives/Text.tsx";
import { PageMain } from "../../../../web/kit/shell.tsx";
import { usePending } from "../../../../web/kit/store.ts";
import type { FeedbackState } from "../state.ts";
import { ChangesTab } from "./ChangesTab.tsx";
import { CommitsTab } from "./CommitsTab.tsx";
import { FeedbackSendControl } from "./FeedbackSendControl.tsx";
import { FeedbackTab } from "./FeedbackTab.tsx";
import { useFeedback, usePost } from "./hooks.ts";
import { RepliesTab } from "./RepliesTab.tsx";
import { stageOf } from "./stage.ts";

type Tab = "feedback" | "changes" | "commits" | "replies";
const TABS: readonly Tab[] = ["feedback", "changes", "commits", "replies"];

const selectState = (s: FeedbackState) => s;

function tabsOf(s: FeedbackState): HeaderTab<Tab>[] {
  const visible = s.items.filter((i) => !i.hidden);
  const open = visible.filter((i) => stageOf(i) !== "done").length;
  const commits = s.commits.filter((c) => c.status !== "committed" || !c.pushed).length;
  const drafts = visible.filter((i) => i.reply && i.reply.status !== "posted").length;
  return [
    { id: "feedback", label: "Feedback", count: tabCount(open) },
    { id: "changes", label: "Changes", count: tabCount(s.files.length) },
    { id: "commits", label: "Commits", count: tabCount(commits, s.proposing.status === "running") },
    { id: "replies", label: "Replies", count: tabCount(drafts) },
  ];
}

function Title({ state }: { state: FeedbackState }) {
  const { target, pr } = state;
  if (pr) {
    return <PullRequestTitle pr={pr} />;
  }
  return (
    <>
      <PageTitle>{target?.title}</PageTitle>
      <Text tone="faint" mono small>
        {target?.worktree.split("/").slice(-2).join("/")}
      </Text>
    </>
  );
}

export function FeedbackPage() {
  const post = usePost();
  const state = useFeedback(selectState);
  const refreshing = usePending("refresh");
  const tabs = useMemo(() => tabsOf(state), [state]);
  const [tab, setTab] = useHashChoice<Tab>("tab", "feedback", TABS);
  useCommands([
    { id: "feedback.changes", label: "Open changes", keys: ["<leader>co"], run: () => setTab("changes") },
  ]);
  const { target, pr } = state;
  return (
    <>
      <PageHeader
        brand="pr feedback"
        title={<Title state={state} />}
        actions={
          <>
            <RefreshButton commandId="feedback.refresh" label="Refresh feedback" title={`Reload your working tree${pr ? " and GitHub's feedback" : ""}`} pending={refreshing} onRefresh={() => void post({ type: "refresh" }, "refresh")} />
            <FeedbackSendControl />
          </>
        }
        tabs={tabs}
        tab={tab}
        onTab={setTab}
      />
      <PageMain>
        {pr && target && target.branch !== pr.headRef ? (
          <Banner tone="warn">
            Your checkout is on {target.branch || "a detached HEAD"}, not the PR branch {pr.headRef}. Commits and pushes from this page go to the checkout's branch.
          </Banner>
        ) : null}
        {tab === "feedback" ? <PullRequestDescription body={pr?.body} label="PR description" /> : null}
        <TabPanel name="feedback" visible={tab === "feedback"}>
          <FeedbackTab />
        </TabPanel>
        <TabPanel name="changes" visible={tab === "changes"} keepDom><ChangesTab /></TabPanel>
        <TabPanel name="commits" visible={tab === "commits"}>
          <CommitsTab />
        </TabPanel>
        <TabPanel name="replies" visible={tab === "replies"}>
          <RepliesTab />
        </TabPanel>
      </PageMain>
    </>
  );
}
