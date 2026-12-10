# pi-surface

Pi extension that hosts skill-defined browser workflows. One loopback server
per session serves a page per workflow; page actions come back to the agent
as `Surface · <workflow> ·` messages that start a turn, and the agent answers
through that workflow's `surface_<workflow>_*` tools.

Workflows today:

| Skill | Workflow | Opening tool |
|---|---|---|
| `surface-forge-solution` | `forge`: design decisions, drafts and their approval | `surface_forge_ask` |
| `surface-code-review` | `review`: diffs, change requests, findings, walkthrough, GitHub comments | `surface_review_open` |
| `surface-pr-review-inbox` | `review-inbox`: PRs requesting your review and your own open PRs, as independent pinned reviews | `surface_review_inbox_open` |
| `surface-stack-coordinator` | `stack`: PR readiness and serialized parent updates in per-PR muxsy sessions | `surface_stack_open` |
| `surface-pr-feedback` | `feedback`: triage, fix rounds, commits, pushes, replies | `surface_feedback_open` |
| `surface-plan-large-change` | `plan`: a multi-session plan's map of decisions, architecture, slices (exported to beads or Linear), artifacts | `surface_plan_open` |
| `surface-reduce-entropy` | `entropy`: simplification findings to accept or decline, their trade-offs, net effect | `surface_entropy_findings` |
| `surface-keybindings` | `keybindings`: a project's keybinding catalog as a keyboard per context, change rounds, upstream proposals | `surface_keybindings_open` |
| `surface-artifact` | `artifact`: a markdown document with live html/tsx blocks, iterated on through comments, pins, block messages and versions | `surface_artifact_open` |

## Layout

- `src/host/` — no Pi imports: JSON Patch subset (`patch.ts`, including the
  copy-on-write `applyPatchImmutable` the page uses), typed pointers
  (`ptr.ts`), `Store`, the workflow contract (`workflow.ts`), TypeBox decoding
  of page input (`decode.ts`), the `Surface` that runs workflows and replays
  their state (`surface.ts`), the server (`server.ts`), and the command runner
  (`runner.ts`).
- `src/kit/` — shared Node-side pieces workflows build on: state helpers for
  threads, tasks, request rounds and GitHub drafts; code refs, revisions and
  visuals (including the wireframe parser and the sandboxed-view document);
  option validation; second opinions (`opinion.ts` state and agent messages,
  `secondOpinions.ts` what a workflow mounts: page actions, agent tools, and
  the scope and `commitOpinions` it supplies);
  document comments and edits (`docText.ts` text-quote and block anchors,
  `docComments.ts`, `docActions.ts`, `docTools.ts`, `docEdits.ts`); live
  blocks (`liveFences.ts` parsing, `liveActions.ts` saved values and block
  messages, `liveBlocks.ts` the esbuild TSX bundler); directories under a
  settings root (`dirs.ts`); git helpers and the blob route; TypeBox schemas;
  prop types for the component catalog. `src/kit/review/` owns review state,
  actions, tools, and GitHub comment handling for both review skills.
- `web/kit/RichDoc.tsx` — the Notion-style document: read and edit modes on
  Milkdown Crepe with markdown as the source of truth, inline comments that go
  to the agent as a batch, and fenced `mermaid`, `wireframe` and JSON visual
  blocks (`graph`, `matrix`, `stateMachine`, `archDiff`, `heatmap`) drawn live.
  Mermaid diagrams zoom, pan and open full screen in `DiagramViewer`, whose
  pan/zoom math is the pure `diagramView.ts`.
  `DocMargin` places each comment card level with its passage
  (`richdoc/marginLayout.ts`, pure and tested) and draws the connectors. With
  the `live` prop, `html:<id>` and `tsx:<id>` fences run as `LiveBlock`s in
  `SandboxedView`; the TSX runtime blocks import as `surface` is
  `web/kit/sandbox/runtime.tsx`, bundled per block, never into the page.
- `web/kit/` — the React page kit: `shell.tsx` (`mountWorkflow`: the state
  stream, the store, toasts, the outer error boundary), `store.ts` (the page
  store, `SurfaceProvider`, `createSurfaceHooks<S, A>()`, `usePending`),
  `hooks/` (blob and diff loading, URL-hash and localStorage state, jumping a
  `CodeView` to a line), the shared keyboard module and which-key/picker UI,
  `primitives/` (Button,
  Badge, Card, Panel, Row and the other building blocks), `theme.css`, and
  the dev-task components (diffs and code refs, file tree, markdown, visuals,
  threads, rounds, drafts, findings, tour, commit plans, scored options,
  second opinions). Visuals include graphs on one layered layout
  (`graphLayout.ts`), matrices, heatmaps, state machines, architecture diffs,
  wireframes and sandboxed agent-built views.
  One exported component per PascalCase `.tsx`, each with its own
  `.module.css`. `web/kit/review/` renders the shared review workspace. The
  standalone review opens a checkout; the inbox owns the queue and snapshot
  navigation. Both skills link to the review rubrics in `docs/review/`.
