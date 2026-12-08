// The `surface` module a live TSX block imports. It runs inside the sandboxed
// view, over the window.surface bridge the sandbox bootstrap installs.
import { useCallback, useSyncExternalStore, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import type { Json } from "../../../src/host/decode.ts";

interface Bridge {
  state: Readonly<Record<string, Json>>;
  setState(key: string, value: Json): void;
  send(text: string, data?: Json): void;
  subscribe(listener: () => void): () => void;
  reportError(message: string): void;
}

declare global {
  interface Window {
    surface: Bridge;
  }
}

const readState = () => window.surface.state;
const subscribe = (listener: () => void) => window.surface.subscribe(listener);

/**
 * A value the block keeps across reloads, like useState. The agent sees it on
 * its next turn, so use it for choices the user makes: a picked option, a
 * threshold, a filter.
 */
export function useBlockState<T extends Json>(key: string, initial: T): [T, (next: T) => void] {
  const state = useSyncExternalStore(subscribe, readState);
  // SAFETY: only this hook writes the key, always with a T.
  const value = key in state ? (state[key] as T) : initial;
  const set = useCallback((next: T) => window.surface.setState(key, next), [key]);
  return [value, set];
}

/** Wakes the agent with a message from the block, e.g. when the user picks a design. The page rate-limits it. */
export function sendToAgent(text: string, data?: Json): void {
  window.surface.send(text, data);
}

/** Renders the block's default export; the bundle's entry calls it. */
export function mountBlock(Block: ComponentType): void {
  const root = document.getElementById("root")!;
  createRoot(root, {
    onUncaughtError(error) {
      const message = error instanceof Error ? error.message : String(error);
      window.surface.reportError(message);
      root.textContent = message;
      root.style.cssText = "color:var(--crit);font:12px var(--mono);white-space:pre-wrap;padding:12px";
    },
  }).render(<Block />);
}
