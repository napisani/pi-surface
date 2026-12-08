# Writing the walkthrough

A walkthrough guides a newcomer through the change: a reader who has never seen this code and needs to build a mental model of it before judging the diff. The page opens on the summary and its overview diagram, then walks the steps in order. Each step shows its explanation and visual above the diff hunks it points at.

Write for the newcomer throughout. Use plain, whole sentences. Define a term the first time it appears, and name a thing by its role before its identifier: "the retry scheduler (`scheduleRetry`)". Keep text short, but never so short that the newcomer has to reread it or guess.

## Explore

Read the PR description when there is one, `git diff --stat` for the diff the request names, and the commit messages in the worktree. Then read the files that carry the change, and enough of their callers to say what problem the change solves. Generated files, lockfiles and mechanical renames rarely earn a stop. When the change mixes unrelated themes and the request names no focus, tour the main theme and say in the summary what was left out.

## Summary and overview

- `title` says what the change does, in plain words.
- `summary` has three parts:
  1. **Why**: a short paragraph on the problem or goal, and what was true before the change. This is the part a newcomer lacks most.
  2. **What changes**: a bullet list, one bullet per main piece, each a whole sentence.
  3. **The route**: one line on the order the tour takes, and anything it leaves out.
- `visual` is the overview diagram: the parts the change touches and how they connect, with changed parts labelled. Include it unless the change has a single part.

## Steps

Each step is a review unit: one idea in the change, with every range needed to understand it.

- 4–8 steps by default, up to 12 for a large change. One step per idea, not one per file.
- Order them the way a newcomer should walk: entry point or API first, then the core change, then what it affects, then the tests that pin it down.
- `refs` hold the step's ranges in reading order, often across files: the change, then its caller or its test. The page shows only the diff hunks each ref overlaps, so point refs at changed lines. Use `rev: "base"` for removed behavior the reader needs to see; otherwise `work` in a live review and `head` in a pinned one. A ref outside the diff shows the whole file, so keep those to context the step cannot do without.
- `title` names the idea: "Retries wait longer after each failure", not "backoff.ts".
- `body` is 3–6 sentences: what this code is for, what changed and why, and what the reader should check. It explains the code; it does not restate it.
- `visual`: give every step one when the step has structure to show. Use a flowchart for control or data flow, a sequence diagram where calls cross modules, a state machine for lifecycle changes, a data table where shapes change, an `archDiff` for before and after. Skip it only when it would restate the diff.

Every changed file that alters behavior belongs to some step. The page lists the files no step covers under "Not in the tour", so a file left out there should be one the newcomer can skip.

## Before publishing

Read every ref's lines from the worktree. Then reread the summary and each body as the newcomer: every term is defined before use, every claim points at code in a ref, and every step's visual matches its code.
