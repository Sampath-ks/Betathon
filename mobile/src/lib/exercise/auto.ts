/**
 * Automatic exercise tracking: the user just moves, and this works out which exercise each rep
 * belongs to and groups reps into exercise blocks ("bouts").
 *
 * Setup:
 *  1. Hold still, arm down (3 s): the "up" direction in the phone's frame, u0.
 *  2. One straight-forward arm raise: the gyroscope gives the axis it turned about, which is the
 *     body's left-right axis L in the phone's frame, whatever the grip. Forward is F = L × u0.
 *
 * Then for every rep the gyroscope's turning is split along those axes: turning about L is a
 * forward swing (raise or curl), turning about F a sideways swing (lateral raise):
 *    forward = Σ|ω·L|·dt,  sideways = Σ|ω·F|·dt
 * The arm angle itself is the angle between the current up direction and u0. Without a
 * gyroscope, the up direction is split instead (its L and F components).
 * The phone's lift (double integration with zero-velocity updates) catches presses.
 *
 * Arm raise or curl? Both swing forward, about different joints: the shoulder (~0.6 m from the
 * hand) or the elbow (~0.3 m). Swinging about a joint presses the phone toward it with ω²·r, so
 * over each rep the radius is fitted by least squares, r = Σ(a·ω²) / Σ(ω⁴), where a is the
 * acceleration along the arm (gravity removed) and ω the gyroscope rate. Short radius = curl.
 * The angle reached backs this up: a curl folds the forearm well past horizontal.
 *
 * A bout ends after a quiet spell, or when two reps in a row are a different exercise.
 */
import { CALIBRATION_MS, EXERCISES, MIN_GAP_MS, STORE_HZ } from "./config.ts";
import { resample } from "./detector.ts";
import { GravityFilter, LeakyDisplacement, LowPass, LowPass3, angleBetween, cross, dot, norm, normalize } from "./filters.ts";
import type { Vec3 } from "./filters.ts";
import type { ExerciseId, MotionSample, RepEvent, SetRecord } from "./types.ts";

/** A bout ends when no rep has finished for this long. */
export const BOUT_IDLE_MS = 6000;
/** Without a reference raise in this time, fall back to assuming the screen faces the thigh. */
export const REFERENCE_TIMEOUT_MS = 15000;

const TILT = { resetAt: 15, countAt: 32 };
const LIFT = { resetAt: 4, countAt: 10 };
/** A lift "rep" with more tilt than this is really an arm movement. */
const LIFT_MAX_TILT = 25;
/** ...and so is one that starts this soon after the arm was swinging (its leftover motion). */
const LIFT_AFTER_SWING_MS = 700;
/** The reference raise must turn the phone at least this far. */
const REFERENCE_MIN_DEG = 45;
/** Turning radius (m) below which a forward swing is a curl (about the elbow) rather than a raise. */

/** Only samples turning faster than this (rad/s) are used to fit the radius. */
const RADIUS_MIN_RATE = 1.2;
/**
 * Arm raise or curl, by the angle the phone turns from the arm-down start. A straight-arm raise
 * to shoulder height turns it about 90°; a curl folds the forearm up to about 140°.
 * At or past CURL_ANGLE: curl. At or below RAISE_ANGLE: raise. In between, the turning radius
 * (or the current exercise) decides.
 */
const CURL_ANGLE = 115;
const RAISE_ANGLE = 100;
const SPLIT_ANGLE = 108;
/** About 8 s of samples kept for the hand-height fit. */
const HIST_SAMPLES = 400;
/** A small rep starting this soon after a big one is the arm swinging back, not a rep. */
const BACKSWING_MAX = 55;
const BACKSWING_MS = 800;
/** Holding still this long with the arm near the start re-learns the start position. */
const REZERO_MS = 800;
const REZERO_MAX_TILT = 40;
/** A rep that stays still this long without coming back down is dropped, not counted. */
const ABANDON_MS = 2500;

type Family = "front" | "lateral" | "lift";

const FAMILY: Record<ExerciseId, Family> = { armRaise: "front", bicepCurl: "front", lateralRaise: "lateral", shoulderPress: "lift" };

interface Candidate {
  start: number;
  end: number;
  peak: number;
  family: Family;
  /** Peak forward and sideways arm angles during the rep, degrees. */
  forward: number;
  side: number;
  /** Fitted distance to the turning joint, metres; null if the rep was too slow to tell. */
  radius: number | null;
}

