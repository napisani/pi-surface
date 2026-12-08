// A drawn diagram that zooms and pans in place and opens full screen. The SVG
// is mermaid's strict-mode output, the one string the page sets as innerHTML.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { cx } from "./cx.ts";
import css from "./DiagramViewer.module.css";
import { FIT, STEP, panBy, wheelFactor, zoomAt, type View } from "./diagramView.ts";
import { Button } from "./primitives/Button.tsx";

interface PaneProps {
  svg: string;
  expanded: boolean;
  onExpanded(expanded: boolean, opener?: HTMLButtonElement): void;
}

function DiagramPane({ svg, expanded, onExpanded }: PaneProps) {
  const host = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [view, setView] = useState<View>(FIT);

  useLayoutEffect(() => {
    if (host.current) {
      host.current.innerHTML = svg;
    }
  }, [svg]);

  useEffect(() => {
    if (expanded) {
      shell.current?.focus();
    }
  }, [expanded]);

  // React's wheel listener is passive, so it cannot keep the page from scrolling.
  useEffect(() => {
    const el = viewport.current;
    if (!el) {
      return;
    }
    const onWheel = (e: WheelEvent) => {
      // In the document, a plain wheel scrolls the page; only a pinch or a modified wheel zooms.
      if (!expanded && !e.ctrlKey && !e.metaKey) {
        return;
      }
      e.preventDefault();
      const box = el.getBoundingClientRect();
      setView((v) => zoomAt(v, wheelFactor(e.deltaY), e.clientX - box.left, e.clientY - box.top));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [expanded]);

  const zoomCenter = (factor: number) => {
    const box = viewport.current?.getBoundingClientRect();
    setView((v) => zoomAt(v, factor, (box?.width ?? 0) / 2, (box?.height ?? 0) / 2));
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    // The document editor would otherwise start a selection or a node drag.
    e.stopPropagation();
    if (e.button !== 0 || (!expanded && e.pointerType === "touch")) {
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const from = drag.current;
    if (!from) {
      return;
    }
    drag.current = { x: e.clientX, y: e.clientY };
    setView((v) => panBy(v, e.clientX - from.x, e.clientY - from.y));
  };
  const endDrag = () => {
    drag.current = null;
  };

  /** Full screen only; returns whether the key was the viewer's. */
  const runKey = (key: string): boolean => {
    switch (key) {
      case "Escape":
        onExpanded(false);
        return true;
      case "+":
      case "=":
        zoomCenter(STEP);
        return true;
      case "-":
        zoomCenter(1 / STEP);
        return true;
      case "0":
        setView(FIT);
        return true;
      default:
        return false;
    }
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (expanded && runKey(e.key)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  return (
    <div ref={shell} className={cx(css.viewer, expanded && css.expanded)} tabIndex={expanded ? -1 : undefined} onKeyDown={onKeyDown}>
      <div className={css.tools} onPointerDown={(e) => e.stopPropagation()}>
        <Button size="small" kind="ghost" aria-label="Zoom out" onClick={() => zoomCenter(1 / STEP)}>
          −
        </Button>
        <button type="button" className={css.scale} title="Fit" onClick={() => setView(FIT)}>
          {Math.round(view.scale * 100)}%
        </button>
        <Button size="small" kind="ghost" aria-label="Zoom in" onClick={() => zoomCenter(STEP)}>
          +
        </Button>
        <Button size="small" kind="ghost" onClick={(e) => onExpanded(!expanded, e.currentTarget)}>
          {expanded ? "Close" : "Expand"}
        </Button>
      </div>
      <div
        ref={viewport}
        className={css.viewport}
        title={expanded ? undefined : "Drag to pan · ⌘/Ctrl+scroll to zoom · double-click to fit"}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => setView(FIT)}
      >
        <div ref={host} className={css.stage} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }} />
      </div>
      {expanded ? <div className={css.hint}>Scroll or trackpad pinch to zoom · drag to pan · 0 or double-click to fit · Esc to close</div> : null}
    </div>
  );
}

export function DiagramViewer({ svg }: { svg: string }) {
  const [expanded, setExpanded] = useState(false);
  const inline = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const [height, setHeight] = useState(0);

  useLayoutEffect(() => {
    const modal = dialog.current;
    if (!modal) {
      return;
    }
    if (expanded) {
      modal.showModal();
    } else {
      if (modal.open) {
        modal.close();
      }
      opener.current?.focus();
      opener.current = null;
    }
    return () => {
      if (modal.open) {
        modal.close();
      }
    };
  }, [expanded]);

  const expand = (next: boolean, source?: HTMLButtonElement) => {
    if (next) {
      opener.current = source ?? null;
      setHeight(inline.current?.offsetHeight ?? 0);
    }
    setExpanded(next);
  };
  return (
    <>
      <div ref={inline} hidden={expanded}>
        <DiagramPane svg={svg} expanded={false} onExpanded={expand} />
      </div>
      {expanded ? (
        <div className={css.placeholder} style={{ height: Math.max(height, 60) }}>
          Shown full screen
        </div>
      ) : null}
      {createPortal(
        <dialog
          ref={dialog}
          className={css.backdrop}
          aria-label="Diagram"
          hidden={!expanded}
          onCancel={(e) => { e.preventDefault(); expand(false); }}
          onKeyDown={(e) => {
            if (e.key !== "Tab" || e.ctrlKey || e.metaKey || e.altKey) {
              return;
            }
            const controls = [...e.currentTarget.querySelectorAll("button:not(:disabled), a[href], [tabindex]")]
              .filter((el) => el instanceof HTMLElement || el instanceof SVGElement)
              .filter((el) => el.tabIndex >= 0);
            const first = controls[0];
            const last = controls.at(-1);
            if (!first || !last) {
              return;
            }
            const active = document.activeElement;
            if ((e.shiftKey && (active === first || !controls.some((el) => el === active))) || (!e.shiftKey && active === last)) {
              e.preventDefault();
              (e.shiftKey ? last : first).focus();
            }
          }}
          onPointerDown={(e) => e.target === e.currentTarget && expand(false)}
        >
          {expanded ? <DiagramPane svg={svg} expanded onExpanded={expand} /> : null}
        </dialog>,
        document.body,
      )}
    </>
  );
}
