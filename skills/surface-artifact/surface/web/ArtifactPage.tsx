// The artifact page: the open artifact as a live document with its comments,
// its versions, the conversation around it, and a box to ask for changes.
import { useEffect, useMemo, useState } from "react";
import { ErrorBoundary } from "../../../../web/kit/ErrorBoundary.tsx";
import { fetchText } from "../../../../web/kit/hooks/fetchText.ts";
import { setHashValues, useHashChoice, useHashState } from "../../../../web/kit/hooks/useHashState.ts";
import { MarkdownDiff } from "../../../../web/kit/MarkdownDiff.tsx";
import { PageHeader, type HeaderTab } from "../../../../web/kit/PageHeader.tsx";
import { EmptyState } from "../../../../web/kit/primitives/EmptyState.tsx";
import { Banner } from "../../../../web/kit/primitives/Banner.tsx";
import { Button } from "../../../../web/kit/primitives/Button.tsx";
import { Working } from "../../../../web/kit/primitives/Working.tsx";
import { RichDoc, type LiveDoc } from "../../../../web/kit/RichDoc.tsx";
import { PageMain } from "../../../../web/kit/shell.tsx";
import { copyText } from "../../../../web/kit/toast.ts";
import type { Artifact, ArtifactState } from "../state.ts";
import css from "./ArtifactPage.module.css";
import { AskBar } from "./AskBar.tsx";
import { bundleFetcher } from "./bundles.ts";
import { Conversation } from "./Conversation.tsx";
import { useArtifacts, usePost } from "./hooks.ts";
import { VersionRail } from "./VersionRail.tsx";

const selectOpen = (s: ArtifactState) => s.open;
const selectArtifacts = (s: ArtifactState) => s.artifacts;
const selectAnnotations = (s: ArtifactState) => s.annotations;

/** An earlier version's text once it arrives, keyed so a stale fetch never shows under another version. */
interface Fetched {
  key: string;
  text?: string;
  error?: string;
}

function EarlierVersion({ artifact, n, live, compare }: { artifact: Artifact; n: number; live: LiveDoc; compare: boolean }) {
  const key = `${artifact.slug}@${n}`;
  const [fetched, setFetched] = useState<Fetched>();
  useEffect(() => {
    let alive = true;
    fetchText(`r/version?${new URLSearchParams({ slug: artifact.slug, n: String(n) })}`)
      .then((text) => alive && setFetched({ key, text }))
      .catch((error: Error) => alive && setFetched({ key, error: error.message }));
    return () => {
      alive = false;
    };
  }, [artifact.slug, n, key]);
  const current = fetched?.key === key ? fetched : undefined;
  if (current?.error) {
    return <Banner tone="err">{current.error}</Banner>;
  }
  if (current?.text === undefined) {
    return <Working>Loading v{n}…</Working>;
  }
  if (compare) {
    return <MarkdownDiff before={current.text} after={artifact.markdown} label={`v${n} to v${artifact.versions.at(-1)?.n}`} />;
  }
  return <RichDoc doc={{ kind: "artifact", id: artifact.slug, label: `v${n} of the artifact` }} markdown={current.text} live={live} />;
}