interface Bout {
  id: number;
  exercise: ExerciseId;
  reps: Candidate[];
}

export interface CompletedBout {
  id: number;
  exercise: ExerciseId;
  /** ms since tracking started (after setup). */
  startT: number;
  endT: number;
  record: SetRecord;
}

export type AutoEvent =
  | { kind: "rep"; exercise: ExerciseId; boutId: number; boutReps: number; rep: RepEvent; detail: string }
  | { kind: "boutStart"; exercise: ExerciseId; boutId: number; boutReps: number }
  | { kind: "boutEnd"; bout: CompletedBout }
  | { kind: "ready"; learned: boolean }
  /** The user's own curl and raise were just learned (arms tracker). */
  | { kind: "taught"; profile: ArmProfile };

/** Where the phone points (gravity in the phone's frame) at rest and at the top of each move. */
export interface ArmProfile {
  rest: Vec3;
  top: { bicepCurl: Vec3; armRaise: Vec3 };
}

export interface AutoFrame {
  /** calibrating: hold still · reference: do one forward raise · active: tracking. */
  phase: "calibrating" | "reference" | "teach" | "active";
  /** While teaching: which move to do, and how many done so far. */
  teach?: { exercise: ExerciseId; reps: number; of: number; ready: boolean; set?: number };
  /** 0–1 during calibration; during the reference raise, how far the arm is up (0–1). */
  calibration: number;
  /** ms since tracking started; negative during setup. */
  t: number;
  tilt: number;
  /** Arm angles, degrees: forward (raise, curl) and sideways (lateral raise). */
  forward: number;
  side: number;
  lift: number;
  steady: boolean;
  /** What the figure should show right now, and how far through the movement (0 = rest, 1 = target). */
  shown: ExerciseId | null;
  progress: number;
  /** True while a rep is under way but not yet recognised. */
  moving: boolean;
  bout: { id: number; exercise: ExerciseId; reps: number } | null;
  events: AutoEvent[];
}

type MachineState = "rest" | "moving" | "armed";

class Machine {
  state: MachineState = "rest";
  start = 0;
  peak = 0;
  lastEnd = -Infinity;
  private readonly resetAt: number;
  private readonly countAt: number;

  constructor(th: { resetAt: number; countAt: number }) {
    this.resetAt = th.resetAt;
    this.countAt = th.countAt;
  }

  /** Returns the finished rep on the sample where the signal falls back into the rest zone. */
  step(t: number, v: number): { start: number; end: number; peak: number } | null {
    if (this.state === "rest") {
      if (v >= this.resetAt) {
        this.start = t;
        this.peak = v;
        this.state = v >= this.countAt ? "armed" : "moving";
      }
      return null;
    }
    this.peak = Math.max(this.peak, v);
    if (this.state === "moving" && this.peak >= this.countAt) this.state = "armed";
    if (v >= this.resetAt) return null;
    const armed = this.state === "armed";
    this.state = "rest";
    if (!armed || t - this.lastEnd < MIN_GAP_MS) return null;
    this.lastEnd = t;
    return { start: this.start, end: t, peak: this.peak };
  }
}

/**
 * Rep finder for the arm angle that doesn't need the arm to come all the way down: a rep is a rise
 * of at least `rise`° from the lowest point before it, followed by a drop of at least `drop`° (or
 * `dropShare` of the rise). People often don't lower the arm fully between reps.
 */
class SwingMachine {
  state: MachineState = "rest";
  start = 0;
  peak = 0;
  lastEnd = -Infinity;
  private valley = Infinity;
  private valleyT = 0;

  private readonly rise: number;
  private readonly drop: number;
  private readonly dropShare: number;

  constructor(rise: number, drop: number, dropShare: number) {
    this.rise = rise;
    this.drop = drop;
    this.dropShare = dropShare;
  }

  step(t: number, v: number): { start: number; end: number; peak: number } | null {
    if (this.state === "rest") {
      if (v < this.valley) {
        this.valley = v;
        this.valleyT = t;
      }
      if (v - this.valley >= 10) {
        this.state = "moving";
        this.start = this.valleyT;
        this.peak = v;
      }
      return null;
    }
    if (v > this.peak) this.peak = v;
    const amp = this.peak - this.valley;
    if (this.state === "moving") {
      if (amp >= this.rise) this.state = "armed";
      else if (v - this.valley < 5) {
        // Fizzled out: back to waiting, from here.
        this.state = "rest";
        this.valley = v;
        this.valleyT = t;
        return null;
      }
    }
    if (this.state !== "armed") return null;
    if (this.peak - v < Math.max(this.drop, this.dropShare * amp)) return null;
    this.state = "rest";
    this.valley = v;
    this.valleyT = t;
    if (t - this.lastEnd < MIN_GAP_MS) return null;
    this.lastEnd = t;
    return { start: this.start, end: t, peak: this.peak };
  }
}

