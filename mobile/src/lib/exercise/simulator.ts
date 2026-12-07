/**
 * Simulated sensor stream for demo mode and tests. It produces raw accelerometer and gyroscope
 * readings (not the finished signal), so the real detector does all the work.
 */
import { CALIBRATION_MS, EXERCISES, SAMPLE_HZ } from "./config.ts";
import type { ExerciseId, MotionSample } from "./types.ts";

export interface SimOptions {
  reps?: number;
  /** Index of the rep done too fast (-1 for none). */
  fastRep?: number;
  /** Index of the rep with partial range (-1 for none). */
  partialRep?: number;
  /** Accelerometer noise in g. */
  noise?: number;
  seed?: number;
  /** Still time before the first rep, after calibration. */
  leadMs?: number;
  /** Rep length multiplier: >1 is slower. */
  tempo?: number;
  /** Peak as a share of the target range (1 = exactly the target). */
  depth?: number;
}

export interface SimSet {
  samples: MotionSample[];
  /** What the detector should find. */
  expected: { reps: number; tooFast: number; partial: number };
}

/** Deterministic random numbers, so tests and demos repeat exactly. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function gauss(rand: () => number): number {
  const u = Math.max(1e-9, rand());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

interface Segment {
  startMs: number;
  lengthMs: number;
  amplitude: number;
  exercise: ExerciseId;
}

/**
 * How each exercise turns a phone held in the hand, screen facing the leg: front raises and curls
 * swing it in the body's forward plane (about the phone's z axis), lateral raises out to the side
 * (about its x axis), and a press lifts it without turning.
 */
const AXIS: Record<ExerciseId, "x" | "z" | null> = { armRaise: "z", bicepCurl: "z", lateralRaise: "x", shoulderPress: null };

/** Rep plan for one exercise, starting at `cursor`. Returns the segments and where the next one may start. */
function planReps(exercise: ExerciseId, opts: SimOptions, rand: () => number, cursor: number): { segments: Segment[]; end: number } {
  const c = EXERCISES[exercise];
  const reps = opts.reps ?? 8;
  const fastRep = opts.fastRep ?? 2;
  const partialRep = opts.partialRep ?? 5;
  const tempo = opts.tempo ?? 1;
  const depth = opts.depth ?? 1.2;
  const normalMs = (c.signal === "lift" ? 2300 : 2000) * tempo;
  const pauseMs = 700;
  // Rep length at which the time spent out of the rest zone falls clearly under minRepMs.
  const fastMs = c.minRepMs * 1.3;
  // Lift reps move the phone about 35 cm (a shoulder press); partial ones about half that.
  const fullAmp = c.signal === "lift" ? 35 * depth : c.target * depth;
  const partialAmp = c.signal === "lift" ? 17 : c.countAt + 0.5 * (c.target - c.countAt);
  const segments: Segment[] = [];
  for (let i = 0; i < reps; i++) {
    const lengthMs = i === fastRep ? fastMs : normalMs * (0.95 + 0.1 * rand());
    // Smoothing trims the peak of a very quick arm rep, so it swings a little further. A rushed
    // press, though, is usually also a bit shallower.
    const rushed = c.signal === "lift" ? 0.85 : 1.15;
    const amplitude = i === partialRep ? partialAmp : fullAmp * (0.95 + 0.1 * rand()) * (i === fastRep ? rushed : 1);
    segments.push({ startMs: cursor, lengthMs, amplitude, exercise });
    cursor += lengthMs + pauseMs * (0.9 + 0.2 * rand());
  }
  return { segments, end: cursor };
}

type V3 = [number, number, number];
const crossV = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dotV = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Rodrigues: v turned by `rad` about the unit axis k. */
function rotate(v: V3, k: V3, rad: number): V3 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const kv = crossV(k, v);
  const d = dotV(k, v) * (1 - c);
  return [v[0] * c + kv[0] * s + k[0] * d, v[1] * c + kv[1] * s + k[1] * d, v[2] * c + kv[2] * s + k[2] * d];
}

/** Distance from the hand to the joint the movement turns about, in metres: the elbow for a curl,
 * the shoulder for raises. Swinging about that joint presses the phone toward it (ω²·r). */
