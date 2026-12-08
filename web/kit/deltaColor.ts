import type { SpecDimension } from "../../src/kit/options.ts";

/** Green for a move the dimension's direction counts as a gain, red for a cost. */
export function deltaColor(dimension: SpecDimension, v: number): string {
  if (v === 0) {
    return "var(--faint)";
  }
  const gain = dimension.direction === "benefit" ? v > 0 : v < 0;
  return gain ? "var(--green)" : "var(--rose)";
}
