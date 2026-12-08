---
name: surface-forge-solution
description: A guided design session on the pi-surface browser page that ends in an implementation-ready typed tech spec, plus a reviewer-ready RFC whenever the user asks for one. Highest-leverage questions first, then exhaustive frontier rounds, every option shown with its trade-offs, pros and cons, and visuals, and the final drafts approved on the page. Writes only ephemeral drafts to .scratch/. Needs the pi-surface extension.
disable-model-invocation: true
---

# Surface Forge Solution

Start by reading the code and framing the design. Write only the spec or RFC under `.scratch/`. Stop on approval; do not implement. To review an already written draft without an interview, use `/surface forge --draft <file.md>`. Revisions to that snapshot do not edit the imported file.

Turn an idea into an implementation-ready **tech spec** through a design session with two strands:

1. **Interview**: highest-leverage questions first, then exhaustive grilling. Gentle on-ramp, rigorous close. Every question follows [How to ask](#how-to-ask).
2. **Ephemeral drafts**: the tech spec, and the RFC when requested, are written to `.scratch/`, never committed. They exist to hand the design on — to an implementing agent or to reviewers — then die.

This skill is **design-only** and **project-agnostic**. Do not implement, scaffold, or write production code at any point. The throwaway drafts are the *only* things this skill writes to the repo; publishing them anywhere is the user's move. The session ends when the drafts are approved.

## Deliverables

- **tech spec**, always: a typed call-stack handoff an implementing agent can execute. Format: [references/spec-format.md](references/spec-format.md).
- **RFC**, on request: a design doc reviewers can judge in one sitting — key decisions, alternatives, sketches, rollout. Format: [references/rfc-format.md](references/rfc-format.md).

Never ask up front whether to write an RFC. The user can request or withdraw one at any point: in chat, with the page's RFC toggle (arriving as a `Surface · forge · RFC` message), or with Approve and write an RFC when approving the spec. When it is requested in chat, record it with `surface_forge_rfc` so the page shows it. A request mid-session adds the RFC's extra branches to the design tree (see [Phase 2](#phase-2--grill-frontier-rounds)); they join the next round.

## The page

Every question reaches the user on the forge page, a live browser page served by the pi-surface extension, through `surface_forge_ask` and `surface_forge_reply`. If `surface_forge_ask` is not available, say the pi-surface extension is not loaded and stop rather than asking in prose. The final drafts are approved on the page too.

## Form and deliver options

Before proposing or revising an option, read [Writing Forge options](references/options.md) for lenses, scoring, spec impact, and what to submit in each round. Ask questions on the page. Keep the round open until the user settles it.

### Interim drafts

The page has two views. Questions is for answering one decision at a time. Overview shows the whole design: the decision map, the net effect on the spec, and a draft tech spec or RFC built from the decisions so far. The user can ask for a draft at any point in Phase 1 or 2. The request arrives as a `Surface · forge · draft requested` message that lists every decision's status.

- Read the format reference, then write the whole draft from the decisions made so far. Write every section the decisions already support.
- Mark each gap where the text goes: `TBD(D4): what is missing` when it waits on an open or deferred decision, or `TBD: what is missing` when no question covers it yet. A section that cannot be written yet keeps its heading and holds only its TBD lines.
- Post it with `surface_forge_draft` and end the turn. It answers no question and writes no file; open questions stay open.
- Each `TBD:` with no decision id is a gap in the design tree. Add it to the next frontier round.

### Follow-ups

The user can question any question before answering it. Follow-ups arrive as `Surface · forge · follow-up` messages, so the question needs no dedicated follow-up option.

- **Triggers.** A free-text answer or message that reads as a question or a request for clarification, not as a decision. If it is ambiguous, treat it as a follow-up — a wrongly recorded decision costs more than one extra turn.
- **Answer it.** Briefly, with a fresh visual when that is what clarifies. If it needs a codebase fact, look it up (sub-agent if large) rather than guessing. Reply with `surface_forge_reply`, revising the option there if the answer changes it.
- **The question stays open** on the page until the user answers or defers it.
- **A follow-up that exposes a missing decision** goes back into the design tree as a new question, rather than being resolved inside the answer.
- **In a batched round**, answers already given to the other questions stand; only the questioned one is re-asked, alongside any new frontier it unlocked. A follow-up never counts as the round's answer.

### Second opinions

The user can ask another model to review a question's options or a draft. The messages say what to run:

- **second opinion On**: run the review as a read-only subagent on the named model with the given prompt, and publish its findings unchanged with `surface_forge_opinion` (with the run id). Do not act on them; the user triages first.
- **corrections**: you are the author. Apply each accepted finding, revising options with `surface_forge_reply` or the draft with `surface_forge_draft`, then report done or declined per finding, with the text before and after, in one `surface_forge_opinion_update`.
- **question about On.k**: answer in its thread with `surface_forge_opinion_update` `replies`.

A second opinion never changes an answer the user gave.

### Comments and edits on drafts

The Overview renders each draft as a document the user can comment on and edit.

- **comments on the tech spec / RFC**: each comment quotes the passage it is about. Revise the draft for each and republish it with `surface_forge_draft`, then answer every comment with `surface_forge_doc_comments`: done, declined with why, or needs-input with your question.
- **the user edited the tech spec / RFC**: their text is now the draft. Write it to the draft's file so the two match, and keep their wording when you next revise it.

Fenced ` ```mermaid ` blocks, ` ```wireframe ` blocks, and ` ```graph `, ` ```matrix `, ` ```stateMachine `, ` ```archDiff ` and ` ```heatmap ` blocks holding one JSON object of that visual's fields draw as pictures inside a draft.

## Phase 1 — Frame (highest-leverage questions first)

Understand the problem before interrogating the design.

- **Explore first, ask second.** Read the relevant code, docs, and recent commits before asking anything. Never ask the user for a fact you can look up — their time is for *decisions*, not facts.
- **Scope check before detail.** If the request spans multiple independent subsystems, say so immediately and help decompose into sub-projects (what are the pieces, how do they relate, what order). Then forge the first sub-project; each gets its own session. Don't spend questions refining details of something that needs decomposition first.
- **One question at a time**, and only the questions that most change the design: purpose, constraints, success criteria. Ask each per [Form and deliver options](#form-and-deliver-options) with a recommendation. Zoom out when an answer implies a broader concern than the question asked — surfacing that is the point of this phase.
- **Propose 2–3 materially different approaches** once the problem is understood. Materially different means they differ in interface shape, seam placement, ownership, call stack, or module boundaries — not just names. Ask this as one question: one option per approach, its visuals showing its call stack or seam placement. Lead with your recommendation and why. YAGNI ruthlessly.

When the user picks a direction, the shape is settled — switch to Phase 2. Don't linger here polishing; the grill will catch what framing missed.

## Phase 2 — Grill (frontier rounds)

Now close every gap. Map the chosen design as a **design tree**: every decision branches into the decisions that hang off it. Work it in **rounds**.

The **frontier** is every decision whose prerequisites are settled — askable *now* without guessing at unheard answers. Ask the whole frontier as one round and wait for answers before the next.

- **Post the whole frontier in one `surface_forge_ask` call.**
- A question that depends on another question still open this round belongs to a *later* round.
- **Facts are your job, decisions are the user's.** When a frontier question needs a fact from the codebase or environment, dispatch a sub-agent to find it instead of asking. Don't block the round on it — only downstream questions wait; ask the rest of the frontier now.
- Aim the tree at what the spec will need (the outline in [references/spec-format.md](references/spec-format.md)). The frontier is empty only when you could fill every section without inventing: domain types and state model, interfaces and APIs, expected failure types, seams and adapters, call stacks from entrypoint to side effect, failure/retry/cancellation/idempotency behavior where reachable, files to touch, and what "done" means (the test plan).
- **When an RFC is requested**, also aim at what it needs beyond the spec (the template in [references/rfc-format.md](references/rfc-format.md)): measurable goals and non-goals when scope needs pinning, what would reopen each rejected approach, and — for project designs — rollout, observability, and phase order. A request after the frontier emptied reopens it for those branches only.

Done means empty frontier: every branch visited, nothing silently assumed.

## Phase 3 — Write the drafts

Read each draft's format reference before writing it.

- **tech spec**, always: follow [references/spec-format.md](references/spec-format.md). The essence: TypeScript pseudocode defines contracts, APIs, and data flow; prose explains why; alternatives considered get a short section recording what was compared during framing; include the RGR TDD test plan (vertical red-green-refactor slices per behavior — that section is what makes the spec directly executable by an agent). Write it to `.scratch/specs/YYYY-MM-DD-<topic>.md` in the repo root.
- **RFC**, when requested: follow [references/rfc-format.md](references/rfc-format.md), which says how the session's decisions map onto its sections. It describes the same design as the spec at sketch depth, so the two never disagree. Write it to `.scratch/rfcs/YYYY-MM-DD-<topic>.md` in the repo root.

Then, for each draft:

- The draft must stay out of git. Check with `git check-ignore -q .scratch`; if not ignored, append `.scratch/` to `.git/info/exclude` (local-only, never committed) rather than editing the repo's `.gitignore`.
- Post each draft with `surface_forge_draft` (`final: true`, `path` set to the file) so the Overview shows it with Approve and Request changes.
- Self-review before handing it over: scan for placeholders/TBDs (an RFC's page-header blanks excepted), internal contradictions, requirements interpretable two ways, and scope too big for one implementation pass. For an RFC, also check every section against its budget. Fix inline.
- End your turn; the user reviews on the page. A `Surface · forge · … changes requested` message carries what to change: revise the file and post it again with `final: true`. When no RFC was requested, the page also offers Approve and write an RFC; that message asks you to run any RFC-only grilling still open, then write the RFC and post it the same way. The drafts are done when the message says every draft is approved.

## End state

The approved drafts **are** the deliverable. Do not implement, do not invoke an implementation skill, do not publish the RFC, and do not ask "want me to implement this now?" — the user decides separately when and how to build or circulate them. Close by stating each draft's path so any future session can be pointed at it.
