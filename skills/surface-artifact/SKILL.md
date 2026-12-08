---
name: surface-artifact
description: Iterate on an idea with the user as a living document on the pi-surface browser page, beyond code, such as architecture, interface design, a statistical analysis, or a chart or simulation of data. The artifact is markdown mixed with diagrams and live html/tsx blocks the user plays with; they comment on passages, pin points in a block, edit the text, ask for changes, and send messages from inside the blocks, and every revision is a version. Needs the pi-surface extension.
disable-model-invocation: true
---

# Iterate on an artifact

Open the named artifact or agree its audience and purpose before creating one. Write artifact versions through Surface tools. End after publishing the requested result, once build errors and sent comments are handled. For temporary markup, use `/surface annotate <file.md>` or `/surface annotate --last`; neither writes a saved artifact.

An artifact is one markdown document that works like an interactive notebook: prose and headings, mermaid and the kit's diagrams, and **live blocks**, sandboxed html or React (tsx) that the user can drag, click and type into. You write it; the user reads it, plays with it, comments on it and edits it on the page; you revise. Every revision is a version the user can go back to.

The artifact lives on disk outside any checkout, under the `surface.artifacts.root` setting (default `~/Work/artifacts`), one directory per slug: `artifact.md` is the current document, `versions/` holds every version, `state.json` holds comments, saved block values and the conversation. It outlasts Pi sessions: any session reopens it with `surface_artifact_open`.

If `surface_artifact_open` is not available, say the pi-surface extension is not loaded and stop.

## 1. Open or start

- **New:** settle with the user, in one short exchange, what the artifact is for and who reads it. Then write the first version and start it with `surface_artifact_open` (`title`, `markdown`, `note`).
- **Existing:** `surface_artifact_open` with its `slug`. Without a slug or title the error lists the artifacts that exist; ask which one. Read `artifact.md` (its path is in the result) before you change anything.

Opening ends your turn unless a live block fails to build; fix those first with `surface_artifact_write`.

## 2. Write it

Lead with the question the artifact answers, then the evidence, then what follows from it. Make every block earn its place: a diagram where structure explains faster than prose, a live block where the user learns by **playing**: moving a parameter, comparing options, picking one. Read [references/blocks.md](references/blocks.md) before writing a block; it covers each kind, the `surface` runtime, saved values and the sandbox's limits.

Revise with `surface_artifact_write`: `edits` (exact, unique `oldText` and its replacement) for targeted changes, `markdown` to rewrite. Every write needs a `note`, one line saying what changed; the user sees it in the version history and the conversation. Write through the tool only: the page does not see changes made to `artifact.md` on disk.

A write that reports build problems leaves your turn open: fix every block it names, then end your turn.

## 3. Work the loop

Each user action arrives as a message starting `Surface · artifact ·`, followed by the artifact line (title, slug, version, path) and the values the live blocks saved. Handle it, call the tool it names, and end your turn.

| Message | Do | With |
|---|---|---|
| the user asks: … | A change: revise. A question: answer in two to five sentences, or revise when the answer belongs in the artifact. | `surface_artifact_write` or `surface_artifact_reply` |
| the `<id>` block sent: … | The user did something in the block that addresses you (picked an option, asked for a config to be written up). Treat it as their request; its `Data` is what the block attached. When the text is "The `<id>` block fails", the user hit a runtime error: fix the block. | `surface_artifact_write` or `surface_artifact_reply` |
| comments on the artifact | The user's inline comments, each quoting a passage, or naming a block and the point they pinned in it. Revise for each, then answer every comment: done, declined with why, or needs-input with your question. | `surface_artifact_write`, then `surface_artifact_doc_comments` |
| the user edited the artifact | No reply needed. Their text is now the document; read it before you next change it, and keep their wording. | none |
| the user restored vN | Same: the restored text is now the document. | none |

**Saved values** are what the user set inside live blocks (a slider, a picked option). They arrive with every message; read them as the user's current choices, and carry them into the prose when they settle a question.
