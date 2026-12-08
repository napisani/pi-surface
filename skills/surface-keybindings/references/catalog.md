# Keybinding catalog

The extractor prints one JSON object on stdout. The page rejects output that does not match this shape.

```ts
{
  version: 1,
  generatedAt: string,            // ISO time
  contexts: Context[],
  bindings: Binding[],
  upstreams: { id, label, version? }[],   // upstream projects the extractor read
}

Context = {
  id: string,                     // e.g. "kanata:tab", "hyprland", "tmux:prefix"
  label: string,
  layer: number,                  // lower layers see a keypress first
  group: string,                  // rail heading, e.g. "Kanata", "Desktop", "Terminal"
  platforms: ("macos" | "linux")[],
  trigger?: string,               // how the context is entered, e.g. "hold Tab"
  prefix?: string,                // written before each chord, e.g. "Tab+Q"; "Prefix" reads as "Prefix h"
  tools: { label, platforms }[],  // what serves the purpose on each platform, e.g. OmniWM on macOS
  note?: string,
}

Binding = {
  id: string,                     // stable across runs: the page diffs catalogs by id
  context: string,
  key: string,                    // one spelling for every source, see below
  mods: ("Ctrl" | "Alt" | "Shift" | "Super")[],   // in that order
  action: string,                 // what it does, in plain words
  actionId?: string,              // the action, shared by every binding that performs it on any tool or platform
  emits?: { key, mods },          // the chord it sends on to later contexts
  platforms: ("macos" | "linux")[],
  origin: { kind: "mine" } | { kind: "upstream", name, version? },
  inactive?: string,              // why it is not live: overridden, removed, layout-only
  source?: { path, line },        // repository-relative
}
```

## One context per purpose

Name contexts by what they do, not by the program that does it. When two tools serve the same purpose on different platforms (a tiling window manager on macOS and another on Linux), emit one context with both in `tools` and each binding's `platforms` set to the platform its tool runs on. The page's platform switch then shows each tool's bindings in the same place.

Give bindings that perform the same action the same `actionId`, whichever tool or platform they belong to: the page matches a purpose's other platform by action, since the tools use different chords for it.

## Keys

Letters are upper case (`A`), digits and punctuation are the unshifted character (`5`, `;`, `'`, `` ` ``), and a shifted symbol is Shift plus its base key (`%` is Shift+`5`). Named keys: `Space`, `Return`, `Tab`, `Escape`, `Backspace`, `Delete`, `Left`, `Right`, `Up`, `Down`, `Home`, `End`, `Print`, `Caps Lock`, `Fn`, `Left Ctrl`, `Left Super`, `Right Alt`. Keys outside this set (mouse buttons, media keys) are listed below the keyboard drawing.

## Forwarding

A binding that only sends a chord on (a remapper layer key, a terminal escape sequence) has `emits` and no `actionId`. The page follows the chord to the first later context that binds it, and shows a forward that lands nowhere as open rather than taken.