const RADIUS: Record<ExerciseId, number> = { armRaise: 0.62, bicepCurl: 0.3, lateralRaise: 0.62, shoulderPress: 0 };

/**
 * Turns a rep plan into raw sensor samples. `rest` is the accelerometer reading with the arm down
 * (it points up, out of the floor). During an arm movement the phone turns about the exercise's
 * axis, so the up direction it sees turns the other way, and it also feels the swing: ω²·r toward
 * the joint and α·r along the path. A press just accelerates the phone up and down.
 */
function synthesize(segments: Segment[], totalMs: number, rest: V3, noise: number, rand: () => number, swing = true): MotionSample[] {
  // Shape of each rep: x = A·(1 − cos ωτ)²/4. It starts and ends with zero speed and zero
  // acceleration, like a real limb, and peaks at A halfway through.
  let k0 = 0;
  const at = (t: number): { s: Segment; x: number; v: number; a: number } | null => {
    while (k0 < segments.length && segments[k0].startMs + segments[k0].lengthMs < t) k0++;
    const s = segments[k0];
    if (!s || t < s.startMs) return null;
    const w = (2 * Math.PI) / (s.lengthMs / 1000);
    const tau = (t - s.startMs) / 1000;
    const c = Math.cos(w * tau);
    const sn = Math.sin(w * tau);
    return {
      s,
      x: (s.amplitude * (1 - c) ** 2) / 4,
      v: (s.amplitude * w * (1 - c) * sn) / 2,
      a: ((s.amplitude * w * w) / 2) * (1 + c - 2 * c * c),
    };
  };
  const restLen = Math.hypot(rest[0], rest[1], rest[2]);
  const towardJoint: V3 = [rest[0] / restLen, rest[1] / restLen, rest[2] / restLen];

  const samples: MotionSample[] = [];
  const step = 1000 / SAMPLE_HZ;
  for (let t = 0; t <= totalMs; t += step) {
    const m = at(t);
    let acc: V3 = rest;
    let gyro: V3 = [0, 0, 0];
    if (m) {
      const axisName = AXIS[m.s.exercise];
      if (axisName) {
        const k: V3 = axisName === "x" ? [1, 0, 0] : [0, 0, 1];
        const th = (m.x * Math.PI) / 180;
        const w = (m.v * Math.PI) / 180;
        const alpha = (m.a * Math.PI) / 180;
        const r = swing ? RADIUS[m.s.exercise] : 0;
        // A world-fixed vector seen from a phone turned by θ turns by −θ.
        const up = rotate(rest, k, -th);
        // The hand sits r below the joint along the arm, a direction fixed in the phone's frame.
        const tangential = crossV(k, towardJoint);
        const kin: V3 = [0, 1, 2].map((i) => (w * w * r * towardJoint[i] - alpha * r * tangential[i]) / 9.81) as V3;
        acc = [up[0] + kin[0], up[1] + kin[1], up[2] + kin[2]];
        gyro = [k[0] * w, k[1] * w, k[2] * w];
      } else {
        // Moving up with acceleration a (cm/s²) adds a/9.81 g along the up reading.
        const g = 1 + ((m.a / 100) * EXERCISES[m.s.exercise].direction) / 9.81;
        acc = [rest[0] * g, rest[1] * g, rest[2] * g];
      }
    }
    samples.push({
      t: Math.round(t),
      ax: acc[0] + noise * gauss(rand),
      ay: acc[1] + noise * gauss(rand),
      az: acc[2] + noise * gauss(rand),
      gx: gyro[0] + 0.02 * gauss(rand),
      gy: gyro[1] + 0.02 * gauss(rand),
      gz: gyro[2] + 0.02 * gauss(rand),
    });
  }
  return samples;
}

