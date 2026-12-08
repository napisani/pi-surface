// A live html or tsx block in a document: the agent's view running in the
// sandbox, its saved values, the pins people dropped on it, and its errors.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Json } from "../../src/host/decode.ts";
import type { BlockPin } from "../../src/kit/docText.ts";
import type { LiveKind } from "../../src/kit/liveFences.ts";
import { bundleDocument } from "../../src/kit/sandbox.ts";
import { cx } from "./cx.ts";
import css from "./LiveBlock.module.css";
import { Button } from "./primitives/Button.tsx";
import { useBlockHost, type BlockHost } from "./richdoc/blockHost.ts";
import { SandboxedView } from "./SandboxedView.tsx";

/** A rebuild waits this long after the block's source last changed, so typing does not rebuild on every key. */
const REBUILD_MS = 700;

interface Build {
  /** The source this result was built from. */
  from?: string;
  document?: string;
  error?: string;
}

/** The block's latest bundle as a sandbox document; building while the source has no result yet. */
function useBuild(host: BlockHost, kind: LiveKind, id: string, source: string): Build & { building: boolean } {
  const [build, setBuild] = useState<Build>({});
  const first = useRef(true);
  const { bundle } = host;
  useEffect(() => {
    if (kind !== "tsx") {
      return;
    }
    let alive = true;
    const timer = setTimeout(
      () => {
        bundle(id)
          .then((r) => alive && setBuild((b) => (r.ok ? { from: source, document: bundleDocument(r.js) } : { from: source, document: b.document, error: r.error })))
          .catch((error: Error) => alive && setBuild((b) => ({ from: source, document: b.document, error: error.message })));
      },
      first.current ? 0 : REBUILD_MS,
    );
    first.current = false;
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [bundle, kind, id, source]);
  return { ...build, building: kind === "tsx" && build.from !== source };
}

function Status({ build, saved }: { build: { building: boolean }; saved: number }) {
  if (build.building) {
    return <span className={css.status}>building…</span>;
  }
  return saved ? <span className={css.status}>{saved === 1 ? "1 saved value" : `${saved} saved values`}</span> : null;
}

export function LiveBlock({ kind, id, source }: { kind: LiveKind; id: string; source: string }) {
  const host = useBlockHost();
  if (!host) {
    return <pre className={css.error}>Live blocks run only where the page supports them.</pre>;
  }
  return <Block host={host} kind={kind} id={id} source={source} />;
}

function Block({ host, kind, id, source }: { host: BlockHost; kind: LiveKind; id: string; source: string }) {
  const build = useBuild(host, kind, id, source);
  const [crashed, setCrashed] = useState<{ in: string; message: string }>();
  const values = host.values(id);
  const comments = host.comments(id);
  const pins = useMemo(() => comments.filter((c) => c.anchor.pin && c.status !== "done" && c.status !== "declined"), [comments]);
  const pinning = host.pinning === id;
  const bundled = kind === "tsx" ? build.document : undefined;
  // A crash belongs to the document that crashed; a rebuilt or edited block
  // starts clean.
  const running = bundled ?? source;
  const error = build.error ?? (crashed?.in === running ? crashed.message : undefined);
  const bridge = {
    state: values,
    onState: (key: string, value: Json) => host.saveValue(id, key, value),
    onEvent: (text: string, data: Json) => host.send(id, text, data),
    pinning,
    onPin: (pin: BlockPin | null) => {
      host.setPinning(undefined);
      if (pin) {
        host.comment(id, pin);
      }
    },
    onError: (message: string) => setCrashed({ in: running, message }),
  };
  return (
    <figure className={cx(css.block, pinning && css.pinning, comments.some((c) => c.id === host.focused) && css.focused)} data-live-block={id}>
      <figcaption className={css.bar}>
        <span className={css.kind}>{kind}</span>
        <span className={css.id}>{id}</span>
        <Status build={build} saved={values ? Object.keys(values).length : 0} />
        {host.commenting ? (
          <span className={css.actions}>
            <Button size="small" kind="ghost" on={pinning} title="Click a point in the block to comment on it" onClick={() => host.setPinning(pinning ? undefined : id)}>
              {pinning ? "Click a point · Esc to stop" : "Pin a comment"}
            </Button>
            <Button size="small" kind="ghost" onClick={() => host.comment(id)}>
              Comment
            </Button>
          </span>
        ) : null}
      </figcaption>
      <div className={css.stage}>
        {kind === "html" || bundled ? <SandboxedView bare html={kind === "html" ? source : ""} document={bundled} {...bridge} /> : null}
        {pins.map((c) => (
          <button key={c.id} type="button" className={cx(css.pin, c.id === host.focused && css.pinFocused)} style={{ left: `${c.anchor.pin!.x * 100}%`, top: `${c.anchor.pin!.y * 100}%` }} title={c.messages[0]?.text} onClick={() => host.focus(c.id)}>
            {c.id}
          </button>
        ))}
      </div>
      {error ? (
        <div className={css.error}>
          <pre>{error}</pre>
          <Button size="small" onClick={() => host.send(id, `The ${id} block fails:\n${error}`, null)}>
            Ask the agent to fix it
          </Button>
        </div>
      ) : null}
    </figure>
  );
}
