// The code review page: Files, Review, Walkthrough, Requests and Comments tabs.
import { isEditableDraft } from "../../../src/kit/github-draft.ts";
import type { CodeViewHandle } from "@pierre/diffs/react";
import { useMemo, useRef, type ReactNode } from "react";
import { useCommands } from "../keyboardContext.ts";
import type { LineItemRef } from "../diffItems.ts";
import { setHashValues, useHashChoice } from "../hooks/useHashState.ts";
import { useJumpTo, type JumpTarget } from "../hooks/useJumpTo.ts";
import { usePatches } from "../hooks/usePatches.ts";
import { PageHeader, type HeaderTab } from "../PageHeader.tsx";
import { tabCount } from "../tabCount.ts";
import { PageTitle } from "../PageTitle.tsx";
import { PullRequestDescription } from "../PullRequestDescription.tsx";
import { PullRequestTitle } from "../PullRequestTitle.tsx";
import { RefreshButton } from "../RefreshButton.tsx";
import { TabPanel } from "../TabPanel.tsx";
import { Badge } from "../primitives/Badge.tsx";
import { Banner } from "../primitives/Banner.tsx";
import { Text } from "../primitives/Text.tsx";
import { PageMain } from "../shell.tsx";
import { usePending } from "../store.ts";
import type { ReviewState } from "../../../src/kit/review/state.ts";
import { CommentsTab } from "./CommentsTab.tsx";
import { FilesTab } from "./FilesTab.tsx";
import { usePost, useReadReview, useReview } from "./hooks.ts";
import { changeOf, noteCounts, visibleFiles } from "./lineItems.ts";
import { NavContext, type ReviewNav } from "./nav.ts";
import { RequestsTab } from "./RequestsTab.tsx";
import { PrVerdictControl } from "./PrVerdictControl.tsx";
import { ReviewSendControl } from "./ReviewSendControl.tsx";
import { ReviewTab } from "./ReviewTab.tsx";
import { useReviewUi } from "./ui.ts";
import { useViewed } from "./useViewed.ts";
import { WalkthroughTab } from "./WalkthroughTab.tsx";

type Tab = "files" | "review" | "walkthrough" | "requests" | "comments";
const TABS: readonly Tab[] = ["files", "review", "walkthrough", "requests", "comments"];

const selectState = (s: ReviewState) => s;

function tabsOf(s: ReviewState): HeaderTab<Tab>[] {
  const openRequests = s.requests.filter((r) => r.status === "pending" || r.status === "needs-input").length;
  const openComments = s.comments.filter(isEditableDraft).length + s.questions.filter((q) => !q.resolved).length;
  return [
    { id: "files", label: "Files", count: String(s.files.length) },
    { id: "review", label: "Review", count: tabCount(s.review.findings.filter((f) => !f.dismissed).length, s.review.status === "running") },
    { id: "walkthrough", label: "Walkthrough", count: tabCount(s.walkthrough.steps.length, s.walkthrough.status === "running") },
    ...(s.target?.mode === "live" ? [{ id: "requests" as const, label: "Requests", count: tabCount(openRequests) }] : []),
    { id: "comments", label: s.pr ? "Comments" : "Questions", count: tabCount(openComments) },
  ];
}

function Title({ state }: { state: ReviewState }) {
  const { target, pr } = state;
  if (!target) {
    return null;
  }
  if (pr) {
    return <PullRequestTitle pr={pr} badge={pr.isDraft ? <Badge>draft</Badge> : null} revision={target.mode === "live" ? "your working tree" : pr.headSha.slice(0, 8)} />;
  }
  return (
    <>
      <PageTitle>{target.baseRef === "HEAD" ? "Uncommitted changes" : target.title}</PageTitle>
      <Text tone="faint" mono small>
        {target.baseRef === "HEAD" ? "vs HEAD" : `vs ${target.baseRef} merge base`} ({target.mergeBase.slice(0, 8)}) · {target.worktree.split("/").slice(-2).join("/")}
      </Text>
    </>
  );
}

