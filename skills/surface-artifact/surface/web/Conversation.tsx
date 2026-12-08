// Everything said around the artifact, oldest first: the user's requests,
// messages from its blocks, the agent's replies and its new versions.
import { Markdown } from "../../../../web/kit/Markdown.tsx";
import { Working } from "../../../../web/kit/primitives/Working.tsx";
import type { Note } from "../state.ts";
import css from "./Conversation.module.css";
import { ago } from "./when.ts";

const WHO = { ask: "You", event: "Block", reply: "Agent", version: "Agent" } satisfies Record<Note["kind"], string>;

function NoteRow({ note }: { note: Note }) {
  return (
    <li className={css[note.kind]}>
      <div className={css.meta}>
        <span className={css.who}>{WHO[note.kind]}</span>
        {note.block ? <code className={css.block}>{note.block}</code> : null}
        {note.n ? <span className={css.version}>v{note.n}</span> : null}
        <span className={css.when}>{ago(note.at)}</span>
      </div>
      <Markdown text={note.text} />
      {note.data !== undefined && note.data !== null ? <pre className={css.data}>{JSON.stringify(note.data, null, 2)}</pre> : null}
    </li>
  );
}

export function Conversation({ notes, waiting }: { notes: readonly Note[]; waiting: boolean }) {
  if (!notes.length && !waiting) {
    return null;
  }
  return (
    <section className={css.conversation} aria-label="Conversation">
      <h4>Conversation</h4>
      <ol className={css.list}>
        {notes.map((n, i) => (
          <NoteRow key={`${n.at}:${i}`} note={n} />
        ))}
      </ol>
      {waiting ? <Working>The agent is on it…</Working> : null}
    </section>
  );
}