- `skills/<skill>/surface/` — one workflow each: `workflow.ts` (definition
  and tools), `state.ts`, `actions.ts` (TypeBox schemas for page actions and
  what each does), `session.ts`, workflow-only git/gh calls, `web/` (the page:
  `main.tsx`, `hooks.ts` with the workflow's typed `useSelect` and `usePost`,
  and its components, composed from the kit) and `test/`.
- `extension/index.ts` — Pi wiring: tool registration and activation,
  replay on resume, `/surface` (plus `/surface open`, which reopens the
  workflow used last, and `/surface stop`, which closes the server until
  `/surface` or an opening tool starts it again), opening pages with the
  `surface.browser` setting (`extension/browser.ts`), the message renderer,
  and the raw page URL of
  each workflow with state, shown under the editor (resume starts the server
  to show it). The package manifest declares both the extension and its skills;
  `pi install` loads them together. `prepare` builds the browser bundles even
  when Pi installs only production dependencies, so esbuild is a runtime
  dependency.
- `scripts/dev-server.ts` — one workflow's page with fixtures, a fake `gh`
  and a scripted agent; no Pi, no GitHub. `DEV_WORKFLOW` picks it.
- `scripts/smoke-rpc.ts` — real Pi and a real model; `SMOKE_WORKFLOW` picks it.

## Adding a workflow

Add `skills/<skill>/SKILL.md` and `skills/<skill>/surface/` with a
`workflow.ts` that exports `defineWorkflow({...})`, add it to `WORKFLOWS` in
`extension/index.ts` and a `<id>=skills/<skill>/surface/web/main.tsx` entry to
the `build` script, and compose its page from `web/kit/`: `main.tsx` calls
`mountWorkflow`, and `hooks.ts` calls `createSurfaceHooks<State, Action>()`.
The package discovers skills under `skills/`. A tool name, parameter, or message
prefix change needs the matching SKILL.md edit. Keep packaged skills
self-contained, with relative references and no required user-installed skills.
Exactly one tool sets `opens: true`. A component or state helper goes into the
kit when it renders a general dev concept.

## Invariants

- Every state change is a list of patch ops: applied by the workflow's
  `Store`, persisted as one `surface-ops` entry `{ workflow, ops }`, and
  broadcast on that workflow's event stream. Resume replays the active
  branch's entries per workflow, so never mutate state outside `ctx.commit`.
  A workflow with `persistence: "own"` (the plan, the artifact) writes its
  state through `ctx.save` and logs only what it passes to `ctx.remember`; its
  session's `restore()` reloads the rest after replay. The host runs saves in
  order and fails the next tool call or page action while the last one failed,
  so tools never wait for saves themselves.
- Only a workflow's opening tool, and tools marked `always` (the plan's slice
  report, which other sessions call), are declared until it opens or resume
  finds state for it; tools are never switched off during a session.
- State ops are built with typed pointers (`at<State>()(...)`) so segments and
  values are checked by `tsc`; `test/host/ptr.types.ts` guards the types.
- The server binds 127.0.0.1 only, requires the per-session path token,
  checks `Host` on every request, and `Origin` and JSON content type on every
  POST. Keep all three.
- Browser input reaches state only through the workflow's `parseAction`,
  which decodes it against that action type's TypeBox schema (`decodeAction`)
  before anything reads it. External JSON (gh output) is decoded the same way.
- Blob reads go through `src/kit/git.ts`: paths are checked before they reach
  git, revisions the page lacks are refused, and working-tree reads resolve
  symlinks and stay inside the worktree.
- Markdown from the agent or GitHub never becomes raw HTML: react-markdown
  runs without `rehype-raw`, `RichDoc` (Milkdown) renders raw HTML in markdown
  as escaped text, and `dangerouslySetInnerHTML` appears nowhere. Mermaid's
  strict-mode SVG is the one string set as `innerHTML`. `RichDoc` previews
  hand the code-block view a placeholder and mount React into it, because
  that view sanitizes and copies preview HTML, which would freeze them.
  Agent-written HTML and TSX run only in `SandboxedView` (a `view` visual or a
  live block): an iframe with `sandbox="allow-scripts"` and no same-origin,
  under a no-network content policy injected ahead of the agent's markup
  (`src/kit/sandbox.ts`), talking to the page only by `postMessage`, whose
  messages the page checks against a schema before use. Keep all four. A TSX
  block's bundle may import only React and the runtime (`liveBlocks.ts` refuses
  every other import, so a block cannot read files into its bundle).