export function ReviewPage({ back, pinnedNotice, own }: { back?: ReactNode; pinnedNotice?: string; own?: boolean } = {}) {
  const { collapsedStore, containsStore, filterStore } = useReviewUi();
  const post = usePost();
  const readState = useReadReview();
  const state = useReview(selectState);
  const refreshing = usePending("refresh");
  const tabs = useMemo(() => tabsOf(state), [state]);
  const [tabParam, setTab] = useHashChoice<Tab>("tab", "files", TABS);
  const tab = tabs.some((t) => t.id === tabParam) ? tabParam : "files";
  const viewer = useRef<CodeViewHandle<LineItemRef, undefined>>(null);
  const jumpLines = useJumpTo(viewer);
  const [viewed, setViewed] = useViewed();
  const patches = usePatches();

  const nav = useMemo<ReviewNav>(
    () => ({
      jumpTo(target: JumpTarget) {
        const current = readState();
        const file = current.files.find((f) => f.path === target.path);
        if (!file) {
          return;
        }
        const filters = filterStore.get();
        const contains = containsStore.get();
        const containing = contains.pattern === filters.contains ? contains.files : undefined;
        if (!visibleFiles(current, filters, viewed, noteCounts(current), patches, containing).includes(file)) {
          filterStore.set({
            text: "",
            paths: "",
            contains: "",
            categories: new Set([...filters.categories, file.category]),
            changes: new Set([...filters.changes, changeOf(file)]),
            token: "",
            onlyNoted: false,
            hideViewed: false,
          });
        }
        collapsedStore.update((prev) => (prev.has(file.path) ? new Set([...prev].filter((p) => p !== file.path)) : prev));
        if (viewed.has(file.path)) {
          setViewed(file.path, false);
        }
        setHashValues({ tab: "files" });
        jumpLines(target);
      },
      openFinding(id: string) {
        setHashValues({ tab: "review", finding: id });
      },
    }),
    [readState, viewed, setViewed, jumpLines, patches, filterStore, containsStore, collapsedStore],
  );

  useCommands([
    { id: "review.changes", label: "Open changes", keys: ["<leader>co"], run: () => setTab("files") },
  ]);
  const target = state.target!;
  const refreshTip = target.mode === "live" ? `Reload the diff from your working tree${state.pr ? " and GitHub's comments" : ""}` : "Load new GitHub comments and check for new commits";
  return (
    <NavContext value={nav}>
      <PageHeader
        brand="code review"
        title={<Title state={state} />}
        actions={
          <>
            {back}
            <RefreshButton commandId="review.refresh" label="Refresh review" title={refreshTip} pending={refreshing} onRefresh={() => void post({ type: "refresh" }, "refresh")} />
            <ReviewSendControl />
            <PrVerdictControl own={own} />
          </>
        }
        tabs={tabs}
        tab={tab}
        onTab={setTab}
      />
      <PageMain>
        {state.pr?.remoteHeadSha ? (
          <Banner tone="warn">
            The PR has new commits (head {state.pr.remoteHeadSha.slice(0, 8)}). This page still shows {state.pr.headSha.slice(0, 8)}. {pinnedNotice ?? "New comments attach here. Ask the agent to reload the PR."}
          </Banner>
        ) : null}
        {tab === "files" ? <PullRequestDescription body={state.pr?.body} /> : null}
        <TabPanel name="files" visible={tab === "files"} keepDom><FilesTab viewer={viewer} /></TabPanel>
        <TabPanel name="review" visible={tab === "review"}>
          <ReviewTab />
        </TabPanel>
        <TabPanel name="walkthrough" visible={tab === "walkthrough"}>
          <WalkthroughTab />
        </TabPanel>
        {target.mode === "live" ? (
          <TabPanel name="requests" visible={tab === "requests"}>
            <RequestsTab />
          </TabPanel>
        ) : null}
        <TabPanel name="comments" visible={tab === "comments"}>
          <CommentsTab />
        </TabPanel>
      </PageMain>
    </NavContext>
  );
}
