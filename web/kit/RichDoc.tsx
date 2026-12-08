// A document the user reads, edits and comments on, like a Notion page:
// markdown stays the source of truth, diagrams render inline, comments sit in
// the margin beside their passage and go to the agent as a batch. Where the
// workflow runs them, live html and tsx blocks run in a sandbox and can be
// pinned. Built on Milkdown Crepe, loaded lazily.
import "@milkdown/kit/prose/view/style/prosemirror.css";
import "@milkdown/kit/prose/tables/style/tables.css";
import "@milkdown/kit/prose/gapcursor/style/gapcursor.css";
import "prosemirror-virtual-cursor/style/virtual-cursor.css";
import "@milkdown/crepe/theme/common/reset.css";
import "@milkdown/crepe/theme/common/block-edit.css";
import "@milkdown/crepe/theme/common/code-mirror.css";
import "@milkdown/crepe/theme/common/cursor.css";
import "@milkdown/crepe/theme/common/link-tooltip.css";
import "@milkdown/crepe/theme/common/list-item.css";
import "@milkdown/crepe/theme/common/placeholder.css";
import "@milkdown/crepe/theme/common/table.css";
import "@milkdown/crepe/theme/common/toolbar.css";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { Json } from "../../src/host/decode.ts";
import type { DocAction } from "../../src/kit/docActions.ts";
import type { DocComment } from "../../src/kit/docComments.ts";
import type { BlockPin, DocAnchor } from "../../src/kit/docText.ts";
import type { LiveAction } from "../../src/kit/liveActions.ts";
import type { Bundle } from "../../src/kit/liveFences.ts";
import { cx } from "./cx.ts";
import { DocCommentCard, type DocRef } from "./DocCommentCard.tsx";
import { DocComposer } from "./DocComposer.tsx";
import { DocMargin, MARGIN_GUTTER, type MarginCard } from "./DocMargin.tsx";
import { ErrorBoundary } from "./ErrorBoundary.tsx";
import { FencePreview } from "./FencePreview.tsx";
import { Button } from "./primitives/Button.tsx";
import { Segmented } from "./primitives/Segmented.tsx";
import { Working } from "./primitives/Working.tsx";
import { BlockHostContext, type BlockHost } from "./richdoc/blockHost.ts";
import type { DocEditor } from "./richdoc/editor.ts";
import { createPreviews, type Previews, type Slot } from "./richdoc/previews.ts";
import css from "./RichDoc.module.css";
import { createSurfaceHooks, usePending } from "./store.ts";
import { toast } from "./toast.ts";

const { usePost } = createSurfaceHooks<unknown, DocAction | LiveAction>();

const SAVE_MS = 700;
/** Typing within this long blocks an agent revision from replacing the text under the cursor. */
const TYPING_MS = 2000;
/** Below this width the margin moves under the document. */
const STACK_BELOW = 880;
/** A block's saved value goes to the server once it has held still this long, so a dragged slider sends one save. */
const VALUE_MS = 300;
/** A block may wake the agent at most once this often. */
const SEND_GAP_MS = 2000;
const DRAFT = "draft";
const MODES = [
  { id: "read", label: "Read" },
  { id: "edit", label: "Edit" },
] as const;

/** What the editor holds that the server may not have yet. */
interface LocalText {
  markdown: string;
  typedAt: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** Only Edit mode saves: the editor also reports changes when it normalizes markdown it was given. */
  editing: boolean;
  /** The editor's own serialization when editing began, so the agent hears only what the user changed. */
  base: string;
}

/** The workflow's side of a document's live blocks. */
export interface LiveDoc {
  /** A TSX block's bundle, built by the workflow from its saved document. */
  bundle(blockId: string): Promise<Bundle>;
  /** Values each block saved, by block id. */
  values: Readonly<Record<string, Readonly<Record<string, Json>>>>;
}

