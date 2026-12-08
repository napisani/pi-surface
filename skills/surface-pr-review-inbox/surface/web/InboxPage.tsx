import { isEditableDraft } from "../../../../src/kit/github-draft.ts";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { setHashValues, useHashState } from "../../../../web/kit/hooks/useHashState.ts";
import { useCommands, useKeyboard } from "../../../../web/kit/keyboardContext.ts";
import { PageHeader } from "../../../../web/kit/PageHeader.tsx";
import { RefreshButton } from "../../../../web/kit/RefreshButton.tsx";
import { Badge, type Tone } from "../../../../web/kit/primitives/Badge.tsx";
import { Banner } from "../../../../web/kit/primitives/Banner.tsx";
import { Button } from "../../../../web/kit/primitives/Button.tsx";
import { EmptyState } from "../../../../web/kit/primitives/EmptyState.tsx";
import { PageMain } from "../../../../web/kit/shell.tsx";
import { createSurfaceHooks, SurfaceSlice, usePending } from "../../../../web/kit/store.ts";
import type { ReviewState } from "../../../../src/kit/review/state.ts";
import { ReviewPage } from "../../../../web/kit/review/ReviewPage.tsx";
import { createReviewUi, ReviewUiContext } from "../../../../web/kit/review/ui.ts";
import type { InboxAction } from "../actions.ts";
import { prUrl, scopeOf, stackedOutside, stacksOf, type InboxPr, type InboxState, type StackPlace } from "../state.ts";
import css from "./InboxPage.module.css";

const { useSelect, useReadState, usePost } = createSurfaceHooks<InboxState, InboxAction>();
const selectInbox = (state: InboxState) => state;
const revisionOf = (state: ReviewState) => String(state.target?.revision ?? 0);

interface DecisionLabel {
  label: string;
  tone: Tone;
}

function decisionLabel(decision: string | null): DecisionLabel {
  switch (decision) {
    case "APPROVED": return { label: "Approved", tone: "ok" };
    case "CHANGES_REQUESTED": return { label: "Changes requested", tone: "err" };
    case "REVIEW_REQUIRED": return { label: "Review required", tone: "warn" };
    default: return { label: "No decision", tone: "muted" };
  }
}

function draftCount(state: ReviewState | undefined): number {
  return state?.comments.filter(isEditableDraft).length ?? 0;
}

function StackBadge({ pr, place, load }: { pr: InboxPr; place: StackPlace; load: (scope: string) => void }) {
  const keyboard = useKeyboard();
  const order = place.members.map((m, i) => `${i + 1}. ${m.repo}#${m.number} ${m.title}${m === pr ? "  ← this PR" : ""}`).join("\n");
  const pick = () => keyboard?.pick(`Stack of ${place.members.length}, bottom first`, place.members.map((m, i) => ({
    id: scopeOf(m), label: `${i + 1}. #${m.number} ${m.title}`, detail: `${m.headBranch} → ${m.baseBranch}`, run: () => load(scopeOf(m)),
  })));
  return <Badge tone="violet" title={`Stacked PRs, bottom first:\n${order}\nClick to open one.`} onClick={pick}>Stack {place.index} of {place.members.length}</Badge>;
}

interface PrTableProps {
  title: string;
  prs: readonly InboxPr[];
  stacks: ReadonlyMap<string, StackPlace>;
  snapshots: InboxState["snapshots"];
  empty: ReactNode;
  load: (scope: string) => void;
}

