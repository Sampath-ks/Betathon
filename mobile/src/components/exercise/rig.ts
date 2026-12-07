/**
 * The exercise figure is the same man as the home screen (assets/body/skin.jpg), cut into a body
 * and, for each arm, an upper arm and a forearm (assets/body/rig, made from the photo). Each piece
 * turns about its joint: shoulder for the upper arm, elbow for the forearm.
 *
 * The figure faces the viewer, so movements toward the viewer are shown by foreshortening: in a
 * curl the forearm shortens and then flips up past the elbow, in a front raise the whole arm
 * shortens toward the shoulder. Everything here is a worklet so it runs on the UI thread.
 *
 * Coordinates are the photo's, at half size (450 × 796). Angles are degrees, clockwise.
 */
import type { ExerciseId } from "@/lib/exercise/types";

export type Pt = [number, number];
type Rect = [number, number, number, number];

interface ArmRig {
  upper: Rect;
  fore: Rect;
  sh: Pt;
  el: Pt;
  wr: Pt;
  palm: Pt;
}

/** Where each piece sits in the photo, and where its joints are. Generated with the cut-out images. */
export const RIG: { size: [number, number]; arms: { L: ArmRig; R: ArmRig } } = {
  size: [450, 796],
  arms: {
    L: { upper: [96, 168, 62, 145], fore: [51, 286, 92, 171], sh: [141.5, 201], el: [116, 297.5], wr: [89, 385], palm: [80, 411] },
    R: { upper: [287, 170, 62, 144], fore: [301, 286, 90, 172], sh: [306.5, 201], el: [327.5, 297.5], wr: [357.5, 385], palm: [368.5, 411] },
  },
};

/** The part of the photo the figure shows: room above the head for presses and at the sides for raises. */
export const VIEW = { x: -125, y: -60, w: 700, h: 640 };

export type Side = "L" | "R";

/** One step of a transform; a list of them is applied last-first, like Skia's `transform`. */
export type Op = { k: "t"; x: number; y: number } | { k: "r"; a: number } | { k: "sy"; s: number };

export interface ArmPose {
  /** Shoulder turn, degrees (positive = outward for the left-hand arm). */
  a1: number;
  /** Foreshortening of the whole arm along its length (front raise). 1 = none. */
  s1: number;
  /** Elbow turn relative to the upper arm. */
  a2: number;
  /** Foreshortening of the forearm along its length (curl); negative = folded up past the elbow. */
  s2: number;
}

const REST: ArmPose = { a1: 0, s1: 1, a2: 0, s2: 1 };

function axisDeg(from: Pt, to: Pt): number {
  "worklet";
  // Angle from straight down, clockwise.
  return (Math.atan2(-(to[0] - from[0]), to[1] - from[1]) * 180) / Math.PI;
}

function signedFloor(v: number, min: number): number {
  "worklet";
  if (Math.abs(v) >= min) return v;
  return v < 0 ? -min : min;
}

/** How one arm is posed at a point in the movement. p: 0 = start, 1 = target reached. */
export function armPose(exercise: ExerciseId | null, rawP: number, side: Side): ArmPose {
  "worklet";
  if (!exercise || !Number.isFinite(rawP)) return REST;
  const p = Math.max(0, Math.min(1.25, rawP));
  // The left-hand arm (the man's right) turns clockwise to go outward; the other mirrors it.
  const m = side === "L" ? 1 : -1;
  switch (exercise) {
    case "lateralRaise":
      return { a1: m * 78 * p, s1: 1, a2: m * -4 * p, s2: 1 };
    case "shoulderPress":
      // From elbows out at shoulder height with forearms up, to arms straight overhead.
      return { a1: m * (75 + 75 * p), s1: 1, a2: m * (88 - 80 * p), s2: 1 };
    case "bicepCurl": {
      const f = (Math.min(1.1, p) * 150 * Math.PI) / 180;
      return { a1: m * -3 * p, s1: 1, a2: m * -12 * p, s2: signedFloor(Math.cos(f), 0.1) };
    }
    case "armRaise": {
      // Straight arms swing up in front: they pass toward the viewer (shorter), then rise above
      // the shoulders, reaching up at the top of the rep so the raise reads clearly.
      const a = (Math.min(1.25, p) * 125 * Math.PI) / 180;
      return { a1: m * -10 * Math.min(1, p), s1: signedFloor(Math.cos(a), 0.18), a2: 0, s2: 1 };
    }
    default:
      // An exercise this figure doesn't know (e.g. from older saved data): stand still.
      return REST;
  }
}

/** Transform steps for the upper arm, and for the forearm (which includes the upper arm's). */
export function armOps(side: Side, pose: ArmPose): { upper: Op[]; fore: Op[] } {
  "worklet";
  const r = RIG.arms[side];
  const ua = axisDeg(r.sh, r.el);
  const fa = axisDeg(r.el, r.wr);
  const upper: Op[] = [
    { k: "t", x: r.sh[0], y: r.sh[1] },
    { k: "r", a: pose.a1 },
    { k: "r", a: ua },
    { k: "sy", s: pose.s1 },
    { k: "r", a: -ua },
    { k: "t", x: -r.sh[0], y: -r.sh[1] },
  ];
  const fore: Op[] = upper.concat([
    { k: "t", x: r.el[0], y: r.el[1] },
    { k: "r", a: pose.a2 },
    { k: "r", a: fa },
    { k: "sy", s: pose.s2 },
    { k: "r", a: -fa },
    { k: "t", x: -r.el[0], y: -r.el[1] },
  ]);
  return { upper, fore };
}

/** Where a photo point ends up after the transform steps. */
export function applyOps(ops: Op[], pt: Pt): Pt {
  "worklet";
  let x = pt[0];
  let y = pt[1];
  for (let i = ops.length - 1; i >= 0; i--) {
    const o = ops[i];
    if (o.k === "t") {
      x += o.x;
      y += o.y;
    } else if (o.k === "r") {
      const a = (o.a * Math.PI) / 180;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const nx = x * c - y * s;
      y = x * s + y * c;
      x = nx;
    } else {
      y *= o.s;
    }
  }
  return [x, y];
}

type SkTransform = { translateX: number } | { translateY: number } | { rotate: number } | { scaleY: number };

/** The same steps in the form Skia's `transform` prop takes. */
export function skiaTransform(ops: Op[]): SkTransform[] {
  "worklet";
  const out: SkTransform[] = [];
  for (let i = 0; i < ops.length; i++) {
    const o = ops[i];
    if (o.k === "t") {
      out.push({ translateX: o.x });
      out.push({ translateY: o.y });
    } else if (o.k === "r") {
      out.push({ rotate: (o.a * Math.PI) / 180 });
    } else {
      out.push({ scaleY: o.s });
    }
  }
  return out;
}

/** Both hands (palms) at a point in the movement: for the trail, the glow and the target marker. */
export function handsAt(exercise: ExerciseId | null, p: number): [Pt, Pt] {
  "worklet";
  const l = applyOps(armOps("L", armPose(exercise, p, "L")).fore, RIG.arms.L.palm);
  const r = applyOps(armOps("R", armPose(exercise, p, "R")).fore, RIG.arms.R.palm);
  return [l, r];
}
