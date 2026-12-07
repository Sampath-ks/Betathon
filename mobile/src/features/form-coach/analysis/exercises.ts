/**
 * Every Form Coach exercise in one table: which way to face the camera, which joint angle counts
 * the reps and its thresholds, and the form checks with their cues.
 *
 * Angles are in degrees, measured on the screen picture. "down" exercises close the joint during
 * the rep (squat knee, curl elbow); "up" ones open it (shoulder press elbow).
 */
import { J, seen } from "../pose/landmarks.ts";
import type { Pose } from "../pose/landmarks.ts";
import { angleAt, leanFromVertical, midpoint, offsetFromLine } from "./angles.ts";

export type FormExerciseId = "squat" | "pushup" | "lunge" | "plank" | "curl" | "press";

export type FaultId = "back" | "hipsSag" | "hipsHigh" | "elbowsOut" | "chestUp" | "swing";

/** A form problem seen on this frame, and the joints to colour red. */
export interface Fault {
  id: FaultId;
  joints: number[];
}

/** The angle that drives the rep counter, and the joint it's measured at (for the label). */
export interface Measure {
  angle: number;
  joint: number;
}

export interface RepThresholds {
  dir: "down" | "up";
  /** Past this the rep has started. */
  enter: number;
  /** The goal at the bottom of the rep (top for "up"). Missing it: the depth cue. */
  target: number;
  /** Back past this the rep is complete. Turning back before it: the return cue. */
  finish: number;
  /** Faster reps than this (ms) get "Slow down". */
  minRepMs: number;
}

export interface FormExercise {
  id: FormExerciseId;
  name: string;
  /** Side view: side-on to the camera. Front view: facing it. */
  view: "side" | "front";
  kind: "reps" | "hold";
  /** One line for the picker. */
  blurb: string;
  /** How to set up: phone placement and starting position. */
  setup: string[];
  /** MET value, for the calorie estimate. */
  met: number;
  /** The landmarks that must be seen (at least one side for side view). */
  needs: { both: number[]; eitherSide: [number[], number[]] };
  measure: (pose: Pose, aspect: number) => Measure | null;
  reps?: RepThresholds;
  /** Cue when the rep didn't reach the target, and when it didn't come all the way back. */
  depthCue: string;
  returnCue: string;
  /** Form checks; `inRep` is false while standing at the start position. */
  faults: (pose: Pose, aspect: number, inRep: boolean) => Fault[];
}

export const FAULT_CUES: Record<FaultId, string> = {
  back: "Keep your back straight",
  hipsSag: "Hips up",
  hipsHigh: "Lower your hips a little",
  elbowsOut: "Elbows at your sides",
  chestUp: "Keep your chest up",
  swing: "Don't swing, keep your body still",
};

/** One side of the body: its landmark indices. */
interface Side {
  shoulder: number;
  elbow: number;
  wrist: number;
  hip: number;
  knee: number;
  ankle: number;
}
const LEFT: Side = { shoulder: J.lShoulder, elbow: J.lElbow, wrist: J.lWrist, hip: J.lHip, knee: J.lKnee, ankle: J.lAnkle };
const RIGHT: Side = { shoulder: J.rShoulder, elbow: J.rElbow, wrist: J.rWrist, hip: J.rHip, knee: J.rKnee, ankle: J.rAnkle };

function vis(pose: Pose, ids: number[]): number {
  let s = 0;
  for (const i of ids) s += pose[i]?.v ?? 0;
  return s / ids.length;
}

/** Side view: the side nearer the camera (the one MediaPipe sees best). */
function nearSide(pose: Pose, ids: (s: Side) => number[]): Side | null {
  const l = ids(LEFT);
  const r = ids(RIGHT);
  const lOk = l.every((i) => seen(pose, i));
  const rOk = r.every((i) => seen(pose, i));
  if (!lOk && !rOk) return null;
  if (lOk && rOk) return vis(pose, l) >= vis(pose, r) ? LEFT : RIGHT;
  return lOk ? LEFT : RIGHT;
}

/** An angle measured on the near side (side view). */
function sideAngle(pose: Pose, aspect: number, pick: (s: Side) => [number, number, number]): Measure | null {
  const s = nearSide(pose, (x) => pick(x));
  if (!s) return null;
  const [a, b, c] = pick(s);
  const angle = angleAt(pose[a], pose[b], pose[c], aspect);
  return Number.isFinite(angle) ? { angle, joint: b } : null;
}

