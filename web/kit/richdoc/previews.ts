// Fenced blocks that render as pictures inside a document: mermaid,
// wireframes, the kit's structured visuals written as JSON, and, where the
// workflow runs them, live html and tsx blocks.
import { decodeArchitectureVisual } from "../../../src/kit/architectureVisuals.ts";
import { validateVisual, type Visual } from "../../../src/kit/code.ts";
import { parseLiveLanguage, type LiveKind } from "../../../src/kit/liveFences.ts";

/** Fence languages for the structured kinds, lowercased as editors report them. */
const JSON_KINDS = new Map<string, Visual["kind"]>([
  ["graph", "graph"],
  ["sequence", "sequence"],
  ["systemmap", "systemMap"],
  ["matrix", "matrix"],
  ["statemachine", "stateMachine"],
  ["archdiff", "archDiff"],
  ["heatmap", "heatmap"],
]);

/** The visual a fenced block draws, or an error saying why it cannot. */
export function fenceVisual(language: string, content: string): Visual | { error: string } | null {
  if (language === "mermaid") {
    return { kind: "mermaid", source: content };
  }
  if (language === "wireframe") {
    return { kind: "wireframe", source: content };
  }
  const kind = JSON_KINDS.get(language);
  if (!kind) {
    return null;
  }
  if (kind === "sequence" || kind === "systemMap") {
    return decodeArchitectureVisual(kind, content);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch (error) {
    return { error: `${kind}: not valid JSON (${error instanceof Error ? error.message : String(error)})` };
  }
  if (!(parsed instanceof Object) || Array.isArray(parsed)) {
    return { error: `${kind}: expected a JSON object` };
  }
  // SAFETY: validateVisual below checks every part this kind needs before it is drawn.
  const visual = { ...parsed, kind } as Visual;
  const problems = validateVisual(visual, kind);
  return problems.length ? { error: problems.join("; ") } : visual;
}

/** What a fenced block shows in place of its code. */
export type Fence = { kind: "visual"; visual: Visual } | { kind: "error"; error: string } | { kind: "live"; live: LiveKind; id: string; source: string };

/** A placeholder the editor put in the page, and what to render into it. */
export interface Slot {
  key: string;
  element: HTMLElement;
  fence: Fence;
}

export interface Previews {
  /** Placeholder markup for a fenced block, or null to show its code. */
  preview(language: string, content: string): string | null;
  /** Watches the editor for placeholders it adds and removes. */
  attach(root: HTMLElement): void;
  /** The placeholders in the page now; a new array whenever they change. */
  slots(): readonly Slot[];
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

function fenceOf(language: string, content: string, live: boolean): Fence | null {
  const block = live ? parseLiveLanguage(language) : null;
  if (block) {
    return { kind: "live", live: block.kind, id: block.id, source: content };
  }
  const visual = fenceVisual(language, content);
  if (!visual) {
    return null;
  }
  return "error" in visual ? { kind: "error", error: visual.error } : { kind: "visual", visual };
}

const MAX_PENDING = 100;

/**
 * The code-block view sanitizes a preview and copies it in as HTML, so a
 * rendered element would arrive as a dead snapshot. It gets a placeholder
 * instead, and the document portals React into it once it is in the page.
 */
export function createPreviews(live: boolean): Previews {
  const pending = new Map<string, Fence>();
  const listeners = new Set<() => void>();
  let slots: readonly Slot[] = [];
  let next = 0;
  let observer: MutationObserver | undefined;
  const sweep = (root: HTMLElement) => {
    const kept = slots.filter((s) => s.element.isConnected);
    const known = new Set(kept.map((s) => s.element));
    const added: Slot[] = [];
    for (const element of root.querySelectorAll<HTMLElement>("[data-surface-preview]")) {
      const key = element.dataset.surfacePreview ?? "";
      const fence = pending.get(key);
      if (fence && !known.has(element)) {
        pending.delete(key);
        added.push({ key, element, fence });
      }
    }
    if (added.length || kept.length !== slots.length) {
      slots = [...kept, ...added];
      for (const listener of listeners) {
        listener();
      }
    }
  };
  return {
    preview(language, content) {
      const fence = fenceOf(language, content, live);
      if (!fence) {
        return null;
      }
      const key = `p${next++}`;
      pending.set(key, fence);
      // The editor renders a preview on every change to its block and keeps only the last one.
      if (pending.size > MAX_PENDING) {
        pending.delete(pending.keys().next().value!);
      }
      return `<div class="surface-doc-preview" data-surface-preview="${key}"></div>`;
    },
    attach(root) {
      observer = new MutationObserver(() => sweep(root));
      observer.observe(root, { childList: true, subtree: true });
      sweep(root);
    },
    slots: () => slots,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      observer?.disconnect();
      listeners.clear();
      pending.clear();
      slots = [];
    },
  };
}
