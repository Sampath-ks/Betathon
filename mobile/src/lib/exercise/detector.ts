/**
 * Counts reps from raw phone motion. Pure TypeScript, so the same code runs on the phone,
 * in demo mode and in the unit tests.
 *
 * Pipeline per sample: low-pass → complementary filter (gravity direction) → exercise signal
 * (tilt in degrees, or lift in cm) → rep state machine with hysteresis.
 */
import { CALIBRATION_MS, MIN_GAP_MS, STORE_HZ } from "./config.ts";
import type { ExerciseConfig } from "./config.ts";
import { GravityFilter, LeakyDisplacement, LowPass, LowPass3, angleBetween, dot, norm, normalize, pitchRoll } from "./filters.ts";
import type { Vec3 } from "./filters.ts";
import type { MotionSample, RepEvent, SetRecord } from "./types.ts";

export type DetectorPhase = "calibrating" | "active";
/** rest: below resetAt · moving: left the rest zone · armed: passed countAt, a rep is coming. */
export type RepState = "rest" | "moving" | "armed";

export interface DetectorFrame {
  phase: DetectorPhase;
  /** 0–1 during calibration. */
  calibration: number;
  /** ms since the set started (after calibration); negative while calibrating. */
  t: number;
  /** Filtered exercise signal (° or cm). 0 while calibrating. */
  value: number;
  state: RepState;
  reps: number;
  /** Set on the frame where a rep is counted. */
  rep?: RepEvent;
  /** False if the phone moved a lot during calibration. */
  steady: boolean;
  pitch: number;
  roll: number;
  acc: Vec3;
  gyro: Vec3;
}

export class RepDetector {
  readonly config: ExerciseConfig;
  private readonly gravity = new GravityFilter(0.96);
  private readonly accSmooth = new LowPass3(0.5);
  private readonly signalSmooth: LowPass;
  private readonly displacement = new LeakyDisplacement();

  private firstT: number | null = null;
  private lastT: number | null = null;
  private calibrated = false;
  private calib = { n: 0, sum: [0, 0, 0] as Vec3, mag: 0, magSq: 0 };
  private g0: Vec3 = [0, 0, 1];
  private gMag = 1;
  private steady = true;
  private setStart = 0;

  private state: RepState = "rest";
  private repStart = 0;
  private peak = 0;
  private lastRepEnd = -Infinity;
  private readonly reps: RepEvent[] = [];
  private readonly times: number[] = [];
  private readonly values: number[] = [];

  constructor(config: ExerciseConfig) {
    this.config = config;
    this.signalSmooth = new LowPass(config.signal === "tilt" ? 0.35 : 0.5);
  }

  push(s: MotionSample): DetectorFrame {
    if (this.firstT === null) this.firstT = s.t;
    const dt = this.lastT === null ? 0.02 : Math.min(0.1, Math.max(0.002, (s.t - this.lastT) / 1000));
    this.lastT = s.t;

    const acc = this.accSmooth.push([s.ax, s.ay, s.az]);
    const gyro: Vec3 = [s.gx, s.gy, s.gz];
    const g = this.gravity.push(acc, gyro, dt);
    const { pitch, roll } = pitchRoll(g);
    const base = { pitch, roll, acc, gyro, steady: this.steady, reps: this.reps.length };

    if (!this.calibrated) {
      const elapsed = s.t - this.firstT;
      const m = norm(acc);
      this.calib.n += 1;
      this.calib.sum = [this.calib.sum[0] + acc[0], this.calib.sum[1] + acc[1], this.calib.sum[2] + acc[2]];
      this.calib.mag += m;
      this.calib.magSq += m * m;
      if (elapsed < CALIBRATION_MS) {
        return { ...base, phase: "calibrating", calibration: elapsed / CALIBRATION_MS, t: elapsed - CALIBRATION_MS, value: 0, state: "rest" };
      }
      this.finishCalibration(s.t);
    }

    let raw: number;
    if (this.config.signal === "tilt") {
      raw = angleBetween(g, this.g0);
    } else {
      // Acceleration along gravity, minus gravity itself: positive when the phone speeds up upward.
      const along = dot(acc, g) / this.gMag - 1;
      const rotating = norm(gyro) > 0.6;
      raw = this.displacement.push(along * 9.81, dt, rotating) * this.config.direction;
    }
    const value = this.signalSmooth.push(raw);
    const t = s.t - this.setStart;
    this.times.push(t);
    this.values.push(value);

    const rep = this.step(t, value);
    return {
      ...base, steady: this.steady, reps: this.reps.length,
      phase: "active", calibration: 1, t, value, state: this.state, rep,
    };
  }

  private finishCalibration(t: number): void {
    const { n, sum, mag, magSq } = this.calib;
    this.g0 = normalize(sum);
    this.gMag = mag / n || 1;
    const variance = magSq / n - (mag / n) ** 2;
    this.steady = Math.sqrt(Math.max(0, variance)) < 0.06 * this.gMag;
    this.gravity.reset(this.g0);
    this.displacement.reset();
    this.signalSmooth.reset();
    this.calibrated = true;
    this.setStart = t;
  }

  /**
   * The rep state machine, with hysteresis: a rep is armed once the signal passes countAt and
   * counted when it falls back below resetAt. Returns a rep on the sample where one is counted.
   */
  private step(t: number, value: number): RepEvent | undefined {
    const c = this.config;
    if (this.state === "rest") {
      if (value >= c.resetAt) {
        this.repStart = t;
        this.peak = value;
        this.state = this.peak >= c.countAt ? "armed" : "moving";
      }
      return undefined;
    }
    this.peak = Math.max(this.peak, value);
    if (this.state === "moving" && this.peak >= c.countAt) this.state = "armed";
    if (value >= c.resetAt) return undefined;

    // Back in the rest zone.
    const wasArmed = this.state === "armed";
    this.state = "rest";
    if (!wasArmed || t - this.lastRepEnd < MIN_GAP_MS) return undefined;
    const rep: RepEvent = {
      start: Math.round(this.repStart),
      end: Math.round(t),
      peak: Math.round(this.peak * 10) / 10,
      tooFast: t - this.repStart < c.minRepMs,
      partialRange: this.peak < c.target,
    };
    this.lastRepEnd = t;
    this.reps.push(rep);
    return rep;
  }

  get repCount(): number {
    return this.reps.length;
  }

  get isCalibrated(): boolean {
    return this.calibrated;
  }

  /** The set so far, downsampled for storage and replay. */
  finish(targetReps: number): SetRecord {
    const durationMs = this.times.length ? this.times[this.times.length - 1] : 0;
    return {
      hz: STORE_HZ,
      values: resample(this.times, this.values, STORE_HZ, durationMs),
      reps: [...this.reps],
      targetReps,
      durationMs: Math.round(durationMs),
    };
  }
}

/** Resample an irregular signal to a fixed rate by taking the latest value at each tick. */
export function resample(times: number[], values: number[], hz: number, durationMs: number): number[] {
  const out: number[] = [];
  const step = 1000 / hz;
  let j = 0;
  for (let t = 0; t <= durationMs; t += step) {
    while (j + 1 < times.length && times[j + 1] <= t) j++;
    out.push(values.length ? Math.round(values[j] * 10) / 10 : 0);
  }
  return out;
}
