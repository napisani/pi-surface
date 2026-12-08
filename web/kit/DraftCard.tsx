// A GitHub draft (review comment, reply): write it by hand, have the agent
// draft or revise it, then post it, which only the user's click does.
import { useState, type ReactNode } from "react";
import type { GitHubDraft } from "../../src/kit/github-draft.ts";
import { AssistBox } from "./AssistBox.tsx";
import { Markdown } from "./Markdown.tsx";
import { Button } from "./primitives/Button.tsx";
import { Card, type Accent } from "./primitives/Card.tsx";
import { Note } from "./primitives/Note.tsx";
import { Row } from "./primitives/Row.tsx";
import { Spacer } from "./primitives/Spacer.tsx";
import { Text } from "./primitives/Text.tsx";
import { Working } from "./primitives/Working.tsx";


export interface DraftCardProps {
  /** "draft" for review comments, "reply" for feedback replies. */
  kind: "draft" | "reply";
  head: ReactNode;
  draft: GitHubDraft;
  busy: boolean;
  asks: readonly string[];
  placeholder?: string;
  onSave(body: string): Promise<boolean>;
  onAssist(instruction: string): Promise<boolean>;
  onStopAssist(): void;
  onDelete(): void;
  /** Extra lines under the body: what it posts as, the commit it names. */
  extra?: ReactNode;
  /** Prefix for the error line, e.g. "GitHub refused". */
  errorPrefix?: string;
  /** Post buttons and anything else that sits after Edit and AI revise. */
  actions?: ReactNode;
  /** Shown before the buttons, e.g. why posting is blocked. */
  hint?: string;
}

function EditBody({ body, placeholder, busy, onSave, onClose }: { body: string; placeholder?: string; busy: boolean; onSave(body: string): Promise<boolean>; onClose(): void }) {
  const [value, setValue] = useState(body);
  return (
    <>
      <textarea rows={5} placeholder={placeholder} value={value} onChange={(e) => setValue(e.target.value)} />
      <Row end>
        <Button onClick={onClose}>Cancel</Button>
        <Button kind="primary" disabled={busy} onClick={async () => (await onSave(value)) && onClose()}>
          Save
        </Button>
      </Row>
    </>
  );
}

export function DraftCard(o: DraftCardProps) {
  const [mode, setMode] = useState<"read" | "edit" | "revise">("read");
  const d = o.draft;
  const close = () => setMode((current) => current === mode ? "read" : current);

  async function revise(instruction: string) {
    if (await o.onAssist(instruction)) {
      close();
    }
  }

  const posted = d.status === "posted";
  if (d.assisting) {
    return (
      <Card accent="assisting">
        {o.head}
        <Working>The agent is writing this…</Working>
        {d.body ? <Markdown text={d.body} /> : null}
        <Row end>
          <Button onClick={o.onStopAssist}>Stop waiting</Button>
        </Row>
      </Card>
    );
  }
  if (mode === "edit" && !posted) {
    return (
      <Card accent={o.kind}>
        {o.head}
        <EditBody body={d.body} placeholder={o.placeholder} busy={o.busy} onSave={o.onSave} onClose={close} />
      </Card>
    );
  }
  const accent: Accent = posted ? "posted" : o.kind;
  return (
    <Card accent={accent}>
      {o.head}
      {d.body ? <Markdown text={d.body} /> : <Text tone="faint">Empty draft.</Text>}
      {o.extra}
      {d.agentNote ? <Note>Agent: {d.agentNote}</Note> : null}
      {d.error ? <Text tone="err">{posted || !o.errorPrefix ? d.error : `${o.errorPrefix}: ${d.error}`}</Text> : null}
      {!posted && (mode === "revise"
        ? <AssistBox asks={o.asks} placeholder="Tell the agent what to change" onSend={(instruction) => void revise(instruction)} onClose={close} />
        : <DraftActions busy={o.busy} hint={o.hint} actions={o.actions} onDelete={o.onDelete} onEdit={() => setMode("edit")} onRevise={() => setMode("revise")} />)}
    </Card>
  );
}

function DraftActions({ busy, hint, actions, onDelete, onEdit, onRevise }: Pick<DraftCardProps, "busy" | "hint" | "actions" | "onDelete"> & {
  onEdit(): void;
  onRevise(): void;
}) {
  return (
    <Row end>
      {hint ? (
        <>
          <Text tone="faint" small>
            {hint}
          </Text>
          <Spacer />
        </>
      ) : null}
      <Button kind="ghost" disabled={busy} onClick={onDelete}>Delete</Button>
      <Button disabled={busy} onClick={onEdit}>Edit</Button>
      <Button disabled={busy} onClick={onRevise}>✦ AI revise</Button>
      {actions}
    </Row>
  );
}
