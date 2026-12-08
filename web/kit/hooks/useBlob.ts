import { useEffect, useState } from "react";
import type { Rev } from "../../../src/kit/code.ts";
import { textRoute, useRevision, useRouteScope } from "../store.ts";
import { fetchText } from "./fetchText.ts";

let cacheRevision = "";
const cache = new Map<string, Promise<string>>();

/** A file's text at one revision from the blob route, fetched once per page revision. */
export function loadBlob(revision: string, rev: Rev, path: string, scope?: string): Promise<string> {
  if (revision !== cacheRevision) {
    cacheRevision = revision;
    cache.clear();
  }
  const key = `${rev}:${path}`;
  let text = cache.get(key);
  if (!text) {
    text = fetchText(textRoute("blob", scope, { rev, path }));
    text.catch(() => { if (cache.get(key) === text) { cache.delete(key); } });
    cache.set(key, text);
  }
  return text;
}

export interface BlobState {
  text?: string;
  error?: string;
}

export function useBlob(rev: Rev, path: string): BlobState {
  const revision = useRevision();
  const scope = useRouteScope();
  const file = `${rev}:${path}`;
  const key = `${revision}:${file}`;
  const [state, setState] = useState<BlobState & { key?: string; file?: string }>({});
  useEffect(() => {
    let current = true;
    loadBlob(revision, rev, path, scope).then(
      (text) => current && setState({ key, file, text }),
      (error: Error) => current && setState({ key, file, error: error.message }),
    );
    return () => {
      current = false;
    };
  }, [key, file, revision, rev, path, scope]);
  // A refresh re-reads the same file; keeping its last text avoids a blank frame until it arrives.
  return state.key === key || state.file === file ? state : {};
}
