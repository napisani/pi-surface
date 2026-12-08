// What one diff annotation shows. Each looks its item up in the store, so a
// change to an item re-renders only its own annotation.
import { useCallback, useMemo } from "react";
import type { LineItemRef } from "../diffItems.ts";
import { FindingChip } from "../FindingChip.tsx";
import { indexById } from "../indexById.ts";
import { Badge } from "../primitives/Badge.tsx";
import { ROUND_TONE } from "../primitives/badgeTones.ts";
import { useValue } from "../valueStore.ts";
import type { ReviewState } from "../../../src/kit/review/state.ts";
import { CommentCard } from "./CommentCard.tsx";
import { ComposerCard } from "./ComposerCard.tsx";
import { FIX_LABEL, fixRequest } from "./fixes.ts";
import { useReview } from "./hooks.ts";
import { threads } from "./lineItems.ts";
import css from "./LineItem.module.css";
import { useNav } from "./nav.ts";
import { QuestionCard } from "./QuestionCard.tsx";
import { RemoteThread } from "./RemoteThread.tsx";
import { RequestCard } from "./RequestCard.tsx";
import { useReviewUi } from "./ui.ts";

const selectRemote = (s: ReviewState) => s.remote;
const selectRequests = (s: ReviewState) => s.requests;

function ThreadItem({ id }: { id: number }) {
  const remote = useReview(selectRemote);
  const thread = useMemo(() => threads(remote).find((t) => t.root.id === id), [remote, id]);
  return thread ? <RemoteThread root={thread.root} replies={thread.replies} /> : null;
}

function CommentItem({ id }: { id: string }) {
  const comment = useReview(useCallback((s: ReviewState) => indexById(s.comments).get(id), [id]));
  return comment ? <CommentCard comment={comment} /> : null;
}

function ComposerItem() {
  const { composerStore } = useReviewUi();
  const composer = useValue(composerStore);
  return composer ? <ComposerCard composer={composer} /> : null;
}

function FindingItem({ id }: { id: string }) {
  const nav = useNav();
  const finding = useReview(useCallback((s: ReviewState) => indexById(s.review.findings).get(id), [id]));
  const requests = useReview(selectRequests);
  const fix = finding ? fixRequest(finding, requests) : undefined;
  const status = fix ? (
    <Badge mini tone={ROUND_TONE[fix.status]}>
      {FIX_LABEL[fix.status]}
    </Badge>
  ) : undefined;
  return finding ? <FindingChip finding={finding} status={status} onOpen={() => nav.openFinding(id)} /> : null;
}

function QuestionItem({ id }: { id: string }) {
  const question = useReview(useCallback((s: ReviewState) => indexById(s.questions).get(id), [id]));
  return question ? <QuestionCard question={question} /> : null;
}

function RequestItem({ id }: { id: string }) {
  const request = useReview(useCallback((s: ReviewState) => indexById(s.requests).get(id), [id]));
  return request ? <RequestCard request={request} /> : null;
}

function Item({ item }: { item: LineItemRef }) {
  switch (item.kind) {
    case "thread":
      return <ThreadItem id={Number(item.id)} />;
    case "comment":
      return <CommentItem id={String(item.id)} />;
    case "composer":
      return <ComposerItem />;
    case "finding":
      return <FindingItem id={String(item.id)} />;
    case "question":
      return <QuestionItem id={String(item.id)} />;
    case "request":
      return <RequestItem id={String(item.id)} />;
  }
}

export function LineItem({ item }: { item: LineItemRef }) {
  return (
    <div className={css.annotation}>
      <Item item={item} />
    </div>
  );
}
