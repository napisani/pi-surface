import type { CodeRef, LabeledVisual } from "./code.ts";

/** One review unit: the ranges, often across files, that make up one idea in the change. */
export interface TourStepInput {
  title: string;
  body: string;
  refs: CodeRef[];
  visual?: LabeledVisual;
}

export interface TourStep extends TourStepInput {
  id: string;
}
