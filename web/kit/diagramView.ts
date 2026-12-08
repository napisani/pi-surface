// The pan and zoom of a diagram viewer. Pure, so the Node tests cover it.

export interface View {
  scale: number;
  x: number;
  y: number;
}

export const FIT: View = { scale: 1, x: 0, y: 0 };
export const MIN_SCALE = 0.25;
export const MAX_SCALE = 8;
/** One button press or one wheel notch. */
export const STEP = 1.25;

const clamp = (scale: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

/** Scales by factor around a point in the viewport, so the point under it stays put. */
export function zoomAt(view: View, factor: number, px: number, py: number): View {
  const scale = clamp(view.scale * factor);
  const k = scale / view.scale;
  return { scale, x: px - (px - view.x) * k, y: py - (py - view.y) * k };
}

export const panBy = (view: View, dx: number, dy: number): View => ({ ...view, x: view.x + dx, y: view.y + dy });

/** The zoom factor for a wheel event's vertical delta; pinch gestures arrive as small deltas. */
export const wheelFactor = (deltaY: number): number => Math.exp(-Math.max(-50, Math.min(50, deltaY)) / 100);
