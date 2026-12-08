import { useEffect, useState } from "react";
import { fetchText } from "../../../../web/kit/hooks/fetchText.ts";
import { CatalogIndex, type Catalog } from "../catalog.ts";
import type { KeybindingsState } from "../state.ts";
import { useKeybindings } from "./hooks.ts";

const selectRevision = (s: KeybindingsState) => s.catalog?.revision ?? "";

let loaded: { revision: string; index: Promise<CatalogIndex> } | undefined;

function load(revision: string): Promise<CatalogIndex> {
  if (loaded?.revision !== revision) {
    const index = fetchText(`r/catalog?${new URLSearchParams({ rev: revision })}`).then((text) => {
      // SAFETY: the server decoded the catalog against its schema before serving it.
      return new CatalogIndex(JSON.parse(text) as Catalog);
    });
    index.catch(() => {
      loaded = undefined;
    });
    loaded = { revision, index };
  }
  return loaded.index;
}

/** The current catalog's lookups, refetched when the agent or a refresh loads a new one. */
export function useCatalog(): { index?: CatalogIndex; error?: string } {
  const revision = useKeybindings(selectRevision);
  const [state, setState] = useState<{ revision?: string; index?: CatalogIndex; error?: string }>({});
  useEffect(() => {
    if (!revision) {
      return;
    }
    let current = true;
    load(revision).then(
      (index) => current && setState({ revision, index }),
      (error: Error) => current && setState({ revision, error: error.message }),
    );
    return () => {
      current = false;
    };
  }, [revision]);
  return state;
}
