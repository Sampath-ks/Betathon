/**
 * Recognises which exercise the user is doing from the last couple of seconds of body movement:
 *
 * - lying down (trunk near horizontal): elbows bending → push-up, holding still → plank;
 * - upright, knees bending: feet split front-to-back → lunge, else squat;
 * - upright, elbows bending: hands going above the shoulders → shoulder press, else bicep curl.
 *
 * A new answer must hold for a moment before it replaces the old one, so one odd frame can't
 * switch the exercise.
 */
import { J, seen } from "../pose/landmarks.ts";
import type { Pose } from "../pose/landmarks.ts";
import { angleAt, leanFromVertical, midpoint } from "./angles.ts";
import type { FormExerciseId } from "./exercises.ts";

interface Features {
  t: number;
  lying: boolean;
  /** Smallest knee angle seen this frame (either leg), NaN if no knee is seen. */
  knee: number;
  /** Average elbow angle, NaN if no arm is seen. */
  elbow: number;
  /** A wrist is above its shoulder. */
  handsUp: boolean;
  /** Front-to-back distance between the feet, relative to leg length. */
  split: number;
}

const WINDOW_MS = 2200;
const STABLE_MS = 350;

function ang(p: Pose, a: number, b: number, c: number, aspect: number, min = 0.4): number {
  return seen(p, a, min) && seen(p, b, min) && seen(p, c, min) ? angleAt(p[a], p[b], p[c], aspect) : NaN;
}

export function features(t: number, p: Pose, aspect: number): Features {
  const sh = [J.lShoulder, J.rShoulder].filter((i) => seen(p, i, 0.4));
  const hp = [J.lHip, J.rHip].filter((i) => seen(p, i, 0.4));
  let lying = false;
  if (sh.length && hp.length) {
    const top = sh.length === 2 ? midpoint(p[sh[0]], p[sh[1]]) : p[sh[0]];
    const bottom = hp.length === 2 ? midpoint(p[hp[0]], p[hp[1]]) : p[hp[0]];
    lying = leanFromVertical(top, bottom, aspect) > 55;
  }
  const knees = [ang(p, J.lHip, J.lKnee, J.lAnkle, aspect), ang(p, J.rHip, J.rKnee, J.rAnkle, aspect)].filter(Number.isFinite);
  const elbows = [ang(p, J.lShoulder, J.lElbow, J.lWrist, aspect), ang(p, J.rShoulder, J.rElbow, J.rWrist, aspect)].filter(Number.isFinite);
  const handsUp =
    (seen(p, J.lWrist, 0.4) && seen(p, J.lShoulder, 0.4) && p[J.lWrist].y < p[J.lShoulder].y) ||
    (seen(p, J.rWrist, 0.4) && seen(p, J.rShoulder, 0.4) && p[J.rWrist].y < p[J.rShoulder].y);
  let split = 0;
  if (seen(p, J.lAnkle, 0.4) && seen(p, J.rAnkle, 0.4) && hp.length) {
    const hip = p[hp[0]];
    const leg = Math.hypot((p[J.lAnkle].x - hip.x) * aspect, p[J.lAnkle].y - hip.y);
    if (leg > 1e-3) split = (Math.abs(p[J.lAnkle].x - p[J.rAnkle].x) * aspect) / leg;
  }
  return {
    t,
    lying,
    knee: knees.length ? Math.min(...knees) : NaN,
    elbow: elbows.length ? elbows.reduce((a, b) => a + b, 0) / elbows.length : NaN,
    handsUp,
    split,
  };
}

function range(v: number[]): { min: number; max: number } {
  const f = v.filter(Number.isFinite);
  return f.length ? { min: Math.min(...f), max: Math.max(...f) } : { min: NaN, max: NaN };
}

/** What the last couple of seconds look like, or null if nothing clear is happening. */
export function classify(win: Features[]): FormExerciseId | null {
  if (win.length < 5) return null;
  const span = win[win.length - 1].t - win[0].t;
  const lyingShare = win.filter((f) => f.lying).length / win.length;
  const elbow = range(win.map((f) => f.elbow));
  const knee = range(win.map((f) => f.knee));
  const elbowMoves = elbow.max - elbow.min > 30;

  if (lyingShare > 0.6) {
    if (elbow.max - elbow.min > 25) return "pushup";
    return span >= 1500 ? "plank" : null;
  }
  if (lyingShare > 0.2) return null;
  if (knee.max - knee.min > 25 && knee.min < 145) {
    const split = Math.max(...win.map((f) => f.split));
    return split > 0.55 ? "lunge" : "squat";
  }
  if (elbowMoves) {
    const upShare = win.filter((f) => f.handsUp).length / win.length;
    return upShare > 0.25 ? "press" : "curl";
  }
  return null;
}

export class ExerciseDetector {
  private readonly win: Features[] = [];
  private current: FormExerciseId | null = null;
  private candidate: FormExerciseId | null = null;
  private candidateSince = 0;

  /** Feed a frame; returns the exercise being done (the last clear answer). */
  push(t: number, pose: Pose, aspect: number): FormExerciseId | null {
    this.win.push(features(t, pose, aspect));
    while (this.win.length && t - this.win[0].t > WINDOW_MS) this.win.shift();
    const c = classify(this.win);
    if (c === null || c === this.current) {
      this.candidate = null;
      return this.current;
    }
    if (c !== this.candidate) {
      this.candidate = c;
      this.candidateSince = t;
    }
    if (t - this.candidateSince >= STABLE_MS || this.current === null) {
      this.current = c;
      this.candidate = null;
    }
    return this.current;
  }

  get exercise(): FormExerciseId | null {
    return this.current;
  }
}
