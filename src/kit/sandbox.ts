// The document an agent-built view runs in. The page shows it in an iframe with
// sandbox="allow-scripts" and no allow-same-origin, so the view gets an opaque
// origin: it cannot read the page, its token, or call the server. The policy
// below also blocks every network request. Pure, so the Node tests cover it.

export const VIEW_POLICY = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";
export const MAX_VIEW_HTML = 200_000;
/** The most text a view's message to the agent carries, and the most JSON its saved values or attached data take. */
export const MAX_VIEW_TEXT = 4000;
export const MAX_VIEW_JSON = 16_000;

/** Page to view: the data the view was given and the values it saved. */
export const VIEW_DATA = "surface-view-data";
/** Page to view: start or stop capturing the next click as a pin. */
export const VIEW_PIN = "surface-view-pin";
/** View to page: the document's height, so the iframe can size itself. */
export const VIEW_HEIGHT = "surface-view-height";
/** View to page: surface.setState(key, value). */
export const VIEW_STATE = "surface-view-state";
/** View to page: surface.send(text, data), a message for the agent. */
export const VIEW_EVENT = "surface-view-event";
/** View to page: where the user clicked while pinning, or that they pressed Escape. */
export const VIEW_PINNED = "surface-view-pinned";
/** View to page: an uncaught error in the view's scripts. */
export const VIEW_ERROR = "surface-view-error";

/** Theme tokens views can use, so they look like the page around them. */
const TOKENS =
  "--bg:#12120f;--panel:#181616;--panel2:#1d1c19;--line:#2d2c29;--ink:#c5c9c5;--dim:#a6a69c;--faint:#737c73;--amber:#c4b28a;--amber-ink:#e6c384;--teal:#8ea4a2;--rose:#c4746e;--violet:#8992a7;--blue:#8ba4b0;--green:#87a987;--crit:#e46876;--mono:ui-monospace,Menlo,monospace;--sans:system-ui,sans-serif";

// Runs before the agent's markup. window.surface carries the view's data, its
// saved values and the calls back to the page; the rest reports the document
// height and turns the next click into a pin while the page asks for one.
const BOOTSTRAP = `<script>
(() => {
  const post = (m) => parent.postMessage(m, "*");
  const listeners = new Set();
  const emit = () => {
    for (const fn of listeners) fn(surface.state);
    dispatchEvent(new CustomEvent("surface-state", { detail: surface.state }));
  };
  const surface = {
    data: null,
    state: {},
    setState(key, value) {
      surface.state = Object.assign({}, surface.state, { [key]: value });
      post({ type: "${VIEW_STATE}", key: String(key), value: value === undefined ? null : value });
      emit();
    },
    send(text, data) {
      post({ type: "${VIEW_EVENT}", text: String(text), data: data === undefined ? null : data });
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    reportError(message) {
      post({ type: "${VIEW_ERROR}", message: String(message).slice(0, 2000) });
    },
  };
  addEventListener("error", (e) => surface.reportError(e.message || "script error"));
  addEventListener("unhandledrejection", (e) => surface.reportError((e.reason && e.reason.message) || e.reason));
  window.surface = surface;
  let pinning = false;
  const setPinning = (on) => {
    pinning = on;
    document.documentElement.style.cursor = on ? "crosshair" : "";
  };
  const describe = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      const text = (n.getAttribute("aria-label") || n.getAttribute("title") || n.textContent || "").trim().replace(/\\s+/g, " ");
      if (text) return text.slice(0, 120);
    }
    return el && el.tagName ? el.tagName.toLowerCase() : "";
  };
  const clamp = (v) => Math.min(1, Math.max(0, v || 0));
  const swallow = (e) => {
    if (!pinning) return;
    e.preventDefault();
    e.stopPropagation();
  };
  addEventListener("pointerdown", swallow, true);
  addEventListener("mousedown", swallow, true);
  addEventListener("click", (e) => {
    if (!pinning) return;
    swallow(e);
    setPinning(false);
    const box = document.documentElement.getBoundingClientRect();
    post({ type: "${VIEW_PINNED}", x: clamp(e.pageX / box.width), y: clamp(e.pageY / box.height), label: describe(e.target) });
  }, true);
  addEventListener("keydown", (e) => {
    if (pinning && e.key === "Escape") {
      setPinning(false);
      post({ type: "${VIEW_PINNED}", cancel: true });
    }
  }, true);
  addEventListener("message", (e) => {
    if (e.source !== parent || !e.data) return;
    if (e.data.type === "${VIEW_DATA}") {
      window.surfaceData = surface.data = e.data.data;
      if (e.data.state) surface.state = e.data.state;
      dispatchEvent(new CustomEvent("surface-data", { detail: e.data.data }));
      emit();
    } else if (e.data.type === "${VIEW_PIN}") {
      setPinning(Boolean(e.data.on));
    }
  });
  // The html box, not scrollHeight: scrollHeight never drops below the frame, so the frame could never shrink.
  new ResizeObserver(() => post({ type: "${VIEW_HEIGHT}", height: document.documentElement.getBoundingClientRect().height })).observe(document.documentElement);
})();
</script>
<style>:root{color-scheme:dark;accent-color:var(--amber-ink);${TOKENS}}body{margin:0;background:var(--panel);color:var(--ink);font:13px/1.45 var(--sans)}
:where(button){font:inherit;color:var(--ink);background:var(--panel2);border:1px solid var(--line);border-radius:6px;padding:5px 11px;cursor:pointer}
:where(button):hover{border-color:var(--amber)}
:where(input:not([type=range],[type=checkbox],[type=radio]),select,textarea){font:inherit;color:var(--ink);background:#0d0c0c;border:1px solid var(--line);border-radius:6px;padding:5px 8px}
:where(a){color:var(--blue)}</style>`;

/**
 * Wraps agent HTML so the content policy and bootstrap come first. The policy
 * meta must precede every agent script, so a doctype the agent wrote is dropped
 * and the agent's own html and head tags merge into the parser's.
 */
export function sandboxDocument(html: string): string {
  const body = html.replace(/^\s*<!doctype[^>]*>/i, "");
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${VIEW_POLICY}"><meta charset="utf-8">${BOOTSTRAP}${body}`;
}

/** The sandbox document for a bundled TSX block: a root, and the bundle, which mounts itself into it. */
export function bundleDocument(js: string): string {
  // A literal "</script" inside the bundle would end the inline script early.
  return sandboxDocument(`<div id="root"></div><script>${js.replace(/<\/(script)/gi, "<\\/$1")}</script>`);
}
