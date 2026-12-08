// The code a finding, analysis or tour step points at. When the page's diff has
// the ref's lines inside a hunk, it shows that diff; otherwise the file at the ref's revision.
import type { FileDiffMetadata, SelectedLineRange } from "@pierre/diffs";
import { File, FileDiff } from "@pierre/diffs/react";
import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import type { CodeRef as CodeRefValue, Rev } from "../../src/kit/code.ts";
import { cx } from "./cx.ts";
import css from "./CodeRef.module.css";
import { THEME } from "./diffTheme.ts";
import { focusDiff, privateCopy } from "./focusDiff.ts";
import { loadBlob, useBlob } from "./hooks/useBlob.ts";
import { useLoadedPatches } from "./hooks/usePatches.ts";
import { lines } from "./lines.ts";
import { Button } from "./primitives/Button.tsx";
import { useRouteScope } from "./store.ts";

const FILE_OPTIONS = { theme: THEME, themeType: "dark", disableFileHeader: true, overflow: "wrap" } as const;
export type DiffStyle = "split" | "unified";

type Annotate = (range: SelectedLineRange) => void;

function annotationOptions(annotate?: Annotate) {
  return annotate ? { enableLineSelection: true, enableGutterUtility: true, onGutterUtilityClick: annotate } : {};
}

const sideOf = (ref: CodeRefValue) => (ref.rev === "base" ? "deletions" : "additions");

/** Scrolls the scroller, not the page, so the selected lines sit near the top once pierre has drawn them. */
function useScrollToSelection(scroller: RefObject<HTMLDivElement | null>, key: string) {
  useEffect(() => {
    let attempts = 20;
    let timer: ReturnType<typeof setTimeout>;
    const find = () => {
      const host = scroller.current;
      const line = host?.querySelector("diffs-container")?.shadowRoot?.querySelector<HTMLElement>("[data-selected-line]");
      if (host && line) {
        host.scrollTop += line.getBoundingClientRect().top - host.getBoundingClientRect().top - 48;
      } else if (attempts-- > 0) {
        timer = setTimeout(find, 50);
      }
    };
    find();
    return () => clearTimeout(timer);
  }, [scroller, key]);
}

type FileDiffOptions = NonNullable<Parameters<typeof FileDiff>[0]["options"]>;

interface DiffAtRefProps {
  fileDiff: FileDiffMetadata;
  codeRef: CodeRefValue;
  scroller: RefObject<HTMLDivElement | null>;
  diffStyle: DiffStyle;
  /** Loads both sides so the separators between focused hunks expand. */
  loadFiles?: FileDiffOptions["loadDiffFiles"];
  annotate?: Annotate;
}

function DiffAtRef({ fileDiff, codeRef, scroller, diffStyle, loadFiles, annotate }: DiffAtRefProps) {
  const options = useMemo(() => {
    const options: FileDiffOptions = { ...FILE_OPTIONS, diffStyle, ...annotationOptions(annotate) };
    if (loadFiles) {
      Object.assign(options, { hunkSeparators: "line-info", lineDiffType: "word", loadDiffFiles: loadFiles } satisfies FileDiffOptions);
    }
    return options;
  }, [diffStyle, loadFiles, annotate]);
  const selected = useMemo<SelectedLineRange>(
    () => ({ start: codeRef.startLine, end: codeRef.endLine, side: sideOf(codeRef) }),
    [codeRef],
  );
  useScrollToSelection(scroller, `${codeRef.path}:${codeRef.startLine}`);
  return <FileDiff fileDiff={fileDiff} options={options} selectedLines={annotate ? undefined : selected} />;
}

function FileAtRef({ codeRef, scroller, annotate }: { codeRef: CodeRefValue; scroller: RefObject<HTMLDivElement | null>; annotate?: Annotate }) {
  const options = useMemo(() => ({ ...FILE_OPTIONS, ...annotationOptions(annotate) }), [annotate]);
  const blob = useBlob(codeRef.rev, codeRef.path);
  const file = useMemo(
    () => (blob.text === undefined ? undefined : { name: codeRef.path, contents: blob.text, cacheKey: `${codeRef.rev}:${codeRef.path}:${blob.text.length}` }),
    [blob.text, codeRef.path, codeRef.rev],
  );
  const selected = useMemo<SelectedLineRange>(() => ({ start: codeRef.startLine, end: codeRef.endLine }), [codeRef.startLine, codeRef.endLine]);
  useScrollToSelection(scroller, `${file?.cacheKey}:${codeRef.startLine}`);
  if (blob.error) {
    return <div className={css.error}>{blob.error}</div>;
  }
  if (!file) {
    return <div className={css.status}>loading {codeRef.path}…</div>;
  }
  return <File file={file} options={options} selectedLines={annotate ? undefined : selected} />;
}