/** Front view: the average of both arms when both are seen, else the one that is. */
function bothArms(pose: Pose, aspect: number, pick: (s: Side) => [number, number, number]): Measure | null {
  const out: Measure[] = [];
  for (const s of [LEFT, RIGHT]) {
    const [a, b, c] = pick(s);
    if (!seen(pose, a) || !seen(pose, b) || !seen(pose, c)) continue;
    const angle = angleAt(pose[a], pose[b], pose[c], aspect);
    if (Number.isFinite(angle)) out.push({ angle, joint: b });
  }
  if (!out.length) return null;
  return { angle: out.reduce((n, m) => n + m.angle, 0) / out.length, joint: out[0].joint };
}

/** Trunk lean from vertical (shoulder midpoint to hip midpoint), using whatever is seen. */
function trunkLean(pose: Pose, aspect: number): { lean: number; joints: number[] } | null {
  const sh = [J.lShoulder, J.rShoulder].filter((i) => seen(pose, i));
  const hp = [J.lHip, J.rHip].filter((i) => seen(pose, i));
  if (!sh.length || !hp.length) return null;
  const top = sh.length === 2 ? midpoint(pose[sh[0]], pose[sh[1]]) : pose[sh[0]];
  const bottom = hp.length === 2 ? midpoint(pose[hp[0]], pose[hp[1]]) : pose[hp[0]];
  const lean = leanFromVertical(top, bottom, aspect);
  return Number.isFinite(lean) ? { lean, joints: [...sh, ...hp] } : null;
}

/** Plank / push-up body line: hips sagging below or piked above the shoulder–ankle line. */
function bodyLine(pose: Pose, aspect: number, tolerance: number): Fault[] {
  const s = nearSide(pose, (x) => [x.shoulder, x.hip, x.ankle]);
  if (!s) return [];
  const off = offsetFromLine(pose[s.shoulder], pose[s.ankle], pose[s.hip], aspect);
  const joints = [s.shoulder, s.hip, s.ankle];
  if (off > tolerance) return [{ id: "hipsSag", joints }];
  if (off < -tolerance) return [{ id: "hipsHigh", joints }];
  return [];
}

const SIDE_NEEDS_LEGS: FormExercise["needs"] = {
  both: [J.nose],
  eitherSide: [[J.lShoulder, J.lHip, J.lKnee, J.lAnkle], [J.rShoulder, J.rHip, J.rKnee, J.rAnkle]],
};
const SIDE_NEEDS_ALL: FormExercise["needs"] = {
  both: [J.nose],
  eitherSide: [
    [J.lShoulder, J.lElbow, J.lWrist, J.lHip, J.lKnee, J.lAnkle],
    [J.rShoulder, J.rElbow, J.rWrist, J.rHip, J.rKnee, J.rAnkle],
  ],
};
const FRONT_NEEDS: FormExercise["needs"] = {
  both: [J.nose, J.lShoulder, J.rShoulder, J.lElbow, J.rElbow, J.lWrist, J.rWrist, J.lHip, J.rHip],
  eitherSide: [[J.lKnee, J.lAnkle], [J.rKnee, J.rAnkle]],
};

