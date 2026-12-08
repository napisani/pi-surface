// Narrows a file's diff to the hunks some line ranges overlap, so a walkthrough
// step shows its change in place of the whole file.
import type { FileDiffMetadata, Hunk } from "@pierre/diffs";

export interface LineRange {
  side: "deletions" | "additions";
  start: number;
  end: number;
}

/**
 * pierre hydrates the object it renders in place when context expands, and each
 * renderer keeps highlighted lines per object. Two renderers sharing one object
 * then index lines the other never highlighted, so each view gets its own.
 */
export function privateCopy(fileDiff: FileDiffMetadata): FileDiffMetadata {
  return { ...fileDiff };
}

// pierre's getHunkSideStartBoundary: an empty side starts after its line, not on it.
const sideStart = (start: number, count: number) => start - (count === 0 ? 0 : 1);

function overlaps(hunk: Hunk, range: LineRange): boolean {
  const additions = range.side === "additions";
  const start = additions ? hunk.additionStart : hunk.deletionStart;
  const count = additions ? hunk.additionCount : hunk.deletionCount;
  return range.start <= start + count - 1 && range.end >= start;
}

/**
 * The kept hunks' lines back to back, with positions rebased onto them, as parsing a
 * patch of only those hunks would give. pierre highlights a partial diff's lines in
 * that order and indexes the result by these positions.
 */
function compactLines(fileDiff: FileDiffMetadata, kept: readonly Hunk[]) {
  const additionLines: string[] = [];
  const deletionLines: string[] = [];
  const hunks = kept.map((hunk) => {
    const additionShift = additionLines.length - hunk.additionLineIndex;
    const deletionShift = deletionLines.length - hunk.deletionLineIndex;
    additionLines.push(...fileDiff.additionLines.slice(hunk.additionLineIndex, hunk.additionLineIndex + hunk.additionCount));
    deletionLines.push(...fileDiff.deletionLines.slice(hunk.deletionLineIndex, hunk.deletionLineIndex + hunk.deletionCount));
    return {
      ...hunk,
      additionLineIndex: hunk.additionLineIndex + additionShift,
      deletionLineIndex: hunk.deletionLineIndex + deletionShift,
      hunkContent: hunk.hunkContent.map((c) => ({ ...c, additionLineIndex: c.additionLineIndex + additionShift, deletionLineIndex: c.deletionLineIndex + deletionShift })),
    };
  });
  const characters = (lines: string[]) => lines.reduce((n, line) => n + line.length, 0);
  return { hunks, additionLines, deletionLines, additionCharacterCount: characters(additionLines), deletionCharacterCount: characters(deletionLines) };
}

/**
 * A copy of the diff with only the hunks a range overlaps, or undefined when none does.
 * Dropping a hunk leaves changed lines in a gap, and pierre treats every gap in a
 * full-file diff as unchanged text, so the result is a partial diff even when the
 * input holds whole files. Only a diff that keeps every hunk can expand its context.
 */
export function focusDiff(fileDiff: FileDiffMetadata, ranges: readonly LineRange[]): FileDiffMetadata | undefined {
  const kept = fileDiff.hunks.filter((h) => ranges.some((r) => overlaps(h, r)));
  if (!kept.length) {
    return undefined;
  }
  if (kept.length === fileDiff.hunks.length) {
    return privateCopy(fileDiff);
  }
  const lines = compactLines(fileDiff, kept);
  let split = 0;
  let unified = 0;
  let lastEnd = 0;
  const hunks = lines.hunks.map((hunk) => {
    const start = sideStart(hunk.additionStart, hunk.additionCount);
    const collapsedBefore = Math.max(start - lastEnd, 0);
    lastEnd = start + hunk.additionCount;
    const focused = { ...hunk, collapsedBefore, splitLineStart: split + collapsedBefore, unifiedLineStart: unified + collapsedBefore };
    split += collapsedBefore + hunk.splitLineCount;
    unified += collapsedBefore + hunk.unifiedLineCount;
    return focused;
  });
  const focused: FileDiffMetadata = { ...fileDiff, ...lines, hunks, isPartial: true, splitLineCount: split, unifiedLineCount: unified };
  if (fileDiff.cacheKey) {
    focused.cacheKey = `${fileDiff.cacheKey}:hunks:${kept.map((h) => fileDiff.hunks.indexOf(h)).join(",")}`;
  }
  return focused;
}