/** The page diff's hunks for the ref, or none when the ref's lines sit outside every hunk. */
function useRefDiff(codeRef: CodeRefValue, diffRev: Rev | undefined, focused: boolean) {
  const diffable = diffRev !== undefined && (codeRef.rev === "base" || codeRef.rev === diffRev);
  const loaded = useLoadedPatches();
  const scope = useRouteScope();
  const whole = diffable ? loaded?.patches.get(codeRef.path) : undefined;
  const fileDiff = useMemo(() => {
    const range = [{ side: sideOf(codeRef), start: codeRef.startLine, end: codeRef.endLine }] as const;
    const inHunks = whole ? focusDiff(whole, range) : undefined;
    if (focused || !inHunks || !whole) {
      return inHunks;
    }
    return privateCopy(whole);
  }, [whole, codeRef, focused]);
  const revision = loaded?.revision;
  // A focused diff that dropped hunks has changes in its gaps, which full files cannot fill.
  const expandable = focused && fileDiff !== undefined && fileDiff.hunks.length === whole?.hunks.length;
  const loadFiles = useMemo(() => {
    if (!expandable || revision === undefined || diffRev === undefined) {
      return undefined;
    }
    return async (d: FileDiffMetadata) => {
      const newFile = { name: d.name, contents: await loadBlob(revision, diffRev, d.name, scope) };
      if (d.type === "rename-pure") {
        return { oldFile: null, newFile };
      }
      const oldName = d.prevName ?? d.name;
      return { oldFile: { name: oldName, contents: await loadBlob(revision, "base", oldName, scope) }, newFile };
    };
  }, [expandable, revision, diffRev, scope]);
  return { loading: diffable && !loaded, fileDiff, loadFiles };
}

function annotator(codeRef: CodeRefValue, diffRev: Rev | undefined, onAnnotate: (ref: CodeRefValue) => void): Annotate {
  return (range) => {
    if (range.endSide && range.endSide !== range.side) {
      return;
    }
    let rev = codeRef.rev;
    if (range.side === "deletions") {
      rev = "base";
    } else if (range.side === "additions" && diffRev) {
      rev = diffRev;
    }
    onAnnotate({ path: codeRef.path, rev, startLine: Math.min(range.start, range.end), endLine: Math.max(range.start, range.end) });
  };
}

export interface CodeRefProps {
  codeRef: CodeRefValue;
  role?: string;
  /** Shown at the end of the header, e.g. the revision's name. */
  label?: string;
  /** Marks a file outside the diff. */
  outside?: boolean;
  /** Opens the lines in the page's diff; omitted when the file is not in it. */
  onOpen?: () => void;
  /** The revision the page diff's new side shows; unset when there is no diff to show refs in. */
  diffRev?: Rev;
  onAnnotate?: (ref: CodeRefValue) => void;
  tall?: boolean;
  /** Shows only the diff hunks the ref overlaps, in the page's flow rather than a scrolling box. */
  focused?: boolean;
  diffStyle?: DiffStyle;
}

/** A labelled code block: role, place, an optional note, then the code. */
export function CodeRef({ codeRef, role, label, outside, onOpen, diffRev, onAnnotate, tall, focused = false, diffStyle = "unified" }: CodeRefProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const { loading, fileDiff, loadFiles } = useRefDiff(codeRef, diffRev, focused);
  const annotate = useMemo(() => (onAnnotate ? annotator(codeRef, diffRev, onAnnotate) : undefined), [codeRef, diffRev, onAnnotate]);
  let code: ReactNode;
  if (loading) {
    code = <div className={css.status}>loading {codeRef.path}…</div>;
  } else if (fileDiff) {
    code = <DiffAtRef fileDiff={fileDiff} codeRef={codeRef} scroller={scroller} diffStyle={diffStyle} loadFiles={loadFiles} annotate={annotate} />;
  } else {
    code = <FileAtRef codeRef={codeRef} scroller={scroller} annotate={annotate} />;
  }
  return (
    <div className={css.coderef}>
      <div className={css.head}>
        {role ? <span className={css.role}>{role}</span> : null}
        <span className={css.path}>
          {codeRef.path}:{lines(codeRef.startLine, codeRef.endLine)}
        </span>
        {outside ? <span className={css.label}>not in this diff</span> : null}
        <span className={css.spacer} />
        {label ? <span className={css.label}>{label}</span> : null}
        {onOpen ? (
          <Button size="small" onClick={onOpen}>
            Open in diff
          </Button>
        ) : null}
      </div>
      {codeRef.note ? <div className={css.note}>{codeRef.note}</div> : null}
      <div ref={scroller} className={focused && fileDiff ? undefined : cx(css.scroll, tall && css.tall)}>
        {code}
      </div>
    </div>
  );
}
