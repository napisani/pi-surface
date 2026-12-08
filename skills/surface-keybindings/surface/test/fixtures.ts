import { readFileSync } from "node:fs";
import type { Catalog } from "../catalog.ts";
import type { ProposalInput } from "../state.ts";

/** A real catalog: Kanata, Omarchy 4.5, OmniWM, kitty and tmux from one dotfiles checkout. */
export const CATALOG_PATH = new URL("catalog.json", import.meta.url).pathname;

export function catalog(): Catalog {
  // SAFETY: the fixture is the extractor's own output, checked by the tests that load it.
  return JSON.parse(readFileSync(CATALOG_PATH, "utf8")) as Catalog;
}

export const omarchyProposals = (): ProposalInput[] => [
  {
    id: "U1",
    title: "Adopt a files key",
    chord: "SUPER + SHIFT + F",
    upstreamAction: "File manager",
    yours: "Nothing opens files; Tab+F is the launcher and Tab+E sends Super+E on Linux, which nothing binds.",
    suggestion: "Bind Tab+E to the file manager on both platforms: Finder on macOS, Nautilus on Linux.",
    recommended: "accept",
  },
  {
    id: "U2",
    title: "Lock the screen from the Tab layer",
    chord: "SUPER + CTRL + L",
    upstreamAction: "Lock system",
    yours: "Ctrl+Cmd+Q locks macOS; on Linux only Omarchy's Super+Ctrl+L, which Tab cannot send.",
    suggestion: "Bind Tab+Q+Escape to lock on both platforms.",
    recommended: "accept",
  },
  {
    id: "U3",
    title: "Clipboard history",
    chord: "SUPER + CTRL + V",
    upstreamAction: "Clipboard manager",
    yours: "Tab+Q+V is free on both platforms; macOS has no clipboard history app declared.",
    suggestion: "Bind Tab+Q+V to clipboard history: Omarchy's manager on Linux, Raycast's on macOS.",
    recommended: "decline",
  },
];