export class AutoTracker {
  private readonly gravity = new GravityFilter(0.96);
  /** Gyroscope-led up direction, barely pulled by the accelerometer, so the swing shows against it. */
  private readonly gyroUp = new GravityFilter(0.995);
  private readonly accSmooth = new LowPass3(0.5);
  private readonly tiltSmooth = new LowPass(0.35);
  private readonly fwdSmooth = new LowPass(0.35);
  private readonly sideSmooth = new LowPass(0.35);
  private readonly liftSmooth = new LowPass(0.5);
  private readonly displacement = new LeakyDisplacement();
  private readonly tiltM = new SwingMachine(28, 18, 0.45);
  private readonly liftM = new Machine(LIFT);
  private readonly needReference: boolean;

  private firstT: number | null = null;
  private lastT: number | null = null;
  private phase: AutoFrame["phase"] = "calibrating";
  private calib = { n: 0, sum: [0, 0, 0] as Vec3, mag: 0, magSq: 0 };
  /** Up direction with the arm down, phone frame. */
  private u0: Vec3 = [0, 1, 0];
  /** Body left-right axis and forward axis, phone frame, both at right angles to u0. */
  private L: Vec3 = [0, 0, 1];
  private F: Vec3 = [1, 0, 0];
  private gMag = 1;
  private steady = true;
  private startT = 0;
  private refStart = 0;
  private refSpin: Vec3 = [0, 0, 0];
  private refPeak = 0;
  private refPrevTilt = 0;
  /** After the reference raise: waiting for the arm to settle before tracking starts. */
  private settleSince: number | null = null;
  private pendingSkip = false;
  private refStillMs = 0;

  private stillMs = 0;
  private fwdPeak = 0;
  private sidePeak = 0;
  /** Turning about the left-right axis (forward swing) and the forward axis (sideways swing), radians. */
  private fwdSpin = 0;
  private sideSpin = 0;
  /** Signed gyroscope sum while the arm rises this rep: its direction is the axis the arm turned about. */
  private repAxis: Vec3 = [0, 0, 0];
  private prevTilt = 0;
  private rNum = 0;
  private rDen = 0;
  private tiltDuringLift = 0;
  /** Hand height this rep from vertical acceleration integrated twice (m), and at the rep's peak angle. */
  /** Recent samples [t, vertical acceleration m/s², arm angle °, dt s], for the hand-height fit. */
  private readonly hist: [number, number, number, number][] = [];
  /** Last time the arm was swinging (tilt rep under way), ms since tracking started. */
  private lastSwingT = -Infinity;
  /** lastSwingT as it was when the current lift rep began. */
  private swingBeforeLift = -Infinity;

  private nextId = 1;
  private bout: Bout | null = null;
  private pending: Candidate[] = [];
  private lastRepEnd = -Infinity;
  /** What the last finished rep looked like on its own: the figure follows this, not just the bout. */
  private lastRepExercise: ExerciseId | null = null;
  /** Consecutive forward reps past CURL_ANGLE: one high rep in a raise set is an overhead raise. */
  private highStreak = 0;
  /** End and peak of the last tilt rep, to drop the arm's backswing after it. */
  private lastTiltEnd = -Infinity;
  private lastTiltPeak = 0;
  private readonly completed: CompletedBout[] = [];

  private readonly times: number[] = [];
  private readonly tilts: number[] = [];
  private readonly lifts: number[] = [];

  /** Arms only: every swing is an arm raise or a bicep curl (no lateral raises, no presses). */
  private readonly armsOnly: boolean;

  /** needReference: false skips the forward raise and assumes the screen faces the thigh. */
  constructor(opts: { needReference?: boolean; armsOnly?: boolean } = {}) {
    this.needReference = opts.needReference ?? true;
    this.armsOnly = opts.armsOnly ?? false;
  }

  get isCalibrated(): boolean {
    return this.phase === "active";
  }

  get bouts(): CompletedBout[] {
    return this.completed;
  }