function PrTable({ title, prs, stacks, snapshots, empty, load }: PrTableProps) {
  return (
    <section className={css.section}>
      <h2>{title} <span>{prs.length}</span></h2>
      {!prs.length ? <EmptyState title={`No ${title.toLowerCase()}`}>{empty}</EmptyState> : (
        <table className={css.queue}>
          <thead><tr><th scope="col">Pull request</th><th scope="col">GitHub review status</th><th scope="col">Updated</th></tr></thead>
          <tbody>
            {prs.map((pr) => {
              const scope = scopeOf(pr);
              const drafts = draftCount(snapshots[scope]);
              const place = stacks.get(scope);
              const decision = decisionLabel(pr.decision);
              return (
                <tr key={scope}>
                  <td>
                    <button type="button" className={css.open} onClick={() => load(scope)}>{pr.title}</button>
                    <div className={css.meta}>
                      <a href={prUrl(pr)} target="_blank" rel="noreferrer">{pr.repo}#{pr.number}</a>
                      {pr.author && pr.role === "requested" ? <span>@{pr.author}</span> : null}
                      {place ? <StackBadge pr={pr} place={place} load={load} /> : null}
                      {stackedOutside(pr, stacks) ? <Badge tone="muted" title={`Based on ${pr.baseBranch}, with no unambiguous parent in this list.`}>on {pr.baseBranch}</Badge> : null}
                      {pr.isDraft ? <Badge>Draft PR</Badge> : null}
                      {drafts ? <Badge tone="amber">{drafts} local {drafts === 1 ? "draft" : "drafts"}</Badge> : null}
                    </div>
                  </td>
                  <td><Badge tone={decision.tone}>{decision.label}</Badge></td>
                  <td><time dateTime={pr.updatedAt} title={pr.updatedAt}>{pr.updatedAt.slice(0, 10)}</time></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

function InboxRows({ state, author, load }: { state: InboxState; author: string; load: (scope: string) => void }) {
  const current = useMemo(() => new Set(state.prs.map(scopeOf)), [state.prs]);
  // Stacks come from every listed PR, so a filtered row still shows its true place.
  const stacks = useMemo(() => stacksOf(state.prs), [state.prs]);
  const shown = useMemo(() => (author ? state.prs.filter((pr) => pr.author === author) : state.prs), [state.prs, author]);
  const requested = useMemo(() => shown.filter((pr) => pr.role !== "authored"), [shown]);
  const authored = useMemo(() => shown.filter((pr) => pr.role === "authored"), [shown]);
  const saved = Object.entries(state.snapshots).filter(([scope]) => !current.has(scope)).reverse();
  return (
    <>
      <PrTable title="Review requests" prs={requested} stacks={stacks} snapshots={state.snapshots} load={load} empty={author ? `No review requests from @${author}.` : "When someone requests your review, it will show up here on refresh."} />
      <PrTable title="Your pull requests" prs={authored} stacks={stacks} snapshots={state.snapshots} load={load} empty={author ? `@${author} authored none of your open pull requests.` : "Your open pull requests, drafts included, show up here on refresh."} />
      {saved.length ? (
        <details className={css.saved}>
          <summary>Other saved snapshots ({saved.length})</summary>
          <ul>
            {saved.map(([scope, snapshot]) => {
              const pr = snapshot.pr;
              if (!pr) {
                return null;
              }
              const drafts = draftCount(snapshot);
              return (
                <li key={scope}>
                  <button type="button" className={css.open} onClick={() => load(scope)}>{pr.title}</button>
                  <div className={css.meta}>
                    <span>{pr.owner}/{pr.repo}#{pr.number}</span>
                    <code title={scope}>{pr.headSha.slice(0, 8)} / base {pr.baseSha.slice(0, 8)}</code>
                    {drafts ? <Badge tone="amber">{drafts} local {drafts === 1 ? "draft" : "drafts"}</Badge> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </details>
      ) : null}
    </>
  );
}

function InboxOverview({ state, load }: { state: InboxState; load: (scope: string) => void }) {
  const post = usePost();
  const refreshing = usePending("inbox.refresh");
  const [repo, setRepo] = useState(state.repo);
  const [author] = useHashState("author", "");
  const authors = useMemo(() => authorCounts(state.prs), [state.prs]);
  const shownCount = author ? state.prs.filter((pr) => pr.author === author).length : state.prs.length;
  const refresh = (filter: string) => post({ type: "inbox.refresh", repo: filter }, "inbox.refresh");
  return (
    <>
      <PageHeader brand="PR review inbox" title={<span>@{state.login}</span>} actions={
        <RefreshButton commandId="review-inbox.refresh" label="Refresh inbox" pending={refreshing} onRefresh={() => void refresh(state.repo)} />
      } />
      <PageMain className={css.main}>
        <div className={css.summary}>
          <div>
            <h1>Pull requests <span>{author ? `${shownCount} of ${state.prs.length}` : state.prs.length}</span></h1>
            <p>{state.repo || "All repositories"} · Direct review requests to @{state.login}, and @{state.login}'s own open PRs{author ? ` · by @${author}` : ""}</p>
          </div>
          <form className={css.filters} onSubmit={(event) => { event.preventDefault(); void refresh(repo.trim()); }}>
            <label htmlFor="review-repo">Repository</label>
            <input id="review-repo" placeholder="owner/repo" value={repo} onChange={(event) => setRepo(event.target.value)} />
            <Button type="submit" disabled={refreshing}>Filter</Button>
            {state.repo ? <Button disabled={refreshing} onClick={() => { setRepo(""); void refresh(""); }}>Clear</Button> : null}
            <label htmlFor="review-author">Author</label>
            <select id="review-author" value={author} onChange={(event) => setHashValues({ author: event.target.value || undefined })}>
              <option value="">All authors</option>
              {authors.map(([name, count]) => <option key={name} value={name}>@{name} ({count})</option>)}
              {author && !authors.some(([name]) => name === author) ? <option value={author}>@{author} (0)</option> : null}
            </select>
          </form>
        </div>
        {state.limited ? <Banner tone="warn">GitHub caps searches at 1,000 results. Filter by repository to narrow the list.</Banner> : null}
        <InboxRows state={state} author={author} load={load} />
      </PageMain>
    </>
  );
}

/** Every author in the lists, with how many PRs each has, most first. */
function authorCounts(prs: readonly InboxPr[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const pr of prs) {
    if (pr.author) {
      counts.set(pr.author, (counts.get(pr.author) ?? 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function goTo(scope?: string) {
  setHashValues({ pr: scope, tab: undefined, finding: undefined, step: undefined });
}

export function InboxPage() {
  const state = useSelect(selectInbox);
  const read = useReadState();
  const post = usePost();
  const keyboard = useKeyboard();
  const [scope] = useHashState("pr", "");
  const [uiByScope] = useState(() => new Map<string, ReturnType<typeof createReviewUi>>());
  const loading = usePending(`open:${scope}`);
  const load = useCallback((next: string) => {
    if (next !== scope) {
      goTo(next);
    }
    if (!read().snapshots[next]) {
      void post({ type: "inbox.load", scope: next }, `open:${next}`);
    }
  }, [scope, read, post]);
  const selectReview = useCallback(() => read().snapshots[scope] ?? null, [read, scope]);
  const snapshot = state.snapshots[scope];

  useCommands([
    { id: "review-inbox.home", label: "Back to inbox", keys: [], disabled: scope ? undefined : "Already in inbox", run: () => goTo() },
    { id: "review-inbox.pick", label: "Find a PR in the inbox", keys: ["<leader>fP"], run: () => keyboard?.pick("Pull requests", state.prs.map((pr) => ({
      id: scopeOf(pr), label: `${pr.repo}#${pr.number} ${pr.title}`, detail: pr.role === "authored" ? "yours" : `@${pr.author}`, run: () => load(scopeOf(pr)),
    }))) },
  ]);

  if (!scope) {
    return <InboxOverview state={state} load={load} />;
  }
  const back = <Button size="small" onClick={() => goTo()}>← Inbox</Button>;
  if (!snapshot?.target) {
    const stillListed = state.prs.some((pr) => scopeOf(pr) === scope);
    const retry = stillListed ? <Button onClick={() => load(scope)}>Open snapshot</Button> : "Return to the inbox and select a PR.";
    return (
      <>
        <PageHeader brand="PR review inbox" actions={back} />
        <PageMain className={css.main}>
          <EmptyState title={loading ? "Fetching PR commits…" : "Snapshot not loaded"}>
            {loading ? "Your checkout stays unchanged." : retry}
          </EmptyState>
        </PageMain>
      </>
    );
  }

  let ui = uiByScope.get(scope);
  if (!ui) {
    ui = createReviewUi();
    uiByScope.set(scope, ui);
  }
  return (
    <SurfaceSlice key={scope} scope={scope} select={selectReview} revision={revisionOf}>
      <ReviewUiContext value={ui}>
        <ReviewPage back={back} own={snapshot.pr?.author.toLowerCase() === state.login.toLowerCase()} pinnedNotice="Refresh the inbox and open the latest snapshot before posting inline comments." />
      </ReviewUiContext>
    </SurfaceSlice>
  );
}
