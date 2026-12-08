import { useEffect } from "react";
import { fetchText } from "../hooks/fetchText.ts";
import { textRoute, useRevision, useRouteScope } from "../store.ts";
import { useReviewUi } from "./ui.ts";

const PAUSE_MS = 250;

/**
 * Asks the server which changed files match `pattern` once typing pauses, and
 * again when the review refreshes. A stale answer never replaces a newer one.
 */
export function useContains(pattern: string): void {
  const revision = useRevision();
  const scope = useRouteScope();
  const { containsStore } = useReviewUi();
  useEffect(() => {
    if (!pattern) {
      containsStore.set({ pattern });
      return undefined;
    }
    let current = true;
    const timer = setTimeout(() => {
      fetchText(textRoute("grep", scope, { pattern })).then(
        (text) => current && containsStore.set({ pattern, files: new Set(text.split("\n").filter(Boolean)) }),
        (error: Error) => current && containsStore.set({ pattern, error: error.message }),
      );
    }, PAUSE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [pattern, revision, scope, containsStore]);
}
