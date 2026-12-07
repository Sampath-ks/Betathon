/**
 * Rep counting from a joint angle, with hysteresis so noise can't count extra reps.
 *
 * For a "down" exercise (squat knee): a rep starts when the angle drops below `enter`, the lowest
 * angle is the depth, and the rep ends when the angle comes back above `finish`. If the user turns
 * back down before reaching `finish` (a half lockout), that rep still ends, flagged, and the next
 * one starts. "up" exercises are the same with the angle negated.
 */
import type { FaultId, RepThresholds } from "./exercises.ts";

export interface RepResult {
  /** 1-based rep number in the session. */
  n: number;
  start: number;
  end: number;
  durationMs: number;
  /** The extreme angle reached (lowest for "down", highest for "up"). */
  extreme: number;
  reachedTarget: boolean;
  /** Came all the way back to the start position. */
  returned: boolean;
  tooFast: boolean;
  faults: FaultId[];
  /** 0–100. */
  score: number;
  /** Full range, controlled, no form faults. */
  good: boolean;
}

/** Turning back by this much (degrees) means the direction changed. */
const TURN = 18;

type State = "idle" | "into" | "outOf";

export class RepCounter {
  private readonly th: RepThresholds;
  private readonly sign: number;
  private state: State = "idle";
  private start = 0;
  private extreme = 0;
  /** While coming back: the furthest back reached so far (in signed units). */
  private back = 0;
  private faults = new Set<FaultId>();
  private n = 0;

  constructor(th: RepThresholds) {
    this.th = th;
    this.sign = th.dir === "down" ? 1 : -1;
  }

  /** In signed units, smaller = deeper into the rep for every exercise. */
  private s(v: number): number {
    return v * this.sign;
  }

  get inRep(): boolean {
    return this.state !== "idle";
  }

  get count(): number {
    return this.n;
  }

  /** Record a form fault seen during the current rep. */
  addFault(id: FaultId): void {
    if (this.state !== "idle") this.faults.add(id);
  }

  /** Feed one smoothed angle; returns a rep on the frame where one completes. */
  push(t: number, angle: number): RepResult | null {
    if (!Number.isFinite(angle)) return null;
    const v = this.s(angle);
    const enter = this.s(this.th.enter);
    const finish = this.s(this.th.finish);

    if (this.state === "idle") {
      if (v < enter) this.begin(t, v);
      return null;
    }
    if (this.state === "into") {
      if (v < this.extreme) this.extreme = v;
      if (v > this.extreme + TURN) {
        this.state = "outOf";
        this.back = v;
      }
      return null;
    }
    // Coming back out of the rep.
    if (v > this.back) this.back = v;
    if (v >= finish) {
      const rep = this.complete(t, true);
      this.state = "idle";
      return rep;
    }
    // Turned back down before the start position: a new rep begins without a full return.
    if (this.back > enter && v < this.back - TURN) {
      const rep = this.complete(t, false);
      this.begin(t, v);
      return rep;
    }
    // Sank again without leaving the rep zone: still the same rep.
    if (v < this.extreme + TURN / 2 && this.back <= enter) {
      this.state = "into";
      if (v < this.extreme) this.extreme = v;
    }
    return null;
  }

  private begin(t: number, v: number): void {
    this.state = "into";
    this.start = t;
    this.extreme = v;
    this.back = v;
    this.faults = new Set();
  }

  private complete(t: number, returned: boolean): RepResult {
    this.n += 1;
    const extreme = this.extreme * this.sign;
    const reachedTarget = this.extreme <= this.s(this.th.target);
    const durationMs = t - this.start;
    const tooFast = durationMs < this.th.minRepMs;
    const faults = [...this.faults];
    const score = repScore(reachedTarget, returned, tooFast, faults.length);
    return {
      n: this.n,
      start: this.start,
      end: t,
      durationMs,
      extreme: Math.round(extreme),
      reachedTarget,
      returned,
      tooFast,
      faults,
      score,
      // A good rep has no problems at all; the score says how close a bad one came.
      good: reachedTarget && returned && !tooFast && faults.length === 0,
    };
  }
}

/** 100 for a clean rep, minus points for each problem. */
export function repScore(reachedTarget: boolean, returned: boolean, tooFast: boolean, faults: number): number {
  let s = 100;
  if (!reachedTarget) s -= 35;
  if (!returned) s -= 15;
  if (tooFast) s -= 15;
  s -= 20 * faults;
  return Math.max(0, Math.min(100, s));
}
