// Live blocks: fenced `html:<id>` and `tsx:<id>` blocks in a document that run
// as sandboxed views. Pure, so the page and the Node tests share it.

export type LiveKind = "html" | "tsx";

export interface LiveFence {
  kind: LiveKind;
  id: string;
  source: string;
}

/** A live fence's language: the kind, a colon and an id the block keeps across edits. Lowercase, as editors report it. */
export const LIVE_LANGUAGE = /^(html|tsx):([a-z0-9][a-z0-9-]{0,62})$/;

export function parseLiveLanguage(language: string): { kind: LiveKind; id: string } | null {
  const m = LIVE_LANGUAGE.exec(language);
  // SAFETY: the pattern's first group matches only "html" or "tsx".
  return m ? { kind: m[1] as LiveKind, id: m[2] } : null;
}

/** Every live fence in a markdown document, in order. */
export function liveFences(markdown: string): LiveFence[] {
  const fences: LiveFence[] = [];
  const lines = markdown.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const open = /^ {0,3}(`{3,}|~{3,})\s*([^\s`]*)/.exec(lines[i]);
    if (!open) {
      continue;
    }
    const [, marker, info] = open;
    const close = new RegExp(`^ {0,3}${marker[0] === "`" ? "`" : "~"}{${marker.length},}\\s*$`);
    let end = i + 1;
    while (end < lines.length && !close.test(lines[end])) {
      end++;
    }
    const live = parseLiveLanguage(info.toLowerCase());
    if (live) {
      fences.push({ ...live, source: lines.slice(i + 1, end).join("\n") });
    }
    i = end;
  }
  return fences;
}

/** Ids used by more than one live fence; each block's saved values and comments key on its id. */
export function duplicateLiveIds(markdown: string): string[] {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const f of liveFences(markdown)) {
    (seen.has(f.id) ? dupes : seen).add(f.id);
  }
  return [...dupes];
}

/** A TSX block's bundle, or why it would not build. */
export type Bundle = { ok: true; js: string } | { ok: false; error: string };
