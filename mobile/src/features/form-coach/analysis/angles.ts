/**
 * Joint-angle math on 2D landmarks. Landmarks are normalised to a frame that is usually not
 * square, so x is scaled by the frame's aspect ratio (width / height) to measure true angles.
 */

export interface Pt {
  x: number;
  y: number;
}

const DEG = 180 / Math.PI;

/** The angle at `b` between b→a and b→c, in degrees (0–180). NaN if a segment has no length. */
export function angleAt(a: Pt, b: Pt, c: Pt, aspect = 1): number {
  const ux = (a.x - b.x) * aspect;
  const uy = a.y - b.y;
  const vx = (c.x - b.x) * aspect;
  const vy = c.y - b.y;
  const lu = Math.hypot(ux, uy);
  const lv = Math.hypot(vx, vy);
  if (lu < 1e-6 || lv < 1e-6) return NaN;
  const cos = Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv)));
  return Math.acos(cos) * DEG;
}

/** How far the segment from `top` to `bottom` leans away from straight down, in degrees (0–180). */
export function leanFromVertical(top: Pt, bottom: Pt, aspect = 1): number {
  const dx = (bottom.x - top.x) * aspect;
  const dy = bottom.y - top.y;
  if (Math.hypot(dx, dy) < 1e-6) return NaN;
  return Math.abs(Math.atan2(dx, dy)) * DEG;
}

/**
 * Signed distance of `p` from the line through `a` and `c`, as a fraction of |ac|. Positive when
 * `p` is below the line on screen (larger y), e.g. sagging hips in a plank.
 */
export function offsetFromLine(a: Pt, c: Pt, p: Pt, aspect = 1): number {
  const ax = a.x * aspect;
  const cx = c.x * aspect;
  const px = p.x * aspect;
  const dx = cx - ax;
  const dy = c.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return 0;
  // Cross product, oriented so that "below" is positive whichever way the line points.
  const cross = (dx * (p.y - a.y) - dy * (px - ax)) / (len * len);
  return dx >= 0 ? cross : -cross;
}

export function midpoint(a: Pt, b: Pt): Pt {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Exponential smoothing for a noisy value; NaN inputs are skipped. */
export class Smoother {
  private value: number | null = null;
  private readonly alpha: number;

  constructor(alpha: number) {
    this.alpha = alpha;
  }

  push(v: number): number | null {
    if (!Number.isFinite(v)) return this.value;
    this.value = this.value === null ? v : this.value + (v - this.value) * this.alpha;
    return this.value;
  }

  reset(): void {
    this.value = null;
  }
}
