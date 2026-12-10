# pi-surface

Browser-based design sessions, code review, PR feedback, simplification reviews, and interactive artifacts for [Pi](https://pi.dev).
The agent works in your checkout. You compare options, read diffs, ask questions,
and send change requests from a local web page. Page actions start a turn in Pi;
the agent sends its answers back to the page.

## Install from GitHub

You need:

- Pi with a configured model. This extension is tested with Pi 1.2.0.
- Node.js 22.19 or newer and npm. Node.js 24 is recommended.
- Git and a browser. For GitHub PRs, install the [GitHub CLI](https://cli.github.com/)
  and run `gh auth login`. Local reviews and design sessions do not need `gh`.

Install the extension and its skills:

```sh
pi install git:github.com/napisani/pi-surface
```

Pi clones the repo and installs its dependencies. The package's `prepare` script
builds the browser pages. There is no npm package to install and no separate web
server to start.

Restart Pi, or run `/reload` in an existing session. Then start a workflow from
the project you want the agent to work on:

```text
/skill:surface-code-review Review my uncommitted changes against HEAD.
```

The agent opens the review page. If the browser does not open, copy the local URL
shown below Pi's editor. Keep Pi running while you use the page.

To install for one project instead of your user account, run this in that project
and approve Pi's project trust prompt when asked:

```sh
pi install --local git:github.com/napisani/pi-surface
```

Update or remove a GitHub install with:

```sh
pi update git:github.com/napisani/pi-surface
pi remove git:github.com/napisani/pi-surface
```

Run `/reload` after an update. You can pin an install to a commit by appending
`@<commit-sha>` to the Git source. A pinned install stays at that commit.

## Use the workflows

The bundled skills are explicit commands. Invoke one with `/skill:name`; they do
not run automatically based on your prompt. These shortcuts open the page without
a model turn:

| Command | Opens |
|---|---|
| `/surface review --uncommitted` | Staged, unstaged and untracked work against HEAD |
| `/surface review --branch [base]` | Working tree against the base branch’s merge base |
| `/surface forge --draft <file.md>` | An existing draft for approval, without a design interview |
| `/surface annotate <file.md>` | A read-only Markdown snapshot for comments |
| `/surface annotate --last` | The last Pi reply with text, for comments |

Quick annotations live in the Pi session, not in an artifact directory. They
never edit the source. An imported Forge draft can be revised in Surface;
approval records a verdict and does not start implementation.

### Review code

```text
/skill:surface-code-review Review this branch against main.
```

Browse split or unified diffs, filter the file tree, and select lines to ask a
question or request a change. Send change requests in batches; the agent edits
your checkout and reports the result on the page. You can also request a review
with findings or a guided walkthrough. The walkthrough opens on why the change
exists, what it changes and an overview diagram, then steps through the code one
idea at a time: each step's explanation and diagram sit above split diffs of
just the hunks it covers, and the overview lists the files no step reaches.
Each finding comes triaged (fix now, fix now while expanding scope, defer, or
skip) and scored on a radar covering the issue and its fix. Findings whose fix
you requested show whether it is queued, in progress, or applied.

For a GitHub PR, give the skill a PR URL or number. Your own PR can use a live
checkout for edits. Reviews of someone else's PR use a worktree pinned to the
PR head. The agent drafts GitHub comments; you choose when to post them.
**Review PR** in the header approves, requests changes or comments on the PR
as a whole, with an optional comment.

![Code review page with an implementation file tree, split diff, and inline GitHub discussion](docs/images/review.png)

### Review PRs requested from you, or your own

```text
/skill:surface-pr-review-inbox
```

See open GitHub.com PRs in two lists, across repositories or filtered by
`owner/repo`: PRs that directly request the signed-in `gh` account's review,
and that account's own open PRs, drafts included, for reviewing your own work
before others do. The inbox shows GitHub's review decision, draft PRs, and your
local comment drafts. Stacked PRs show their place, such as **Stack 2 of 3**,
bottom first; click it to open another PR in the stack. A PR based on a branch no
listed PR owns shows **on _branch_**. The **Author** filter narrows both lists to
one author without refetching. Click a PR to open the same Files, Review, Walkthrough,
and Comments tabs. **Inbox** returns to the lists; **`;fP`** jumps straight to
another PR in either list. On your own PR, **Review PR** can only comment:
GitHub refuses an approval or change request from the author.

Reviews in the inbox are read-only. Surface fetches commits into bare Git
repositories under `~/.cache/pi-surface/review-inbox/`; it never switches or
creates a checkout. Refresh the inbox for new commits. Older snapshots keep
their walkthroughs, findings, and drafts under **Other saved snapshots**.
Only **Post** and **Review PR** send anything to GitHub.

### Coordinate a stack of PRs

`/skill:surface-stack-coordinator owner/repo#123` opens the chain containing
that PR, in landing order. Use a separate coordinator session and one local
worktree, tmux session and Pi agent per PR. Refresh reads GitHub and muxsy;
reopen with a seed to discover a changed stack. The page does not enqueue
or land PRs.

Select a row to see its checks, reviews, unresolved threads and merge gate, or
ask its owner to open live review or feedback. When the owner reports the page URL,
**Review** and **Feedback** links appear beside that PR in the landing order.
Click a link to visit the page without sending another prompt; launch again
if the owning session restarts its page server. A merge or rebase cascade
updates the selected branch and its descendants, in order. Each owner's Pi
needs the corresponding `merge-parent-into-branch` or `rebase-from-parent`
skill. Stop prevents further steps, not an update already sent.

### Design a change

```text
/skill:surface-forge-solution Design a per-project cache for this CLI.
```

Compare options with pros, cons, scored trade-offs, and diagrams or code diffs.
Ask follow-up questions before deciding. The overview tracks decisions and shows
a draft technical spec. Request an RFC if you need a separate design document
for reviewers.

Forge is design-only. The agent writes final drafts under `.scratch/` and asks
you to approve them on the page. It does not implement the design.

![Forge page comparing cache isolation options with ER diagrams, trade-off scores, and a follow-up question](docs/images/forge.png)

### Plan a large change

```text
/skill:surface-plan-large-change Plan the move to per-tenant usage metering.
```

For an effort too big for one session. Name the destination, then work a map of
questions: the agent puts options on the ones you decide, and runs research and
spikes (each approach built in its own worktree) as subagents while you decide
others. Fog marks what you can see coming but cannot ask yet. Once the route is
clear, the agent draws the current and target architecture and breaks the work
into slices you approve, each with a brief someone can build from. It writes an
RFC, an architecture doc and a decision log for team buy-in, and a slice can go
to a forge session for its own design.

Plans live outside the checkout, under `surface.plans.root` in Pi's settings
(default `~/Work`), then the repository's name and the plan's slug, so they
outlast sessions and every worktree of a repo shares them. `state.json` is the
source of truth; `map.md`, `decisions/`, `slices/` and `architecture.md` beside
it are regenerated on every change. Sessions building a slice report back with
the `surface_plan_slice_report` tool, which every session has. One session edits
a plan at a time; another opens it read-only until it takes over.

### Rich documents

Plan artifacts, slice briefs, node findings, forge drafts and artifacts open as
Notion-style documents (Milkdown Crepe). Read or switch to Edit: your edits save
into the document and its file, and the agent hears which sections you changed.
Select a passage to comment. Each comment sits in the margin level with its
passage, joined to it by a line; comments queue there and go to the agent as one
batch, which revises the document and answers each one. Resolved comments fold
to one line. Fenced `mermaid`, `wireframe` and JSON `graph`, `matrix`,
`stateMachine`, `archDiff` and `heatmap` blocks draw as live pictures inside the
document.

### Artifacts

```text
/skill:surface-artifact Explore how big the session cache needs to be.
```

For iterating on an idea beyond code: an architecture, an interface, an
analysis, a chart. The agent writes one document that mixes prose and diagrams
with live blocks: fenced `tsx:<id>` React components (bundled on your machine
with esbuild) and `html:<id>` pages, each in a sandboxed iframe with no network.
Drag a block's sliders and its values are saved with the artifact; a button in a
block can send the agent a request; **Pin a comment** drops a comment on a point
inside a block. Ask for changes from the box at the bottom of the page. Every
revision, the agent's or yours, is a version you can read or restore. Select an
earlier version and choose **Compare** to see its Markdown changes.

Artifacts live outside any checkout, under `surface.artifacts.root` in Pi's
settings (default `~/Work/artifacts`), one directory per slug: `artifact.md`,
`versions/` and `state.json`. Any session reopens one by its slug.

### Second opinions

On a plan's nodes, map, architecture, slices and artifacts, a forge question or
draft, or a code review's findings and walkthrough, ask another model to review
what the agent wrote. Pick the reviewer from the models Pi can run and a review
prompt. Triage what it finds, send the accepted findings back to the original
author for corrections, rule on the ones the author declines, and see what
changed. A review can run up to three passes.

### Work through PR feedback

```text
/skill:surface-pr-feedback Work through the review comments on my branch's PR.
```

Read each comment beside its code and the agent's analysis. Choose fix, respond,
or skip, then send fixes as a batch. Review the resulting diff, request commit
proposals, and use the page's Commit and Push buttons when ready. Reply drafts
stay on the page until you post them.

You can also paste feedback into Pi chat without a GitHub PR.

![PR feedback page with reviewer threads, code context, a queued fix, and the agent's analysis](docs/images/feedback.png)

### Reduce entropy

```text
/skill:surface-reduce-entropy src/config/
```

The agent looks for simplifications in a path or in your current changeset,
including ones that drop a requirement: a format nobody sends, an option nobody
sets, a layer with one user. Each finding says what it gives up and who would
notice, ordered from no concession to a feature removed. Accept or decline each
one beside its before/after code, pros and cons, and a radar against keeping the
code; the overview adds up the lines and concepts removed. When every finding is
decided, press **Send decisions to the agent**. The agent writes the accepted
ones to a plan under `.scratch/` and leaves the code alone.

### Keybindings

```text
/skill:surface-keybindings
```

The agent runs your project's keybinding extractor and shows every binding as a
keyboard per context: remapper layers, the window manager, the terminal, tmux
tables. Pick a platform and a modifier combination to see which keys are taken,
which are free, and which only forward a chord nothing receives. Select a key to
follow it through the stack, compare it with the other platform, and queue a
change request; send the batch when ready. **Compare with** an upstream such as
Omarchy asks the agent for bindings worth adopting, which you accept, decline or
defer. The extractor's output format is in
[references/catalog.md](skills/surface-keybindings/references/catalog.md). Try the
[bundled example](skills/surface-keybindings/references/example/README.md) without
writing a project extractor.

These screenshots use the included demo fixtures, not a private repository or a
live GitHub PR.

## Keyboard navigation

Press **`;`** and pause for which-key hints. **`;fk`** searches commands, **`;fe`**
picks a view, and **`;v?`** composes a question about the current context.
In diffs, **`]g` / `[g`** (also **`]c` / `[c`**) move between hunks across files.
Typing in an editor never activates navigation; Escape leaves it without losing
its draft. The **Keys** button lists the commands and effective bindings.

See [Keyboard behavior](BEHAVIOR.md) for workflow defaults, user overrides in
`~/.pi/agent/surface-keybindings.json`, and the shared command interface.

## Sessions and local access

Use `/surface` to reopen the session's pages, or `/surface forge`,
`/surface review`, and `/surface feedback` to open one workflow.
`/surface stop` shuts down the page server and keeps the session's state; the
next `/surface` starts a new server at a new URL.
`/surface open` opens or reopens the workflow you used last (`/surface open
review` picks one), starting the server again if it was stopped.

Pages open in your default browser (`open` on macOS, `xdg-open` elsewhere). To
use another program, set `surface.browser` in Pi's `settings.json`, globally or
per project. `{url}` in `args` becomes the page URL; without it the URL is
appended. The command runs directly, not through a shell. For example, to open
pages with `terminal-browser` in a new window of the current tmux session:

```json
{
  "surface": {
    "browser": {
      "command": "tmux",
      "args": ["new-window", "-n", "surface", "terminal-browser", "open", "{url}"]
    }
  }
}
```

Every page open uses this setting: the one an opening tool triggers,
`/surface`, and `/surface open`.

Workflow state lives in Pi's session log. Resuming a session restores its page
state. Diffs and file contents come from the checkout or the review inbox cache,
so keep the corresponding files available. The server gets a new URL when the session restarts; use the current
URL in Pi rather than an old bookmark.

The server binds to `127.0.0.1` and checks a per-session URL token, the request
host, and the origin of page actions. Treat the URL as private. pi-surface does
not host your code on an external service. The agent still uses your configured
Pi model, and GitHub actions use your `gh` credentials.

The page requires your click to post GitHub comments or replies, resolve threads,
commit, or push. This controls the page's actions, not the agent's other shell or
editing tools.

Browser auto-open supports macOS and Linux. On another platform, open the URL
manually. The browser must be able to reach the machine running Pi's loopback
server.

## Use a local clone

If you want to inspect or edit the extension before installing it:

```sh
git clone https://github.com/napisani/pi-surface.git
cd pi-surface
npm ci
pi install "$PWD"
```

`npm ci` also builds the browser pages. Pi loads a local install from that
checkout without copying it. After pulling updates, run `npm ci` there again,
then `/reload` in Pi. After editing browser code, run `npm run build` and refresh
the page.

For a single Pi invocation without saving an install:

```sh
pi -e /absolute/path/to/pi-surface
```

Run Pi from the project you want to work on, not from the extension's checkout.

## Development

```sh
npm ci
npm run check
npm run lint
```

`check` runs TypeScript checks, bundles the pages, and runs the host, workflow,
and component tests. Tests use temporary Git repositories and a fake `gh`.
They do not call a model or GitHub.

Preview a page with demo data and scripted agent replies:

```sh
node scripts/dev-server.ts
DEV_WORKFLOW=forge node scripts/dev-server.ts
DEV_WORKFLOW=review-inbox node scripts/dev-server.ts
DEV_WORKFLOW=feedback node scripts/dev-server.ts
DEV_WORKFLOW=entropy node scripts/dev-server.ts
DEV_WORKFLOW=keybindings node scripts/dev-server.ts
DEV_WORKFLOW=artifact node scripts/dev-server.ts
```

Each command prints a local URL. The default page is a local code review;
`DEV_WORKFLOW=review DEV_MODE=pr-live node scripts/dev-server.ts` shows the PR
review used in the screenshot. Stop each server with Ctrl-C.

Development happens in [napisani/monorepo](https://github.com/napisani/monorepo)
under `pub/pi-surface/`. CI mirrors that directory to this repository after the
pi-surface checks pass.