export function simulateSet(exercise: ExerciseId, opts: SimOptions = {}): SimSet {
  const reps = opts.reps ?? 8;
  const fastRep = opts.fastRep ?? 2;
  const partialRep = opts.partialRep ?? 5;
  const rand = rng(opts.seed ?? 7);
  const { segments, end } = planReps(exercise, opts, rand, CALIBRATION_MS + 200 + (opts.leadMs ?? 800));
  // Phone at rest, held upright and tipped slightly, at right angles to the axis it turns about.
  const rest: V3 = AXIS[exercise] === "z" ? [0.28, 0.96, 0] : [0, 0.96, 0.28];
  return {
    // Single sets feed the per-exercise rep counter, tuned without the swing's own forces.
    samples: synthesize(segments, end + 1200, rest, opts.noise ?? 0.015, rand, false),
    expected: {
      reps,
      tooFast: fastRep >= 0 && fastRep < reps ? 1 : 0,
      partial: partialRep >= 0 && partialRep < reps && partialRep !== fastRep ? 1 : 0,
    },
  };
}

export interface RoutineStep extends SimOptions {
  exercise: ExerciseId;
  /** Quiet time after this exercise, before the next one. */
  restMs?: number;
}

export interface Grip {
  /** The phone turned in the hand about the screen's normal, for the whole routine. */
  turnDeg?: number;
  /** The phone turned about its long axis, e.g. 90 = screen facing forward instead of the thigh. */
  rollDeg?: number;
  /** The grip settling this much further (about the screen's normal) right after calibration. */
  shiftDeg?: number;
}

export interface RoutineOptions {
  seed?: number;
  noise?: number;
  grip?: Grip;
  /** Start with the one forward arm raise that teaches the tracker which way is forward. Default true. */
  reference?: boolean;
}

/** Ms after the start when the reference raise has finished and the routine begins. */
export const REFERENCE_END_MS = CALIBRATION_MS + 700 + 2200 + 1500;

/** Several exercises one after another, from a single calibration: what auto-tracking sees. */
export function simulateRoutine(steps: RoutineStep[], o: RoutineOptions = {}): MotionSample[] {
  const rand = rng(o.seed ?? 7);
  const segments: Segment[] = [];
  let cursor = CALIBRATION_MS + 1000;
  if (o.reference ?? true) {
    segments.push({ startMs: CALIBRATION_MS + 700, lengthMs: 2200, amplitude: 85, exercise: "armRaise" });
    cursor = REFERENCE_END_MS;
  }
  for (const step of steps) {
    const plan = planReps(step.exercise, step, rand, cursor);
    segments.push(...plan.segments);
    cursor = plan.end + (step.restMs ?? 7000);
  }
  // Arm down, screen facing the leg, phone tipped slightly.
  const r = 1 / Math.hypot(0.15, 0.97, 0.15);
  const samples = synthesize(segments, cursor, [0.15 * r, 0.97 * r, 0.15 * r], o.noise ?? 0.015, rand);
  const grip = o.grip ?? {};
  if (!grip.turnDeg && !grip.shiftDeg && !grip.rollDeg) return samples;
  // A different grip is the same motion seen in a turned phone frame.
  const shiftAt = CALIBRATION_MS + 300;
  const roll = ((grip.rollDeg ?? 0) * Math.PI) / 180;
  return samples.map((s) => {
    const deg = (grip.turnDeg ?? 0) + (s.t >= shiftAt ? (grip.shiftDeg ?? 0) * Math.min(1, (s.t - shiftAt) / 400) : 0);
    const turn = (v: V3): V3 => rotate(rotate(v, [0, 1, 0], roll), [0, 0, 1], (deg * Math.PI) / 180);
    const a = turn([s.ax, s.ay, s.az]);
    const g = turn([s.gx, s.gy, s.gz]);
    return { t: s.t, ax: a[0], ay: a[1], az: a[2], gx: g[0], gy: g[1], gz: g[2] };
  });
}

/** The demo routine: four exercises with a pause between each. */
export const DEMO_ROUTINE: RoutineStep[] = [
  { exercise: "bicepCurl", reps: 6, fastRep: 3, partialRep: -1 },
  { exercise: "lateralRaise", reps: 5, fastRep: -1, partialRep: 3 },
  { exercise: "shoulderPress", reps: 5, fastRep: -1, partialRep: -1 },
  { exercise: "armRaise", reps: 5, fastRep: 2, partialRep: -1, restMs: 3000 },
];