function ArtifactView({ artifact }: { artifact: Artifact }) {
  const post = usePost();
  const latest = artifact.versions.at(-1)?.n ?? 0;
  const [picked, setPicked] = useHashState("v", "");
  const [comparison, setComparison] = useHashState("compare", "");
  const compare = comparison === "1";
  const shown = Number(picked) > 0 && Number(picked) < latest ? Number(picked) : latest;
  const earlier = shown !== latest;
  const live = useMemo<LiveDoc>(() => ({ bundle: bundleFetcher(artifact.slug, earlier ? shown : undefined), values: artifact.values }), [artifact.slug, artifact.values, earlier, shown]);
  return (
    <>
      <div className={css.column}>
      <VersionRail versions={artifact.versions} shown={shown} onPick={(n) => setPicked(n === latest ? "" : String(n))} onCopy={() => void copyText(artifact.markdown, "Copied the markdown.")} />
      {earlier ? (
        <Banner tone="info">
          <span>
            {compare ? `Comparing v${shown} with v${latest}.` : `Reading v${shown} of ${latest}. It is read-only.`}
          </span>
          <Button size="small" aria-pressed={compare} onClick={() => setComparison(compare ? "" : "1")}>
            {compare ? `Read v${shown}` : `Compare with v${latest}`}
          </Button>
          <Button size="small" onClick={() => setHashValues({ v: undefined, compare: undefined })}>
            Back to v{latest}
          </Button>
          <Button size="small" kind="primary" onClick={() => void post({ type: "version.restore", slug: artifact.slug, n: shown }, "restore").then((ok) => ok && setPicked(""))}>
            Restore v{shown}
          </Button>
        </Banner>
      ) : null}
      {artifact.problems.length && !earlier ? (
        <Banner tone="warn">
          <span>{artifact.problems.length === 1 ? "A live block does not build" : `${artifact.problems.length} live blocks do not build`}; the agent was told. Each error shows in its block.</span>
        </Banner>
      ) : null}
      </div>
      {earlier ? (
        <EarlierVersion artifact={artifact} n={shown} live={live} compare={compare} />
      ) : (
        <RichDoc doc={{ kind: "artifact", id: artifact.slug, label: `the artifact "${artifact.title}"` }} markdown={artifact.markdown} comments={artifact.comments} editable live={live} />
      )}
      <Conversation notes={artifact.notes} waiting={artifact.waiting} />
      <AskBar slug={artifact.slug} waiting={artifact.waiting} />
    </>
  );
}

export function ArtifactPage() {
  const open = useArtifacts(selectOpen);
  const artifacts = useArtifacts(selectArtifacts);
  const annotations = useArtifacts(selectAnnotations);
  const loaded = useMemo(() => open.filter((slug) => artifacts[slug] !== undefined), [open, artifacts]);
  const [slug] = useHashChoice("a", loaded.at(-1) ?? "", loaded);
  const [annotationId] = useHashState("annotate", "");
  const annotation = annotations?.[annotationId || (!loaded.length ? Object.keys(annotations).at(-1) ?? "" : "")];
  const artifact = artifacts[slug];
  if (annotation) {
    return (
      <>
        <PageHeader brand="artifact" title={annotation.source} actions={artifact ? <Button onClick={() => setHashValues({ annotate: undefined })}>Back to artifacts</Button> : undefined} />
        <PageMain className={css.main}>
          <Banner tone="info">Read-only snapshot. Comments go to Pi; the source and saved artifacts stay unchanged.</Banner>
          <ErrorBoundary name="annotation">
            <RichDoc key={annotation.id} doc={{ kind: "annotation", id: annotation.id, label: annotation.source }} markdown={annotation.markdown} comments={annotation.comments} />
          </ErrorBoundary>
        </PageMain>
      </>
    );
  }
  if (!artifact) {
    return <PageMain className={css.main}><EmptyState title="Nothing open">Open an artifact or use /surface annotate.</EmptyState></PageMain>;
  }
  const tabs = loaded.length > 1 ? loaded.map((s): HeaderTab<string> => ({ id: s, label: artifacts[s]!.title, count: artifacts[s]!.waiting ? "…" : undefined })) : undefined;
  return (
    <>
      <PageHeader brand="artifact" title={<span className={css.crumb}>{artifact.title}</span>} tabs={tabs} tab={slug} onTab={(s) => setHashValues({ a: s, v: undefined, compare: undefined, annotate: undefined })} />
      <PageMain className={css.main}>
        <ErrorBoundary name="artifact">
          <ArtifactView key={slug} artifact={artifact} />
        </ErrorBoundary>
      </PageMain>
    </>
  );
}
