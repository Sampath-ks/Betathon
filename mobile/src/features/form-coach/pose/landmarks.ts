/**
 * MediaPipe Pose landmarks (33 points), as the camera page sends them, and the mapping from
 * camera-frame coordinates to the screen. Pure TypeScript so it can be unit-tested.
 *
 * Coordinates are normalised to the camera frame: x right, y down, 0–1. `v` is visibility
 * (0–1), MediaPipe's confidence that the point is in view.
 */

export interface Lm {
  x: number;
  y: number;
  v: number;
}

/** One body: 33 landmarks in MediaPipe's order. */
export type Pose = Lm[];

/** The landmarks Form Coach uses, by MediaPipe index. */
export const J = {
  nose: 0,
  lShoulder: 11,
  rShoulder: 12,
  lElbow: 13,
  rElbow: 14,
  lWrist: 15,
  rWrist: 16,
  lHip: 23,
  rHip: 24,
  lKnee: 25,
  rKnee: 26,
  lAnkle: 27,
  rAnkle: 28,
  lHeel: 29,
  rHeel: 30,
  lFoot: 31,
  rFoot: 32,
} as const;

/** The skeleton drawn on screen: pairs of landmark indices. */
export const BONES: [number, number][] = [
  [J.lShoulder, J.rShoulder],
  [J.lShoulder, J.lElbow],
  [J.lElbow, J.lWrist],
  [J.rShoulder, J.rElbow],
  [J.rElbow, J.rWrist],
  [J.lShoulder, J.lHip],
  [J.rShoulder, J.rHip],
  [J.lHip, J.rHip],
  [J.lHip, J.lKnee],
  [J.lKnee, J.lAnkle],
  [J.rHip, J.rKnee],
  [J.rKnee, J.rAnkle],
  [J.lAnkle, J.lHeel],
  [J.lHeel, J.lFoot],
  [J.lAnkle, J.lFoot],
  [J.rAnkle, J.rHeel],
  [J.rHeel, J.rFoot],
  [J.rAnkle, J.rFoot],
];

/** The joints drawn as dots. */
export const JOINTS: number[] = [
  J.nose, J.lShoulder, J.rShoulder, J.lElbow, J.rElbow, J.lWrist, J.rWrist,
  J.lHip, J.rHip, J.lKnee, J.rKnee, J.lAnkle, J.rAnkle, J.lFoot, J.rFoot,
];

/** Confidence a landmark must have to count as seen. */
export const MIN_VISIBILITY = 0.5;

export function seen(pose: Pose, i: number, min = MIN_VISIBILITY): boolean {
  const p = pose[i];
  return Boolean(p) && p.v >= min && p.x >= -0.02 && p.x <= 1.02 && p.y >= -0.02 && p.y <= 1.02;
}

/**
 * The front camera's picture is shown mirrored, like a mirror. Flip the landmarks the same way so
 * everything (overlay, "move left/right") matches what the user sees.
 */
export function mirrorPose(pose: Pose): Pose {
  return pose.map((p) => ({ x: 1 - p.x, y: p.y, v: p.v }));
}

/** Bounding box of the landmarks that are seen, in frame coordinates; null if too few. */
export function boundingBox(pose: Pose): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let n = 0;
  for (let i = 0; i < pose.length; i++) {
    if (!seen(pose, i)) continue;
    const p = pose[i];
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
    n++;
  }
  return n >= 4 ? { x0, y0, x1, y1 } : null;
}

/**
 * Where a frame point lands on a view that shows the frame with `object-fit: cover` (scaled to
 * fill, centred, the overflow cropped), which is how the camera page shows the video.
 */
export function coverMap(frameW: number, frameH: number, viewW: number, viewH: number): (x: number, y: number) => [number, number] {
  const scale = Math.max(viewW / frameW, viewH / frameH);
  const offX = (viewW - frameW * scale) / 2;
  const offY = (viewH - frameH * scale) / 2;
  return (x, y) => [offX + x * frameW * scale, offY + y * frameH * scale];
}

/**
 * The part of the frame (normalised) that is visible on the view under `object-fit: cover`.
 * Positioning uses it so "in frame" means "on screen", not just "in the camera picture".
 */
export function visibleWindow(frameW: number, frameH: number, viewW: number, viewH: number): { x0: number; y0: number; x1: number; y1: number } {
  const scale = Math.max(viewW / frameW, viewH / frameH);
  const w = viewW / (frameW * scale);
  const h = viewH / (frameH * scale);
  return { x0: (1 - w) / 2, y0: (1 - h) / 2, x1: (1 + w) / 2, y1: (1 + h) / 2 };
}

/** Re-express a pose relative to a window of the frame, so 0–1 spans just that window. */
export function toWindow(pose: Pose, win: { x0: number; y0: number; x1: number; y1: number }): Pose {
  const w = win.x1 - win.x0;
  const h = win.y1 - win.y0;
  return pose.map((p) => ({ x: (p.x - win.x0) / w, y: (p.y - win.y0) / h, v: p.v }));
}
