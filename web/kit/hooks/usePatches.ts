import { parsePatchFiles, type FileDiffMetadata } from "@pierre/diffs";
import { useEffect, useState } from "react";
import { textRoute, useRevision, useRouteScope } from "../store.ts";
import { fetchText } from "./fetchText.ts";

let cached: { revision: string; patches: Promise<Map<string, FileDiffMetadata>> } | undefined;

function loadPatches(revision: string, scope?: string): Promise<Map<string, FileDiffMetadata>> {
  if (cached?.revision !== revision) {
    const patches = fetchText(textRoute("diff", scope)).then((text) => {
      const map = new Map<string, FileDiffMetadata>();
      // pierre caches highlighting by key, so each revision needs its own prefix.
      for (const patch of parsePatchFiles(text, `rev-${revision}`)) {
        for (const file of patch.files) {
          map.set(file.name, file);
        }
      }
      return map;
    });
    patches.catch(() => { if (cached?.patches === patches) { cached = undefined; } });
    cached = { revision, patches };
  }
  return cached.patches;
}

export interface LoadedPatches {
  /** The page revision these patches were read at; load file contents under it too. */
  revision: string;
  patches: ReadonlyMap<string, FileDiffMetadata>;
}

/**
 * The page's diff parsed into per-file metadata, once per revision. pierre
 * hydrates these objects in place, so the same revision always yields the same objects.
 */
export function usePatches(onError?: (message: string) => void): ReadonlyMap<string, FileDiffMetadata> | undefined {
  return useLoadedPatches(onError)?.patches;
}

/**
 * Like usePatches, with the revision the patches belong to. The last revision's diff stays
 * until the next one has loaded: an empty frame between them blinks the whole diff view.
 */
export function useLoadedPatches(onError?: (message: string) => void): LoadedPatches | undefined {
  const revision = useRevision();
  const scope = useRouteScope();
  const [loaded, setLoaded] = useState<LoadedPatches>();
  useEffect(() => {
    let current = true;
    loadPatches(revision, scope).then(
      (patches) => current && setLoaded({ revision, patches }),
      (error: Error) => current && onError?.(`Could not load the diff: ${error.message}`),
    );
    return () => {
      current = false;
    };
  }, [revision, scope, onError]);
  return loaded;
}