export interface RichDocProps {
  doc: DocRef;
  markdown: string;
  /** The document's comments; omit to turn commenting off. */
  comments?: readonly DocComment[];
  /** Offers an Edit mode whose changes save into the document. */
  editable?: boolean;
  /** Runs `html:<id>` and `tsx:<id>` fences as live blocks; without it they show as code. */
  live?: LiveDoc;
}

const NO_SLOTS: readonly Slot[] = [];
const noSubscribe = () => () => undefined;
const isSettled = (c: DocComment) => c.status === "done" || c.status === "declined";

function useSlots(previews: Previews | null): readonly Slot[] {
  return useSyncExternalStore(previews?.subscribe ?? noSubscribe, previews?.slots ?? (() => NO_SLOTS));
}

function blockElement(root: HTMLElement, block: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[data-live-block="${CSS.escape(block)}"]`);
}

/** Where a block comment points, in the viewport: its pin within the running view, or the block's top right. */
function blockSpot(root: HTMLElement, anchor: DocAnchor): Spot | null {
  const el = anchor.block ? blockElement(root, anchor.block) : null;
  if (!el) {
    return null;
  }
  const stage = anchor.pin ? el.querySelector("iframe") : null;
  if (!stage || !anchor.pin) {
    const r = el.getBoundingClientRect();
    return { top: r.top, right: r.right, mid: r.top + 14 };
  }
  const r = stage.getBoundingClientRect();
  const y = r.top + anchor.pin.y * r.height;
  return { top: y, right: r.left + anchor.pin.x * r.width, mid: y };
}

/** A highlight's spot; its connector leaves from its block's right edge so it never crosses the rest of the line. */
function textSpot(el: HTMLElement | null): Spot | null {
  const r = el?.getBoundingClientRect();
  if (!el || !r) {
    return null;
  }
  const block = el.closest("p, li, h1, h2, h3, h4, h5, h6, td, th, blockquote")?.getBoundingClientRect();
  return { top: r.top, right: Math.max(r.right, block?.right ?? r.right), mid: r.top + r.height / 2 };
}

/** Where a passage sits, from the body's top left: its top, and the point its connector leaves from. */
interface Spot {
  top: number;
  right: number;
  mid: number;
}

const sameSpot = (a: Spot | undefined, b: Spot) => a?.top === b.top && a.right === b.right && a.mid === b.mid;
const sameAnchors = (a: ReadonlyMap<string, Spot>, b: ReadonlyMap<string, Spot>) => a.size === b.size && [...a].every(([k, v]) => sameSpot(b.get(k), v));

function reveal(el: Element | null): void {
  const rect = el?.getBoundingClientRect();
  if (el && rect && (rect.top < 120 || rect.bottom > window.innerHeight - 40)) {
    el.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
}

export function RichDoc({ doc, markdown, comments, editable = false, live }: RichDocProps) {
  const post = usePost();
  const host = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const editor = useRef<DocEditor | null>(null);
  const [previews, setPreviews] = useState<Previews | null>(null);
  const slots = useSlots(previews);
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<"read" | "edit">("read");
  const [focused, setFocused] = useState<string>();
  const [draft, setDraft] = useState<({ anchor: DocAnchor } & Spot) | null>(null);
  const [offer, setOffer] = useState<({ anchor: DocAnchor } & Spot) | null>(null);
  const [pinning, setPinning] = useState<string>();
  /** Each comment's passage top in the body's coordinates; null until the first measure. */
  const [anchors, setAnchors] = useState<ReadonlyMap<string, Spot> | null>(null);
  const [stacked, setStacked] = useState(false);
  const [stale, setStale] = useState(false);
  const local = useRef<LocalText>({ markdown, typedAt: 0, timer: undefined, editing: false, base: markdown });
  const liveOn = Boolean(live);

  const measure = () => {
    const made = editor.current;
    const root = host.current;
    const base = body.current;
    if (!made || !root || !base) {
      return;
    }
    const origin = base.getBoundingClientRect();
    const toBody = (spot: Spot): Spot => ({ top: spot.top - origin.top, right: spot.right - origin.left, mid: spot.mid - origin.top });
    const next = new Map<string, Spot>();
    for (const c of comments ?? []) {
      const spot = c.anchor.block ? blockSpot(root, c.anchor) : textSpot(made.highlightElement(c.id));
      if (spot) {
        next.set(c.id, toBody(spot));
      }
    }
    if (draft) {
      const spot = draft.anchor.block ? blockSpot(root, draft.anchor) : null;
      next.set(DRAFT, spot ? toBody(spot) : { top: draft.top, right: draft.right, mid: draft.mid });
    }
    setAnchors((prev) => (prev && sameAnchors(prev, next) ? prev : next));
    setStacked(base.clientWidth < STACK_BELOW);
  };
  // Observers and the editor call the latest measure, which reads this render's comments.
  const measureRef = useRef(measure);
  measureRef.current = measure;
  const schedule = useMemo(() => {
    let frame = 0;
    return () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => measureRef.current());
    };
  }, []);

  // Built once per document; later markdown and mode changes go through the effects below.
  useEffect(() => {
    let alive = true;
    const pending = local.current;
    const made = createPreviews(liveOn);
    setPreviews(made);
    const save = (next: string) => {
      schedule();
      if (!pending.editing) {
        return;
      }
      pending.markdown = next;
      pending.typedAt = Date.now();
      clearTimeout(pending.timer);
      pending.timer = setTimeout(() => void post({ type: "doc.edit", docKind: doc.kind, docId: doc.id, markdown: next, base: pending.base }), SAVE_MS);
    };
    void import("./richdoc/editor.ts").then(async ({ createDocEditor }) => {
      if (!alive || !host.current) {
        return;
      }
      made.attach(host.current);
      // Clicking a passage several comments share focuses each of them in turn.
      const onHighlight = (ids: string[]) => setFocused((current) => ids[(ids.indexOf(current ?? "") + 1) % ids.length]);
      const created = await createDocEditor(host.current, { markdown, readonly: true, onChange: save, onHighlight, preview: made.preview });
      if (!alive) {
        void created.destroy();
        return;
      }
      editor.current = created;
      setReady(true);
    });
    return () => {
      alive = false;
      clearTimeout(pending.timer);
      void editor.current?.destroy();
      editor.current = null;
      made.dispose();
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the editor is built once per document; markdown and mode flow in through the effects below
  }, [doc.kind, doc.id, liveOn]);

  useEffect(() => {
    const ro = new ResizeObserver(schedule);
    if (host.current) {
      ro.observe(host.current);
    }
    if (body.current) {
      ro.observe(body.current);
    }
    return () => ro.disconnect();
  }, [schedule]);

  useEffect(() => {
    const made = editor.current;
    if (!made) {
      return;
    }
    local.current.editing = mode === "edit";
    if (mode === "edit") {
      local.current.base = made.getMarkdown();
    }
    made.setReadonly(mode === "read");
  }, [mode, ready]);

  useEffect(() => {
    if (!editor.current || markdown === local.current.markdown) {
      return;
    }
    if (Date.now() - local.current.typedAt < TYPING_MS) {
      setStale(true);
      return;
    }
    local.current.markdown = markdown;
    editor.current.setMarkdown(markdown);
    setStale(false);
  }, [markdown, ready]);

  useEffect(() => {
    const textComments = (comments ?? []).filter((c) => !c.anchor.block);
    editor.current?.setHighlights(textComments.map((c) => ({ id: c.id, anchor: c.anchor, active: c.id === focused || !isSettled(c) })));
    schedule();
  }, [comments, focused, ready, draft, slots, schedule]);

  const focus = useCallback(
    (id: string) => {
      setFocused(id);
      const c = comments?.find((x) => x.id === id);
      if (c && host.current) {
        reveal(c.anchor.block ? blockElement(host.current, c.anchor.block) : (editor.current?.highlightElement(id) ?? null));
      }
    },
    [comments],
  );

  const openDraft = useCallback((anchor: DocAnchor, spot: Spot) => {
    setDraft({ anchor, ...spot });
    setOffer(null);
    window.getSelection()?.removeAllRanges();
  }, []);

  const offerComment = () => {
    if (!comments || !editor.current || !body.current) {
      return;
    }
    const picked = editor.current.selection();
    const origin = body.current.getBoundingClientRect();
    setOffer(picked ? { anchor: picked.anchor, top: picked.rect.top - origin.top, right: picked.rect.right - origin.left, mid: picked.rect.top + picked.rect.height / 2 - origin.top } : null);
  };

  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const lastSent = useRef(new Map<string, number>());
  const blockHost = useMemo<BlockHost | null>(() => {
    if (!live) {
      return null;
    }
    const all = comments ?? [];
    return {
      bundle: live.bundle,
      values: (id) => live.values[id],
      commenting: comments !== undefined,
      comments: (id) => all.filter((c) => c.anchor.block === id),
      focused,
      pinning,
      setPinning,
      comment(id, pin?: BlockPin) {
        const quote = pin?.label || (pin ? `a point in ${id}` : `the ${id} block`);
        const root = host.current;
        const base = body.current;
        const anchor: DocAnchor = { quote, prefix: "", suffix: "", block: id, pin };
        const spot = root ? blockSpot(root, anchor) : null;
        const origin = base?.getBoundingClientRect();
        openDraft(anchor, spot && origin ? { top: spot.top - origin.top, right: spot.right - origin.left, mid: spot.mid - origin.top } : { top: 0, right: 0, mid: 0 });
      },
      focus,
      saveValue(id, key, value) {
        const k = `${id}\n${key}`;
        clearTimeout(timers.current.get(k));
        timers.current.set(
          k,
          setTimeout(() => {
            timers.current.delete(k);
            void post({ type: "live.state", docKind: doc.kind, docId: doc.id, block: id, key, value });
          }, VALUE_MS),
        );
      },
      send(id, text, data) {
        const now = Date.now();
        if (now - (lastSent.current.get(id) ?? 0) < SEND_GAP_MS) {
          toast(`${id} is sending to the agent too often; wait a moment.`, true);
          return;
        }
        lastSent.current.set(id, now);
        void post({ type: "live.event", docKind: doc.kind, docId: doc.id, block: id, text, data }, `live:${id}`).then((ok) => ok && toast(`Sent from ${id} to the agent.`));
      },
    };
  }, [live, comments, focused, pinning, focus, openDraft, post, doc.kind, doc.id]);

  const cards = useMemo<MarginCard[]>(() => {
    if (!anchors) {
      return [];
    }
    const list: MarginCard[] = (comments ?? []).map((c) => ({
      id: c.id,
      anchor: anchors.get(c.id)?.top ?? null,
      reach: anchors.get(c.id),
      content: <DocCommentCard comment={c} doc={doc} focused={c.id === focused} detached={!anchors.has(c.id)} onFocus={() => focus(c.id)} />,
    }));
    if (draft) {
      list.push({ id: DRAFT, anchor: anchors.get(DRAFT)?.top ?? draft.top, reach: anchors.get(DRAFT) ?? draft, content: <DocComposer anchor={draft.anchor} doc={doc} onDone={() => setDraft(null)} /> });
    }
    return list;
  }, [comments, anchors, draft, doc, focused, focus]);

  const offerButton = offer ? (
    <button type="button" className={css.offer} onMouseDown={(e) => e.preventDefault()} onClick={() => openDraft(offer.anchor, offer)}>
      Comment
    </button>
  ) : null;
  return (
    <div className={cx(css.wrap, comments && css.withComments, stacked && css.stacked)}>
      <DocToolbar
        doc={doc}
        comments={comments}
        live={liveOn}
        mode={editable ? mode : undefined}
        onMode={setMode}
        stale={stale}
        onLoadRevision={() => {
          local.current.markdown = markdown;
          editor.current?.setMarkdown(markdown);
          setStale(false);
        }}
      />
      <div ref={body} className={css.body} style={{ columnGap: MARGIN_GUTTER }}>
        <div
          className={css.frame}
          onMouseUp={offerComment}
          onKeyUp={offerComment}
          onClick={(e) => {
            if (e.target instanceof Element && !e.target.closest("[data-comment]") && window.getSelection()?.isCollapsed !== false) {
              setFocused(undefined);
            }
          }}
        >
          {ready ? null : <Working>Loading the editor…</Working>}
          <div ref={host} className={cx(css.doc, mode === "edit" && css.editing)} />
        </div>
        {comments ? (
          <DocMargin cards={cards} focused={draft ? DRAFT : focused} overlay={offer && !stacked ? { top: offer.top, content: offerButton } : null} stacked={stacked} label={`Comments on ${doc.label}`}>
            {stacked && offerButton ? offerButton : null}
            {comments.length || draft ? null : <p className={css.empty}>{liveOn ? "Select a passage, or pin a point in a live block, to comment on it." : "Select a passage to comment on it."}</p>}
          </DocMargin>
        ) : null}
      </div>
      <BlockHostContext.Provider value={blockHost}>
        {slots.map((s) =>
          createPortal(
            <ErrorBoundary name="preview">
              <FencePreview fence={s.fence} />
            </ErrorBoundary>,
            s.element,
            s.key,
          ),
        )}
      </BlockHostContext.Provider>
    </div>
  );
}

interface DocToolbarProps {
  doc: DocRef;
  comments: readonly DocComment[] | undefined;
  live: boolean;
  /** The current mode, or undefined when the document cannot be edited. */
  mode: "read" | "edit" | undefined;
  onMode(mode: "read" | "edit"): void;
  /** The agent revised the document while the user was typing. */
  stale: boolean;
  onLoadRevision(): void;
}

/** Stays at the top while reading: the mode, where the comments stand, and sending them. */
function DocToolbar({ doc, comments, live, mode, onMode, stale, onLoadRevision }: DocToolbarProps) {
  const post = usePost();
  const key = `doc-send:${doc.kind}:${doc.id}`;
  const sending = usePending(key);
  const open = (comments ?? []).filter((c) => !isSettled(c));
  const unsent = open.filter((c) => c.status === "pending").length;
  const waiting = open.filter((c) => c.status === "needs-input").length;
  return (
    <div className={css.bar}>
      {mode ? <Segmented options={MODES} value={mode} onChange={onMode} /> : null}
      <span className={css.summary}>{comments ? summaryLine(open.length, comments.length - open.length, waiting, live) : null}</span>
      {stale ? (
        <Button size="small" onClick={onLoadRevision}>
          The agent revised this; load it
        </Button>
      ) : null}
      {unsent ? (
        <Button size="small" kind="primary" disabled={sending} onClick={() => void post({ type: "doc.comments.send", docKind: doc.kind, docId: doc.id }, key)}>
          Send {unsent} comment{unsent > 1 ? "s" : ""} to the agent
        </Button>
      ) : null}
    </div>
  );
}

function summaryLine(open: number, settled: number, waiting: number, live: boolean): string {
  if (!open && !settled) {
    return live ? "Select text or pin a block to comment." : "Select text to comment.";
  }
  if (!open) {
    return settled === 1 ? "1 comment, resolved" : `All ${settled} comments resolved`;
  }
  const parts = [`${open} open`];
  if (waiting) {
    parts.push(`${waiting} waiting on you`);
  }
  if (settled) {
    parts.push(`${settled} resolved`);
  }
  return parts.join(", ");
}
