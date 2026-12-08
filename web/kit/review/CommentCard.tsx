import { DraftCard } from "../DraftCard.tsx";
import { DRAFT_LABEL } from "../draftLabel.ts";
import { Badge } from "../primitives/Badge.tsx";
import { DRAFT_TONE } from "../primitives/badgeTones.ts";
import { Button } from "../primitives/Button.tsx";
import { CardHead } from "../primitives/CardHead.tsx";
import { CardId } from "../primitives/CardId.tsx";
import { LocationLink } from "../primitives/LocationLink.tsx";
import { Spacer } from "../primitives/Spacer.tsx";
import { Text } from "../primitives/Text.tsx";
import { usePending } from "../store.ts";
import type { DraftComment } from "../../../src/kit/review/state.ts";
import { usePost } from "./hooks.ts";
import { where } from "./lineItems.ts";
import { useNav } from "./nav.ts";
import { QUICK_ASKS } from "./quickAsks.ts";


/** A draft review comment: edit it, have the agent revise it, post it. */
export function CommentCard({ comment: c, location }: { comment: DraftComment; location?: boolean }) {
  const post = usePost();
  const nav = useNav();
  const busy = usePending(c.id) || c.status === "posting";
  const anchor = c.anchor;
  const head = (
    <CardHead>
      <CardId tone="amber">{c.id}</CardId>
      <Badge tone={DRAFT_TONE[c.status]}>{DRAFT_LABEL[c.status]}</Badge>
      {c.origin.kind === "finding" ? (
        <Badge tone="link" onClick={() => c.origin.kind === "finding" && nav.openFinding(c.origin.findingId)}>
          from {c.origin.findingId}
        </Badge>
      ) : null}
      {anchor === undefined ? <Badge>on the PR</Badge> : null}
      {anchor && location ? <LocationLink onClick={() => nav.jumpTo(anchor)}>{where(anchor)}</LocationLink> : null}
      {c.inReplyTo ? <Text tone="faint">reply</Text> : null}
      <Spacer />
      {c.url ? (
        <a href={c.url} target="_blank" rel="noreferrer">
          <Text tone="faint">open on GitHub ↗</Text>
        </a>
      ) : null}
    </CardHead>
  );
  return (
    <DraftCard
      kind="draft"
      head={head}
      draft={c}
      busy={busy}
      asks={QUICK_ASKS}
      onSave={(body) => post({ type: "comment.edit", commentId: c.id, body }, c.id)}
      onAssist={(instruction) => post({ type: "comment.assist", commentId: c.id, instruction }, c.id)}
      onStopAssist={() => void post({ type: "comment.stopAssist", commentId: c.id })}
      onDelete={() => void post({ type: "comment.delete", commentId: c.id })}
      errorPrefix="GitHub refused"
      actions={
        <Button kind="primary" disabled={busy || !c.body.trim()} onClick={() => void post({ type: "comment.post", commentId: c.id }, c.id)}>
          Post to GitHub
        </Button>
      }
    />
  );
}
