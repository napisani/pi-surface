// An agent-built interactive view. The iframe runs without same-origin access
// and under a no-network policy (see src/kit/sandbox.ts), so the view can
// reach neither this page, its token, nor the server. What it may say back
// (its height, saved values, messages for the agent, pins) is checked here.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import type { Json } from "../../src/host/decode.ts";
import type { BlockPin } from "../../src/kit/docText.ts";
import { JsonValue } from "../../src/kit/liveActions.ts";
import { MAX_VIEW_JSON, MAX_VIEW_TEXT, sandboxDocument, VIEW_DATA, VIEW_ERROR, VIEW_EVENT, VIEW_HEIGHT, VIEW_PIN, VIEW_PINNED, VIEW_STATE } from "../../src/kit/sandbox.ts";
import css from "./SandboxedView.module.css";

const MAX_HEIGHT = 1600;

const ViewMessage = Type.Union([
  Type.Object({ type: Type.Literal(VIEW_HEIGHT), height: Type.Number() }),
  Type.Object({ type: Type.Literal(VIEW_STATE), key: Type.String({ minLength: 1, maxLength: 100 }), value: JsonValue }),
  Type.Object({ type: Type.Literal(VIEW_EVENT), text: Type.String({ minLength: 1, maxLength: MAX_VIEW_TEXT }), data: JsonValue }),
  Type.Object({ type: Type.Literal(VIEW_PINNED), x: Type.Number({ minimum: 0, maximum: 1 }), y: Type.Number({ minimum: 0, maximum: 1 }), label: Type.String({ maxLength: 200 }) }),
  Type.Object({ type: Type.Literal(VIEW_PINNED), cancel: Type.Literal(true) }),
  Type.Object({ type: Type.Literal(VIEW_ERROR), message: Type.String({ maxLength: 2000 }) }),
]);
type ViewMessage = Static<typeof ViewMessage>;

const handlers = new Map<MessageEventSource, (message: ViewMessage) => void>();
let listening = false;

/** One window listener for every view; each message is routed by the frame it came from and checked before use. */
function onViewMessage(event: MessageEvent) {
  const handle = event.source ? handlers.get(event.source) : undefined;
  if (handle && Value.Check(ViewMessage, event.data)) {
    handle(event.data);
  }
}

/** JSON a view sent, as plain JSON, or undefined when it is too large to keep. */
function plainJson(value: Json): Json | undefined {
  // The schema passes objects a structured clone keeps, such as a Date;
  // the round trip turns them into plain JSON.
  const text = JSON.stringify(value);
  // SAFETY: a JSON round trip leaves only JSON values.
  return text.length <= MAX_VIEW_JSON ? (JSON.parse(text) as Json) : undefined;
}

export interface ViewBridge {
  /** Values the view saved with surface.setState, handed back on load and whenever they change. */
  state?: Readonly<Record<string, Json>>;
  onState?(key: string, value: Json): void;
  /** surface.send(text, data): a message the user's action in the view addresses to the agent. */
  onEvent?(text: string, data: Json): void;
  /** While true, the view's next click is reported to onPin instead of reaching the view; null when the user pressed Escape. */
  pinning?: boolean;
  onPin?(pin: BlockPin | null): void;
  /** An uncaught error in the view's scripts. */
  onError?(message: string): void;
}

export interface SandboxedViewProps extends ViewBridge {
  /** A complete sandbox document is built from this HTML unless `document` is given. */
  html: string;
  /** The finished document, e.g. a bundled block from bundleDocument. */
  document?: string;
  data?: unknown;
  height?: number;
  /** Hides the footnote when the caller draws its own frame. */
  bare?: boolean;
}

export function SandboxedView({ html, document: built, data, height = 360, bare = false, ...bridge }: SandboxedViewProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [size, setSize] = useState(height);
  const doc = useMemo(() => built ?? sandboxDocument(html), [built, html]);
  // The handler reads the latest callbacks without re-registering the frame on every render.
  const latest = useRef(bridge);
  useLayoutEffect(() => {
    latest.current = bridge;
  });
  const handle = useCallback((message: ViewMessage) => {
    const b = latest.current;
    if (message.type === VIEW_HEIGHT) {
      setSize(Math.min(Math.max(Math.ceil(message.height), 80), MAX_HEIGHT));
    } else if (message.type === VIEW_STATE) {
      const value = plainJson(message.value);
      if (value !== undefined) {
        b.onState?.(message.key, value);
      }
    } else if (message.type === VIEW_EVENT) {
      const value = plainJson(message.data);
      if (value !== undefined) {
        b.onEvent?.(message.text, value);
      }
    } else if (message.type === VIEW_ERROR) {
      b.onError?.(message.message);
    } else {
      b.onPin?.("cancel" in message ? null : { x: message.x, y: message.y, label: message.label });
    }
  }, []);
  // Moving an iframe, as the editor does when it re-renders a block, reloads it
  // in a new window, so every load registers the frame again.
  const registered = useRef<Window | null>(null);
  const register = useCallback(() => {
    const win = frame.current?.contentWindow ?? null;
    if (registered.current && registered.current !== win) {
      handlers.delete(registered.current);
    }
    registered.current = win;
    if (win) {
      if (!listening) {
        window.addEventListener("message", onViewMessage);
        listening = true;
      }
      handlers.set(win, handle);
    }
  }, [handle]);
  useEffect(() => {
    register();
    return () => {
      if (registered.current) {
        handlers.delete(registered.current);
        registered.current = null;
      }
    };
  }, [doc, register]);
  const send = () => frame.current?.contentWindow?.postMessage({ type: VIEW_DATA, data: data ?? null, state: bridge.state ?? null }, "*");
  useEffect(send, [data, bridge.state]);
  useEffect(() => {
    frame.current?.contentWindow?.postMessage({ type: VIEW_PIN, on: Boolean(bridge.pinning) }, "*");
  }, [bridge.pinning]);
  const iframe = (
    <iframe
      ref={frame}
      className={css.frame}
      title="agent-built view"
      sandbox="allow-scripts"
      srcDoc={doc}
      style={{ height: size }}
      onLoad={() => {
        register();
        send();
      }}
    />
  );
  return bare ? (
    iframe
  ) : (
    <div className={css.wrap}>
      {iframe}
      <div className={css.note}>Agent-built view · sandboxed, no network</div>
    </div>
  );
}