- Mermaid in an agent tool call is parsed before the tool runs
  (`src/kit/mermaid.ts`), so a syntax error returns to the agent instead of
  reaching the page. Parsing runs in a worker thread: mermaid needs DOMPurify,
  which Node cannot run, and the stub that replaces it must never load in Pi's
  own process.
- Only a user's click writes outside the worktree: posting to GitHub,
  resolving threads, committing and pushing. Agent tools write drafts and
  proposals only.
- Diffs and file contents are never stored in state; routes read them from
  the worktree or a bare Git cache. Diff commands pin `--src-prefix=a/ --dst-prefix=b/`.
- Browser code imports only types, or modules without Node imports, from
  `src/` and workflow folders; `npm run build` fails otherwise.

### Pages

- The server's state is the single source of truth. The page store holds a
  read-only copy and changes it only by applying server deltas with
  `applyPatchImmutable`, which gives new identities only to objects on a
  changed path, so selectors and `memo` skip everything else.
- The store reaches components through a context whose value never changes;
  components subscribe with `useSelect`, whose selector must return a stable
  reference (select a slice, derive filtered arrays with `useMemo`).
- Kit components never import from a skill's workflow. The review workspace
  uses the shared review state and actions; other kit components take kit
  types as props and use only workflow-blind hooks.
- Only the Files tab's `CodeView` renders the shared patch objects from
  `usePatches`; any other pierre view renders its own copy (`privateCopy` in
  `web/kit/focusDiff.ts`), because pierre hydrates the object it renders in place.
- Every non-primitive prop passed to a pierre component is defined at module
  scope or memoized. Each diff annotation's metadata is a `LineItemRef` naming
  one item by id, and a diff item's `version` changes exactly when its
  annotations or collapsed state do (`web/kit/diffItems.ts`).
- Tabs hide with `Activity`, except the tabs holding a pierre `CodeView`,
  which hide with CSS: `CodeView` builds its viewer in a callback ref.
- When adding commands, changing keyboard behavior, or adding navigable panes,
  read [BEHAVIOR.md](BEHAVIOR.md). Register through `useCommands` and explicitly
  activate tab scopes; CSS-hidden tabs stay mounted. The shared provider owns
  the document key listener. Use page-owned `useDraft` for navigation-safe text.
- Navigation state (tab, selected item, step) lives in the URL hash, so a
  reload lands in the same place; view preferences live in localStorage under
  `surface:v1:`.
- `web/kit/theme.css` is the only global CSS of our own: custom properties, a
  reset and base element styles. Everything else is a CSS module. The one
  vendor stylesheet is the Milkdown Crepe theme `RichDoc.tsx` imports, scoped
  to `.milkdown` and recolored from our palette in `RichDoc.module.css`; the
  editor's code loads lazily from `web/kit/richdoc/`.
- React code follows the applicable rules of the `vercel-react-best-practices`
  skill in `.agents/skills/`: no barrel files, mermaid loaded lazily, one
  shared listener per global event, ternaries rather than `&&` in JSX, no
  components defined inside components, id lookups through `indexById`.

## Validation

```bash
npm ci && npm run check             # typecheck + bundle + node --test + test:web
npm run test:web                    # component tests: tsx loader, happy-dom, Testing Library
npm run lint                        # oxlint with the shared catalog (pub/lint/rules.yaml)
node scripts/dev-server.ts          # click through a page without Pi (DEV_WORKFLOW=forge|review|review-inbox|feedback|plan|entropy|keybindings|artifact)
SMOKE_WORKFLOW=review node scripts/smoke-rpc.ts   # live: spends model calls
pi -e ./extension/index.ts --skill ./skills/surface-code-review
```

Tests use temporary git repositories and a fake `gh` on `PATH`, so they
never reach GitHub. `npm test` runs `.ts` files with Node's type stripping, so
only erasable syntax is allowed there and those files must not contain JSX;
pure page logic (`lineItems.ts`, `stage.ts`, `draft.ts`, `diffItems.ts`) is
tested that way. `npm run test:web` runs `*.test.tsx` next to the components
through tsx, with `test/web/dom.ts` registering happy-dom and stubbing CSS
imports (a module's class names read back as their keys). Pierre, mermaid
and the Milkdown editor are checked by hand on the dev server, not in tests.

`tsc` resolves modules the way the bundler does (`moduleResolution: Bundler`):
Milkdown's type declarations use extensionless relative imports that NodeNext
cannot follow. Node still runs every `.ts` file directly, so a relative import
without its `.ts` extension fails the tests.

In the development monorepo, lint config is generated: edit
`pub/lint/rules.yaml` and run
`deno run --allow-read --allow-write --allow-import pub/lint/sync-lint-config.ts`
from the monorepo root, which rewrites `.oxlintrc.json` and the vendored
`tools/oxlint/anti-slop/`. Never edit those by hand. A standalone clone includes
the generated config and plugin so `npm run lint` needs no monorepo files.
