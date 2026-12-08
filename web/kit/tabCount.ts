/** The count a tab shows: an ellipsis while its work runs, nothing for zero. */
export function tabCount(n: number, running = false): string {
  if (running) {
    return "…";
  }
  return n ? String(n) : "";
}