  /** Body axes in the phone's frame (for the debug readout and tests). */
  get axes(): { up: Vec3; left: Vec3; forward: Vec3 } {
    return { up: this.u0, left: this.L, forward: this.F };
  }

  /** Skips the forward raise: assumes the screen faces the thigh. */
  skipReference(): void {
    if (this.phase === "reference") this.pendingSkip = true;
  }

  push(s: MotionSample): AutoFrame {
    if (this.firstT === null) this.firstT = s.t;
    const dt = this.lastT === null ? 0.02 : Math.min(0.1, Math.max(0.002, (s.t - this.lastT) / 1000));
    this.lastT = s.t;
    const acc = this.accSmooth.push([s.ax, s.ay, s.az]);
    const gyro: Vec3 = [s.gx, s.gy, s.gz];
    const g = this.gravity.push(acc, gyro, dt);
    const gu = this.gyroUp.push(acc, gyro, dt);
    const events: AutoEvent[] = [];
    const idle = (phase: AutoFrame["phase"], calibration: number, t: number, tilt = 0): AutoFrame => ({
      phase, calibration, t, tilt, forward: tilt, side: 0, lift: 0, steady: this.steady,
      shown: phase === "reference" ? "armRaise" : null, progress: phase === "reference" ? tilt / 90 : 0,
      moving: false, bout: null, events,
    });

    if (this.phase === "calibrating") {
      const elapsed = s.t - this.firstT;
      const m = norm(acc);
      this.calib.n += 1;
      this.calib.sum = [this.calib.sum[0] + acc[0], this.calib.sum[1] + acc[1], this.calib.sum[2] + acc[2]];
      this.calib.mag += m;
      this.calib.magSq += m * m;
      if (elapsed < CALIBRATION_MS) return idle("calibrating", elapsed / CALIBRATION_MS, elapsed - CALIBRATION_MS);
      this.finishCalibration(s.t);
      if (!this.needReference) this.activate(s.t, false, events);
      else return idle("reference", 0, -1);
    }

    if (this.phase === "reference") {
      const tilt = this.tiltSmooth.push(angleBetween(gu, this.u0));
      // Sum the gyroscope while the arm goes up: its direction is the axis the arm turned about.
      if (tilt > this.refPrevTilt && tilt > 5) {
        this.refSpin = [this.refSpin[0] + gyro[0] * dt, this.refSpin[1] + gyro[1] * dt, this.refSpin[2] + gyro[2] * dt];
      }
      this.refPrevTilt = tilt;
      // Resting far past where any raise goes: the phone was moving while the start was
      // learned. Learn it again from here.
      const resting = norm(gyro) < 0.3 && Math.abs(norm(acc) - this.gMag) < 0.05;
      this.refStillMs = resting && tilt > 130 ? this.refStillMs + dt * 1000 : 0;
      if (this.refStillMs > 1500) {
        this.setUp(normalize(acc));
        this.gravity.reset(this.u0);
        this.gyroUp.reset(this.u0);
        this.tiltSmooth.reset();
        this.refSpin = [0, 0, 0];
        this.refPeak = 0;
        this.refStillMs = 0;
        return idle("reference", 0, -1);
      }
      this.refPeak = Math.max(this.refPeak, tilt);
      const back = tilt < TILT.resetAt;
      const done = this.refPeak >= REFERENCE_MIN_DEG;
      if (back && (done || this.pendingSkip || s.t - this.refStart > REFERENCE_TIMEOUT_MS)) {
        // Start tracking once the arm has settled, so the end of this raise isn't taken for a rep.
        const settled = norm(gyro) < 0.3 && Math.abs(norm(acc) - this.gMag) < 0.05;
        if (this.settleSince === null) this.settleSince = s.t;
        if (!((settled && s.t - this.settleSince > 400) || s.t - this.settleSince > 2500)) {
          return idle("reference", Math.min(1, tilt / 80), -1, tilt);
        }
        if (done) this.learnAxes(this.refSpin, this.refPeak);
        this.activate(s.t, done, events);
      } else {
        this.settleSince = null;
        return idle("reference", Math.min(1, tilt / 80), -1, tilt);
      }
    }

    const t = s.t - this.startT;
    // Angles come from the gyroscope-led up direction: the swing's own pull (ω²·r toward the
    // joint) would otherwise drag the estimate back toward the start and under-read the angle.
    const rawTilt = angleBetween(gu, this.u0);

    // Re-learn the start position whenever the phone rests near it: a grip that settles a little
    // differently after setup would otherwise keep the tilt above the rest zone for good.
    const still = norm(gyro) < 0.3 && Math.abs(norm(acc) - this.gMag) < 0.05;
    this.stillMs = still ? this.stillMs + dt * 1000 : 0;
    if (this.stillMs > REZERO_MS && rawTilt < REZERO_MAX_TILT) {
      this.setUp(normalize([this.u0[0] * 0.9 + g[0] * 0.1, this.u0[1] * 0.9 + g[1] * 0.1, this.u0[2] * 0.9 + g[2] * 0.1]));
      // At rest the accelerometer is trustworthy: pull the gyroscope-led estimate onto it.
      this.gyroUp.reset(g);
    }
    if (this.stillMs > ABANDON_MS) {
      this.tiltM.state = "rest";
      this.liftM.state = "rest";
    }

    // The arm angle, and (for the live figure) how much of it is forward vs sideways.
    const tilt = this.tiltSmooth.push(rawTilt);
    const l = Math.abs(dot(gu, this.L));
    const sideShare = Math.min(1, l / Math.max(1e-3, Math.hypot(l, dot(gu, this.F))));
    const forward = this.fwdSmooth.push(tilt * (1 - sideShare));
    const side = this.sideSmooth.push(tilt * sideShare);
    const lin = dot(acc, g) / this.gMag - 1;
    const lift = this.liftSmooth.push(this.displacement.push(lin * 9.81, dt, norm(gyro) > 0.6));
    this.times.push(t);
    this.tilts.push(tilt);
    this.lifts.push(lift);

    // Per-rep measurements: deepest angles, how the phone turned, and the turning radius fit.
    // Vertical acceleration (gravity removed) along the gyroscope-led up direction: tilt errors in that
    // direction only change it to second order, so it's sound even while the phone twists in the hand.
    const vert = (dot(acc, gu) / this.gMag - 1) * 9.81;
    this.hist.push([t, vert, tilt, dt]);
    if (this.hist.length > HIST_SAMPLES) this.hist.shift();
    if (this.tiltM.state === "rest") {
      this.fwdPeak = 0;
      this.sidePeak = 0;
      this.fwdSpin = 0;
      this.sideSpin = 0;
      this.repAxis = [0, 0, 0];
      this.rNum = 0;
      this.rDen = 0;
    }
    this.fwdPeak = Math.max(this.fwdPeak, forward);
    this.sidePeak = Math.max(this.sidePeak, side);
    this.fwdSpin += Math.abs(dot(gyro, this.L)) * dt;
    this.sideSpin += Math.abs(dot(gyro, this.F)) * dt;
    if (tilt > this.prevTilt) this.repAxis = [this.repAxis[0] + gyro[0] * dt, this.repAxis[1] + gyro[1] * dt, this.repAxis[2] + gyro[2] * dt];
    this.prevTilt = tilt;
    const w = norm(gyro);
    if (w > RADIUS_MIN_RATE) {
      // Acceleration toward the joint: the reading minus gravity, along the arm (u0 in the phone's frame).
      const toward = (dot(acc, this.u0) - this.gMag * dot(gu, this.u0)) * 9.81;
      this.rNum += toward * w * w;
      this.rDen += w ** 4;
    }
    if (this.liftM.state === "rest") {
      this.tiltDuringLift = 0;
      this.swingBeforeLift = this.lastSwingT;
    }
    this.tiltDuringLift = Math.max(this.tiltDuringLift, tilt);

    if (this.tiltM.state !== "rest" || tilt > TILT.resetAt) this.lastSwingT = t;
    const tiltRep = this.tiltM.step(t, tilt);
    // After a big rep the arm swings back past the body a little: that rebound isn't a rep.
    const rebound = tiltRep !== null && tiltRep.peak < BACKSWING_MAX && this.lastTiltPeak > 75 && tiltRep.start - this.lastTiltEnd < BACKSWING_MS;
    if (tiltRep) {
      this.lastTiltEnd = tiltRep.end;
      if (!rebound) this.lastTiltPeak = tiltRep.peak;
    }
    if (tiltRep && !rebound) {
      // The size of the circle the hand moved on: rise = r·(1 − cos angle). ~0.3 m for a curl
      // (about the elbow), ~0.6 m for a straight-arm raise (about the shoulder).
      const radius = this.swingRadius(tiltRep.start, tiltRep.end);
      // Only a curl folds this far (raises stop near 90°), whatever the grip. A curl turns about the
      // body's left-right axis, so it also re-teaches the axes in case the setup raise was missed.
      const curl = tiltRep.peak >= CURL_ANGLE;
      if (curl && norm(this.repAxis) > 0.8) this.setUp(this.u0, normalize(this.repAxis));
      const family = curl || this.armsOnly ? "front" : this.repFamily();
      // The tilt peak is the arm angle; it all counts as forward or sideways by the family.
      const forwardPeak = family === "front" ? tiltRep.peak : 0;
      const sidePeak = family === "lateral" ? tiltRep.peak : 0;
      this.addRep({ ...tiltRep, family, forward: forwardPeak, side: sidePeak, radius }, events);
    }
    const tiltAtLiftEnd = this.tiltDuringLift;
    const liftRep = this.liftM.step(t, lift);
    if (liftRep && !this.armsOnly && tiltAtLiftEnd < LIFT_MAX_TILT && liftRep.start - this.swingBeforeLift > LIFT_AFTER_SWING_MS) {
      this.addRep({ ...liftRep, family: "lift", forward: 0, side: 0, radius: null }, events);
    }

    const busy = this.tiltM.state !== "rest" || this.liftM.state !== "rest";
    if (this.bout && !busy && t - this.lastRepEnd > BOUT_IDLE_MS) this.closeBout(events);

    const live = this.live(t, tilt, lift);
    return {
      phase: "active", calibration: 1, t, tilt, forward, side, lift, steady: this.steady, ...live,
      bout: this.bout ? { id: this.bout.id, exercise: this.bout.exercise, reps: this.bout.reps.length } : null,
      events,
    };
  }