export const FORM_EXERCISES: Record<FormExerciseId, FormExercise> = {
  squat: {
    id: "squat",
    name: "Squat",
    view: "side",
    kind: "reps",
    blurb: "Side view · legs and glutes",
    setup: [
      "Prop the phone up at about hip height, 2–3 m away.",
      "Stand side-on to the camera, feet shoulder-width apart.",
      "Arms forward for balance if you like.",
    ],
    met: 5,
    needs: SIDE_NEEDS_LEGS,
    measure: (p, a) => sideAngle(p, a, (s) => [s.hip, s.knee, s.ankle]),
    reps: { dir: "down", enter: 145, target: 100, finish: 158, minRepMs: 1200 },
    depthCue: "Go lower",
    returnCue: "Stand all the way up",
    faults: (p, a, inRep) => {
      if (!inRep) return [];
      const t = trunkLean(p, a);
      return t && t.lean > 52 ? [{ id: "chestUp", joints: t.joints }] : [];
    },
  },
  pushup: {
    id: "pushup",
    name: "Push-up",
    view: "side",
    kind: "reps",
    blurb: "Side view · chest, arms and core",
    setup: [
      "Put the phone on the floor 2 m to your side, propped up so it sees you lying down.",
      "Side-on to the camera, hands under your shoulders.",
      "Start at the top with straight arms.",
    ],
    met: 8,
    needs: SIDE_NEEDS_ALL,
    measure: (p, a) => sideAngle(p, a, (s) => [s.shoulder, s.elbow, s.wrist]),
    reps: { dir: "down", enter: 135, target: 95, finish: 150, minRepMs: 1000 },
    depthCue: "Go lower",
    returnCue: "Push all the way up",
    faults: (p, a) => bodyLine(p, a, 0.09),
  },
  lunge: {
    id: "lunge",
    name: "Lunge",
    view: "side",
    kind: "reps",
    blurb: "Side view · legs, glutes and balance",
    setup: [
      "Prop the phone up at about hip height, 2–3 m away.",
      "Stand side-on to the camera.",
      "Step forward and lower your back knee toward the floor, then come back up.",
    ],
    met: 4,
    needs: SIDE_NEEDS_LEGS,
    // The front knee is the one that bends most; either may be nearer the camera.
    measure: (p, a) => {
      const out: Measure[] = [];
      for (const s of [LEFT, RIGHT]) {
        if (![s.hip, s.knee, s.ankle].every((i) => seen(p, i, 0.4))) continue;
        const angle = angleAt(p[s.hip], p[s.knee], p[s.ankle], a);
        if (Number.isFinite(angle)) out.push({ angle, joint: s.knee });
      }
      return out.length ? out.reduce((m, x) => (x.angle < m.angle ? x : m)) : null;
    },
    reps: { dir: "down", enter: 140, target: 105, finish: 155, minRepMs: 1200 },
    depthCue: "Go lower",
    returnCue: "Stand all the way up",
    faults: (p, a, inRep) => {
      if (!inRep) return [];
      const t = trunkLean(p, a);
      return t && t.lean > 28 ? [{ id: "back", joints: t.joints }] : [];
    },
  },
  plank: {
    id: "plank",
    name: "Plank",
    view: "side",
    kind: "hold",
    blurb: "Side view · core hold",
    setup: [
      "Put the phone on the floor 2 m to your side, propped up so it sees you lying down.",
      "Side-on to the camera, on your forearms or hands.",
      "Body in one straight line from shoulders to ankles.",
    ],
    met: 4,
    needs: { both: [J.nose], eitherSide: [[J.lShoulder, J.lHip, J.lAnkle], [J.rShoulder, J.rHip, J.rAnkle]] },
    // The body-line angle, for the live label.
    measure: (p, a) => sideAngle(p, a, (s) => [s.shoulder, s.hip, s.ankle]),
    depthCue: "",
    returnCue: "",
    faults: (p, a) => bodyLine(p, a, 0.08),
  },
  curl: {
    id: "curl",
    name: "Bicep curl",
    view: "front",
    kind: "reps",
    blurb: "Front view · biceps",
    setup: [
      "Prop the phone up at chest height, 2–3 m away.",
      "Face the camera, arms by your sides, palms forward.",
      "Keep your elbows tucked in and curl both hands up.",
    ],
    met: 3.5,
    needs: FRONT_NEEDS,
    measure: (p, a) => bothArms(p, a, (s) => [s.shoulder, s.elbow, s.wrist]),
    reps: { dir: "down", enter: 120, target: 65, finish: 140, minRepMs: 1000 },
    depthCue: "Curl all the way up",
    returnCue: "Straighten your arms at the bottom",
    faults: (p, a) => {
      const out: Fault[] = [];
      const bad: number[] = [];
      for (const s of [LEFT, RIGHT]) {
        if (!seen(p, s.shoulder) || !seen(p, s.elbow)) continue;
        if (leanFromVertical(p[s.shoulder], p[s.elbow], a) > 32) bad.push(s.shoulder, s.elbow);
      }
      if (bad.length) out.push({ id: "elbowsOut", joints: bad });
      const t = trunkLean(p, a);
      if (t && t.lean > 14) out.push({ id: "swing", joints: t.joints });
      return out;
    },
  },
  press: {
    id: "press",
    name: "Shoulder press",
    view: "front",
    kind: "reps",
    blurb: "Front view · shoulders and arms",
    setup: [
      "Prop the phone up at chest height, 2–3 m away.",
      "Face the camera, hands at shoulder height, elbows bent below them.",
      "Press both hands straight up overhead, then lower back to your shoulders.",
    ],
    met: 3.5,
    needs: FRONT_NEEDS,
    measure: (p, a) => bothArms(p, a, (s) => [s.shoulder, s.elbow, s.wrist]),
    reps: { dir: "up", enter: 118, target: 155, finish: 102, minRepMs: 1000 },
    depthCue: "Push all the way up",
    returnCue: "Bring your hands back to your shoulders",
    faults: (p, a, inRep) => {
      if (!inRep) return [];
      const t = trunkLean(p, a);
      return t && t.lean > 14 ? [{ id: "back", joints: t.joints }] : [];
    },
  },
};

export const FORM_EXERCISE_IDS = Object.keys(FORM_EXERCISES) as FormExerciseId[];

export function isFormExerciseId(id: unknown): id is FormExerciseId {
  return typeof id === "string" && id in FORM_EXERCISES;
}
