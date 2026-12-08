---
name: surface-keybindings
description: Show every keybinding a project's dotfiles define (key remappers, window managers, terminals, tmux, editors) on a live browser page as a keyboard per context, then change them through batched requests and adopt bindings from upstream projects such as Omarchy. Use when the user wants to see what keys are taken or free, change or move a binding, or compare their bindings with an upstream setup. Needs the pi-surface extension's surface_keybindings_open tool and a project extractor that prints the catalog.
disable-model-invocation: true
---

# Surface keybindings

Find and run the project’s extractor. Edit source bindings only in an approved round, then reload the catalog and report the result. Leave commits to the user.

Write page text with short sentences and concrete words: name the key, the context and what it does.

The page shows a *catalog*: every binding in every *context*, one per purpose (a keyboard layer, the window manager, the terminal, a tmux table, an editor mode). A context names the tool that serves it on each platform, such as OmniWM on macOS and Hyprland on Linux. A project-owned *extractor* reads the binding sources and prints the catalog as JSON; [references/catalog.md](references/catalog.md) defines the format. The user browses it, asks for changes key by key, and decides upstream proposals. You do the work behind its buttons.

If `surface_keybindings_open` is not available, say the pi-surface extension is not loaded and stop.

## 1. Find the extractor

For the [bundled example](references/example/README.md), set `cwd` to the directory containing `extract.mjs` and pass `["node", "extract.mjs"]` as the command. The installed example is read-only; copy it before trying edit requests.

Look in the project's agent instructions and docs for the keybinding extractor command. In a dotfiles repository it usually sits beside the binding generators. If there is none, say so and offer to write one against [references/catalog.md](references/catalog.md); do not open the page with a hand-written catalog.

To include an upstream project's defaults, pass the extractor the upstream checkout it accepts (for Omarchy, a clone at the release tag the user runs).

## 2. Open the page

Call `surface_keybindings_open` with the directory to run in and the command as argv. It ends your turn. Tell the user only that the page is up, plus any binding the tool reports as changed since the last load.

## 3. Serve page requests

Each request arrives as a message starting `Surface · keybindings ·`. Handle it, call the tool it names, and end your turn.

| Request | What to do | Publish with |
|---|---|---|
| change requests, round N | Apply each request in the binding sources, per [Change requests](#change-requests). | `surface_keybindings_request_update`, once, covering every request |
| compare with an upstream | Find its current bindings, drop what the decision log already settled, and propose what is worth adopting, per [Upstream proposals](#upstream-proposals). | `surface_keybindings_proposals` |
| upstream decisions sent | Make the accepted changes as a change round would, record every decision in the decision log, then reload. | `surface_keybindings_open` |

The page's Refresh button re-runs the extractor itself; you are not involved.

## Change requests

Each request names a key in one context and platform, what it is bound to now with its source line, and the user's instruction. Earlier replies are in its thread; the last user message is what to do now.

- Edit the source that owns the binding, not a generated file. Regenerate what is generated from it and run the project's checks for those sources.
- Before binding a key, check the catalog for what it would shadow: the same chord in a context later in the stack, and the key on the other platform. Say what you displaced in the reply.
- Keep both platforms consistent unless the user asked for one. When the request is ambiguous about scope, answer `needs-input` with the question.
- Then call `surface_keybindings_request_update` once with every request in the round: `done` with what changed, `declined` with why, or `needs-input` with your question. It re-runs the extractor and returns what moved; check that list matches what you meant to change.
- Leave commits to the user.

## Upstream proposals

Propose an upstream binding only when it fills a gap (an action the user has no key for), or when the upstream's key is better than the user's for the same action and moving costs little. Skip what the user's setup already covers, even under a different chord.

For each proposal give the upstream chord as the upstream writes it, what it binds, what the user's setup does today (naming the key), and the change accepting makes, naming the exact key on each platform. Recommend `decline` when the gain does not justify relearning a key.

Every decision, including declines and their notes, goes into the project's decision log so the next comparison does not propose it again. If the project has no decision log, ask where to keep one before the first comparison.
