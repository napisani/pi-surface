import { createContext, useContext } from "react";
import { createValueStore } from "../valueStore.ts";
import { NO_FILTERS, type Composer, type FileFilters } from "./lineItems.ts";

export function createReviewUi() {
  return {
    composerStore: createValueStore<Composer | null>(null),
    filterStore: createValueStore<FileFilters>(NO_FILTERS),
    collapsedStore: createValueStore<ReadonlySet<string>>(new Set()),
    tokenMenuStore: createValueStore<{ token: string; x: number; y: number } | null>(null),
    containsStore: createValueStore<{ pattern: string; files?: ReadonlySet<string>; error?: string }>({ pattern: "" }),
  };
}

export const defaultReviewUi = createReviewUi();
export const ReviewUiContext = createContext(defaultReviewUi);
export const useReviewUi = () => useContext(ReviewUiContext);