  /** Ends tracking: closes the open bout and returns every bout. */
  finish(): CompletedBout[] {
    if (this.bout) this.closeBout([]);
    return this.completed;
  }

  private finishCalibration(t: number): void {
    const { n, sum, mag, magSq } = this.calib;
    this.gMag = mag / n || 1;
    const variance = magSq / n - (mag / n) ** 2;
    this.steady = Math.sqrt(Math.max(0, variance)) < 0.06 * this.gMag;
    // Until the reference raise says otherwise: screen facing the thigh, so z points sideways.
    this.setUp(normalize(sum), [0, 0, 1]);
    this.gravity.reset(this.u0);
    this.gyroUp.reset(this.u0);
    this.tiltSmooth.reset();
    this.phase = "reference";
    this.refStart = t;
  }

  /** Sets the up direction and re-squares the body axes to it. */
  private setUp(u: Vec3, left: Vec3 = this.L): void {
    this.u0 = u;
    let k = dot(left, u);
    let l: Vec3 = [left[0] - k * u[0], left[1] - k * u[1], left[2] - k * u[2]];
    if (norm(l) < 0.3) {
      // The guess lies along the arm (e.g. phone held flat): use the phone's x axis instead,
      // until a curl teaches the real one.
      const x: Vec3 = Math.abs(u[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
      k = dot(x, u);
      l = [x[0] - k * u[0], x[1] - k * u[1], x[2] - k * u[2]];
    }
    if (norm(l) < 1e-3) return;
    this.L = normalize(l);
    this.F = normalize(cross(this.L, this.u0));
  }

  /** The reference raise turned the phone about the body's left-right axis. */
  private learnAxes(spin: Vec3, peak: number): void {
    if (norm(spin) > 0.3) {
      this.setUp(this.u0, normalize(spin));
    } else {
      // No gyroscope: the axis is at right angles to the start and top-of-raise up directions.
      const top = this.gravity.value;
      if (top && peak > 0) this.setUp(this.u0, normalize(cross(this.u0, top)));
    }
  }

  private activate(t: number, learned: boolean, events: AutoEvent[]): void {
    this.phase = "active";
    this.startT = t;
    this.displacement.reset();
    this.tiltSmooth.reset();
    this.fwdSmooth.reset();
    this.sideSmooth.reset();
    this.liftSmooth.reset();
    events.push({ kind: "ready", learned });
  }

  /**
   * The size of the circle the hand moved on during a rep: rise = r·(1 − cos angle), so ~0.3 m for a
   * curl (about the elbow) and ~0.6 m for a straight-arm raise (about the shoulder).
   *
   * The rise comes from integrating vertical acceleration twice, from the lowest arm angle just before
   * the rep to its end. The hand is still at both ends, so whatever speed is left at the end is sensor
   * drift: it is taken out as a straight-line ramp before the second integration.
   */
  private swingRadius(start: number, end: number): number | null {
    const h = this.hist;
    let i1 = h.length - 1;
    while (i1 > 0 && h[i1][0] > end) i1--;
    let i0 = i1;
    while (i0 > 0 && h[i0][0] > start) i0--;
    // Back up to where the arm was lowest in the second before the rep started.
    let lo = i0;
    for (let i = i0; i > 0 && h[i][0] > start - 1000; i--) if (h[i][2] < h[lo][2]) lo = i;
    i0 = lo;
    if (i1 - i0 < 10) return null;
    const v: number[] = [0];
    for (let i = i0 + 1; i <= i1; i++) v.push(v[v.length - 1] + h[i][1] * h[i][3]);
    const T = h[i1][0] - h[i0][0];
    const drift = v[v.length - 1];
    let y = 0;
    let best = -Infinity;
    let peakAngle = 0;
    let atPeak = 0;
    for (let i = i0 + 1; i <= i1; i++) {
      const k = i - i0;
      y += (v[k] - (drift * (h[i][0] - h[i0][0])) / T) * h[i][3];
      if (h[i][2] > best) {
        best = h[i][2];
        peakAngle = h[i][2];
        atPeak = y;
      }
    }
    const swing = 1 - Math.cos((peakAngle * Math.PI) / 180);
    if (peakAngle < 45 || swing < 0.2) return null;
    return atPeak / swing;
  }

  /** Forward swing or sideways swing, from how the phone turned during the rep. */
  private repFamily(): "front" | "lateral" {
    if (this.fwdSpin + this.sideSpin > 0.3) return this.sideSpin > this.fwdSpin ? "lateral" : "front";
    // No gyroscope: compare the forward and sideways shares of the deepest point.
    return this.sidePeak > this.fwdPeak ? "lateral" : "front";
  }

  /** Which exercise a finished rep is, given what the current bout is. */
  private classify(c: Candidate, context: ExerciseId | null): ExerciseId {
    if (c.family === "lift") return "shoulderPress";
    if (c.family === "lateral") return "lateralRaise";
    // Past CURL_ANGLE is a curl, except one high rep in a raise set: that's an overhead raise.
    if (c.forward >= CURL_ANGLE) return context === "armRaise" && this.highStreak < 2 ? "armRaise" : "bicepCurl";
    if (c.forward <= RAISE_ANGLE) return "armRaise";
    if (context === "armRaise" || context === "bicepCurl") return context;
    return c.forward >= SPLIT_ANGLE ? "bicepCurl" : "armRaise";
  }

  private addRep(c: Candidate, events: AutoEvent[]): void {
    this.lastRepEnd = c.end;
    if (c.family === "front") this.highStreak = c.forward >= CURL_ANGLE ? this.highStreak + 1 : 0;
    const exercise = this.classify(c, this.bout?.exercise ?? null);
    this.lastRepExercise = exercise;
    if (!this.bout) {
      this.startBout(exercise, [c], events);
      return;
    }
    if (exercise === this.bout.exercise) {
      // A single odd rep in the middle of a bout was a wobble: keep it in the bout.
      for (const p of this.pending) this.pushRep(p, events);
      this.pending = [];
      this.pushRep(c, events);
      return;
    }
    if (this.pending.length && this.classify(this.pending[0], null) !== exercise) {
      for (const p of this.pending) this.pushRep(p, events);
      this.pending = [];
    }
    this.pending.push(c);
    if (this.pending.length >= 2) {
      const next = this.pending;
      this.pending = [];
      this.closeBout(events);
      this.startBout(exercise, next, events);
    }
  }

  private startBout(exercise: ExerciseId, reps: Candidate[], events: AutoEvent[]): void {
    this.bout = { id: this.nextId++, exercise, reps: [] };
    events.push({ kind: "boutStart", exercise, boutId: this.bout.id, boutReps: 0 });
    for (const r of reps) this.pushRep(r, events);
  }

  private pushRep(c: Candidate, events: AutoEvent[]): void {
    const b = this.bout;
    if (!b) return;
    b.reps.push(c);
    const detail = `${c.family} fwd ${Math.round(c.forward)}° side ${Math.round(c.side)}° lift ${Math.round(c.family === "lift" ? c.peak : 0)}cm r ${c.radius === null ? "-" : c.radius.toFixed(2)}m`;
    events.push({ kind: "rep", exercise: b.exercise, boutId: b.id, boutReps: b.reps.length, rep: this.toRep(c, b.exercise, 0), detail });
  }

  private toRep(c: Candidate, exercise: ExerciseId, offset: number): RepEvent {
    const cfg = EXERCISES[exercise];
    const reached = cfg.signal === "lift" ? c.peak : exercise === "lateralRaise" ? c.side : c.forward;
    return {
      start: Math.round(c.start - offset),
      end: Math.round(c.end - offset),
      peak: Math.round(reached * 10) / 10,
      tooFast: c.end - c.start < cfg.minRepMs,
      partialRange: reached < cfg.target,
    };
  }

  private closeBout(events: AutoEvent[]): void {
    const b = this.bout;
    this.bout = null;
    if (!b) return;
    // A lone different rep at the end belongs to this bout too.
    b.reps.push(...this.pending);
    this.pending = [];
    if (!b.reps.length) return;
    // Forward-swing bouts: decide raise vs curl from the whole bout (median radius, else angle).
    if (FAMILY[b.exercise] === "front") {
      const median = (xs: number[]) => xs.sort((x, y) => x - y)[Math.floor(xs.length / 2)];
      const angle = median(b.reps.map((r) => r.forward));
      if (angle >= CURL_ANGLE) b.exercise = "bicepCurl";
      else if (angle <= RAISE_ANGLE) b.exercise = "armRaise";
      else b.exercise = angle >= SPLIT_ANGLE ? "bicepCurl" : "armRaise";
    }
    const from = Math.max(0, b.reps[0].start - 800);
    const to = Math.min(this.times[this.times.length - 1] ?? 0, b.reps[b.reps.length - 1].end + 800);
    const signal = EXERCISES[b.exercise].signal === "lift" ? this.lifts : this.tilts;
    let i0 = 0;
    while (i0 < this.times.length && this.times[i0] < from) i0++;
    let i1 = i0;
    while (i1 < this.times.length && this.times[i1] <= to) i1++;
    const times = this.times.slice(i0, i1).map((x) => x - from);
    const durationMs = Math.round(to - from);
    const reps = b.reps.map((r) => this.toRep(r, b.exercise, from));
    const done: CompletedBout = {
      id: b.id,
      exercise: b.exercise,
      startT: from,
      endT: to,
      record: {
        hz: STORE_HZ,
        values: resample(times, signal.slice(i0, i1), STORE_HZ, durationMs),
        reps,
        targetReps: reps.length,
        durationMs,
      },
    };
    this.completed.push(done);
    events.push({ kind: "boutEnd", bout: done });
  }

  /**
   * What to draw. While a rep is under way: a curl once the arm folds past CURL_ANGLE, a lateral
   * raise if it is going sideways, otherwise the forward move the last rep was. At rest: the last
   * rep's exercise, so the figure changes on the first rep of a new exercise.
   */
  private live(t: number, tilt: number, lift: number): { shown: ExerciseId | null; progress: number; moving: boolean } {
    const tiltMoving = this.tiltM.state !== "rest" && tilt > 25;
    // A lift right after a swing is the swing's leftover motion, not a press.
    const liftMoving = this.liftM.state !== "rest" && this.tiltDuringLift < LIFT_MAX_TILT && t - this.lastSwingT > LIFT_AFTER_SWING_MS;
    const last = this.lastRepExercise ?? this.bout?.exercise ?? null;
    let shown: ExerciseId | null = last;
    if (tiltMoving) {
      const raiseSet = this.bout?.exercise === "armRaise" && this.highStreak < 1;
      if (this.tiltM.peak >= CURL_ANGLE && !raiseSet) shown = "bicepCurl";
      else if (this.tiltM.peak >= CURL_ANGLE) shown = "armRaise";
      else if (!this.armsOnly && this.repFamily() === "lateral") shown = "lateralRaise";
      else shown = last === "bicepCurl" ? "bicepCurl" : "armRaise";
    } else if (liftMoving && !this.armsOnly) {
      shown = "shoulderPress";
    }
    if (!shown) return { shown: null, progress: 0, moving: false };
    const cfg = EXERCISES[shown];
    const value = cfg.signal === "lift" ? lift : tilt;
    return { shown, progress: Math.max(0, value / cfg.target), moving: tiltMoving || liftMoving };
  }
}
