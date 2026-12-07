/**
 * Arms tracker: bicep curls and straight-arm raises, learned from the user's own movement.
 *
 * Everyone holds the phone differently and moves differently, so fixed angles can't tell a curl
 * from a raise. Instead the user teaches it once:
 *  1. Arm hanging down, hold still: the rest pose (gravity in the phone's frame).
 *  2. Three bicep curls: where the phone points at the top of each, averaged: the curl's top pose.
 *  3. Three straight-arm raises: the raise's top pose.
 * Then every rep is a swing away from rest and back, and it is whichever move's top pose its own
 * top is closest to. The teaching reps count as the first two sets.
 *
 * The arm angle is the angle between the current gravity direction and the rest pose, from an
 * accelerometer-led filter (gyro-aided), so fast wrist flicks don't leave it drifting.
 */
import { CALIBRATION_MS, EXERCISES, MIN_GAP_MS, STORE_HZ } from "./config.ts";
import { resample } from "./detector.ts";
import { GravityFilter, LowPass, LowPass3, angleBetween, norm, normalize } from "./filters.ts";
import type { Vec3 } from "./filters.ts";
import type { ArmProfile, AutoEvent, AutoFrame, CompletedBout } from "./auto.ts";
import type { ExerciseId, MotionSample, RepEvent } from "./types.ts";

export const TEACH_REPS = 3;
const TEACH_ORDER: ArmExercise[] = ["bicepCurl", "armRaise"];
/** A bout ends when no rep has finished for this long. */
const BOUT_IDLE_MS = 6000;
/** While teaching, a rep is a swing of at least this many degrees from rest. */
const TEACH_RISE = 40;
/** A rep has to get at least this share of the way to a learned top pose. */
const RISE_SHARE = 0.5;
/** ...and the arm has to come back within this share of the way (or this many degrees) to end it. */
const BACK_SHARE = 0.35;
const BACK_MIN = 18;
/** Below this the figure stays at rest. */
const MOVING_DEG = 20;
/** Holding still this long near rest re-learns the rest pose (grip settles). */
const REZERO_MS = 800;
const REZERO_MAX = 30;
/** Paused poses within this many degrees count as the same place. */
const DWELL_RADIUS = 25;
/** A pose needs this much paused time in total before it can become the rest. */
const DWELL_MIN_MS = 900;

interface Dwell {
  pose: Vec3;
  ms: number;
}
/** A rep that stays still this long without coming back is dropped. */
const ABANDON_MS = 2500;

type ArmExercise = "bicepCurl" | "armRaise";

interface Rep {
  start: number;
  end: number;
  /** Deepest angle from rest, degrees. */
  peak: number;
  /** Gravity in the phone's frame at the deepest point. */
  top: Vec3;
}

export class ArmTracker {
  private readonly gravity = new GravityFilter(0.97);
  private readonly accSmooth = new LowPass3(0.5);
  private readonly angleSmooth = new LowPass(0.35);

  private firstT: number | null = null;
  private lastT: number | null = null;
  private phase: AutoFrame["phase"] = "calibrating";
  private calib = { n: 0, sum: [0, 0, 0] as Vec3, mag: 0, magSq: 0 };
  private gMag = 1;
  private steady = true;
  private startT = 0;
  private rest: Vec3 = [0, 0, 1];
  private profile: ArmProfile | null;
  private teachStep = 0;
  private teachTops: Vec3[] = [];

  // Rep finder.
  private inRep = false;
  private armed = false;
  private repStart = 0;
  private repPeak = 0;
  private repTop: Vec3 = [0, 0, 1];
  private lastRepEnd = -Infinity;
  private prevRepEnd = -Infinity;
  private stillMs = 0;
  /** Places the arm has paused, and for how long in total. */
  private dwell: Dwell[] = [];
  /** True once the arm has paused at rest after setup: teaching only counts reps from then. */
  private restKnown = false;
  private lastRepPeak = 0;
  /** The user's own range for each move (smoothed top angle of their reps), for the figure. */
  private reach: Partial<Record<ArmExercise, number>> = {};

  // Bouts.
  private nextId = 1;
  private bout: { id: number; exercise: ArmExercise; reps: Rep[] } | null = null;
  private pending: { rep: Rep; exercise: ArmExercise }[] = [];
  private lastRepExercise: ArmExercise | null = null;
  private readonly completed: CompletedBout[] = [];
  private readonly times: number[] = [];
  private readonly angles: number[] = [];

  /** profile: a saved one skips teaching. */
  constructor(profile: ArmProfile | null = null) {
    this.profile = profile;
  }

  get bouts(): CompletedBout[] {
    return this.completed;
  }

  get learned(): ArmProfile | null {
    return this.profile;
  }

  push(s: MotionSample): AutoFrame {
    if (this.firstT === null) this.firstT = s.t;
    const dt = this.lastT === null ? 0.02 : Math.min(0.1, Math.max(0.002, (s.t - this.lastT) / 1000));
    this.lastT = s.t;
    const acc = this.accSmooth.push([s.ax, s.ay, s.az]);
    const gyro: Vec3 = [s.gx, s.gy, s.gz];
    const g = this.gravity.push(acc, gyro, dt);
    const events: AutoEvent[] = [];

    if (this.phase === "calibrating") {
      const elapsed = s.t - this.firstT;
      const m = norm(acc);
      this.calib.n += 1;
      this.calib.sum = [this.calib.sum[0] + acc[0], this.calib.sum[1] + acc[1], this.calib.sum[2] + acc[2]];
      this.calib.mag += m;
      this.calib.magSq += m * m;
      if (elapsed < CALIBRATION_MS) {
        return this.frame(events, { phase: "calibrating", calibration: elapsed / CALIBRATION_MS, t: elapsed - CALIBRATION_MS, angle: 0 });
      }
      const { n, sum, mag, magSq } = this.calib;
      this.gMag = mag / n || 1;
      this.steady = Math.sqrt(Math.max(0, magSq / n - (mag / n) ** 2)) < 0.06 * this.gMag;
      this.rest = normalize(sum);
      // Held still through setup: that's the rest position, so reps count straight away.
      if (this.steady) this.restKnown = true;
      this.gravity.reset(this.rest);
      this.angleSmooth.reset();
      this.startT = s.t;
      this.phase = this.profile ? "active" : "teach";
      if (this.profile) events.push({ kind: "ready", learned: true });
    }

    const t = s.t - this.startT;
    const angle = this.angleSmooth.push(angleBetween(g, this.rest));
    this.times.push(t);
    this.angles.push(angle);

    // Rest pose follows the grip as it settles, whenever the arm is still near it.
    const still = norm(gyro) < 0.3 && Math.abs(norm(acc) - this.gMag) < 0.05;
    this.stillMs = still ? this.stillMs + dt * 1000 : 0;
    if (!this.inRep && this.stillMs > REZERO_MS && angle < REZERO_MAX) {
      this.rest = normalize([this.rest[0] * 0.9 + g[0] * 0.1, this.rest[1] * 0.9 + g[1] * 0.1, this.rest[2] * 0.9 + g[2] * 0.1]);
    }
    if (this.inRep && this.stillMs > ABANDON_MS) this.inRep = false;
    // Where the arm really rests: the pose it pauses at longest (between reps the arm hangs for a
    // second or two). Setup may have caught the phone held up to look at it, mid-movement.
    const paused = norm(gyro) < 0.6 && Math.abs(norm(acc) - this.gMag) < 0.1;
    if (paused) this.addDwell(g, dt * 1000);
    if (!this.inRep || this.stillMs > 600) {
      const best = this.dwell.reduce<Dwell | null>((a, c) => (!a || c.ms > a.ms ? c : a), null);
      if (best && best.ms >= DWELL_MIN_MS && angleBetween(best.pose, this.rest) > 20) {
        this.rest = best.pose;
        this.inRep = false;
        this.angleSmooth.reset();
      }
      if (best && best.ms >= DWELL_MIN_MS) this.restKnown = true;
    }

    const rep = this.findRep(t, angle, g);
    // A small bounce straight after a big rep is the arm settling, not a rep.
    const bounce = rep !== null && rep.peak < 0.45 * this.lastRepPeak && rep.start - this.prevRepEnd < 1200;
    if (rep) this.prevRepEnd = rep.end;
    if (rep && !bounce && (this.phase !== "teach" || this.restKnown)) {
      this.lastRepPeak = rep.peak;
      this.onRep(rep, events);
    }

    const busy = this.inRep;
    if (this.phase === "active" && this.bout && !busy && t - this.lastRepEnd > BOUT_IDLE_MS) this.closeBout(events);
    return this.frame(events, { phase: this.phase, calibration: 1, t, angle, g });
  }

  /** Ends tracking: closes the open bout and returns every bout. */
  finish(): CompletedBout[] {
    if (this.bout) this.closeBout([]);
    return this.completed;
  }

  private addDwell(g: Vec3, ms: number): void {
    const near = this.dwell.find((d) => angleBetween(d.pose, g) < DWELL_RADIUS);
    if (near) {
      near.ms += ms;
      near.pose = normalize([near.pose[0] * 0.98 + g[0] * 0.02, near.pose[1] * 0.98 + g[1] * 0.02, near.pose[2] * 0.98 + g[2] * 0.02]);
      return;
    }
    this.dwell.push({ pose: g, ms });
    if (this.dwell.length > 8) this.dwell.sort((a, b) => b.ms - a.ms).pop();
  }

  /** Degrees from rest to a move's top. */
  private span(e: ArmExercise): number {
    return this.profile ? Math.max(30, angleBetween(this.profile.top[e], this.profile.rest)) : 90;
  }

  private findRep(t: number, angle: number, g: Vec3): Rep | null {
    const riseAt = this.profile ? RISE_SHARE * Math.min(this.span("bicepCurl"), this.span("armRaise")) : TEACH_RISE;
    if (!this.inRep) {
      if (angle >= MOVING_DEG) {
        this.inRep = true;
        this.armed = false;
        this.repStart = t;
        this.repPeak = angle;
        this.repTop = g;
      }
      return null;
    }
    if (angle > this.repPeak) {
      this.repPeak = angle;
      this.repTop = g;
    }
    if (this.repPeak >= riseAt) this.armed = true;
    if (angle > Math.max(BACK_MIN, BACK_SHARE * this.repPeak)) return null;
    this.inRep = false;
    if (!this.armed || t - this.lastRepEnd < MIN_GAP_MS) return null;
    this.lastRepEnd = t;
    return { start: this.repStart, end: t, peak: this.repPeak, top: this.repTop };
  }

  private onRep(rep: Rep, events: AutoEvent[]): void {
    if (this.phase === "teach") {
      const exercise = TEACH_ORDER[this.teachStep % TEACH_ORDER.length];
      this.teachTops.push(rep.top);
      this.addRep(rep, exercise, events);
      if (this.teachTops.length >= TEACH_REPS) {
        const sum = this.teachTops.reduce<Vec3>((a, v) => [a[0] + v[0], a[1] + v[1], a[2] + v[2]], [0, 0, 0]);
        const top = normalize(sum);
        const partial = this.profile ?? { rest: this.rest, top: { bicepCurl: top, armRaise: top } };
        partial.top[exercise] = top;
        partial.rest = this.rest;
        this.profile = partial;
        this.teachTops = [];
        // Keep cycling: 3 curls, 3 raises, 3 curls, ... until the user finishes.
        this.teachStep += 1;
        if (this.teachStep === TEACH_ORDER.length) events.push({ kind: "taught", profile: this.profile });
      }
      return;
    }
    this.addRep(rep, this.classify(rep), events);
  }

  /** The move whose learned top is closest to where this rep's top was. */
  private classify(rep: Rep): ArmExercise {
    const p = this.profile;
    if (!p) return "armRaise";
    return angleBetween(rep.top, p.top.bicepCurl) <= angleBetween(rep.top, p.top.armRaise) ? "bicepCurl" : "armRaise";
  }

  /** The move the arm is heading toward right now (for the figure). */
  private heading(g: Vec3): ArmExercise {
    const p = this.profile;
    if (!p) return "armRaise";
    return angleBetween(g, p.top.bicepCurl) <= angleBetween(g, p.top.armRaise) ? "bicepCurl" : "armRaise";
  }

  private addRep(rep: Rep, exercise: ArmExercise, events: AutoEvent[]): void {
    this.lastRepExercise = exercise;
    const r = this.reach[exercise];
    this.reach[exercise] = r === undefined ? rep.peak : r * 0.6 + rep.peak * 0.4;
    if (!this.bout) {
      this.startBout(exercise, [rep], events);
      return;
    }
    if (exercise === this.bout.exercise) {
      for (const p of this.pending) this.pushRep(p.rep, events);
      this.pending = [];
      this.pushRep(rep, events);
      return;
    }
    // While teaching the move is known: switch straight away.
    if (this.phase === "teach") {
      this.closeBout(events);
      this.startBout(exercise, [rep], events);
      return;
    }
    this.pending.push({ rep, exercise });
    if (this.pending.length >= 2) {
      const next = this.pending.map((p) => p.rep);
      this.pending = [];
      this.closeBout(events);
      this.startBout(exercise, next, events);
    }
  }

  private startBout(exercise: ArmExercise, reps: Rep[], events: AutoEvent[]): void {
    this.bout = { id: this.nextId++, exercise, reps: [] };
    events.push({ kind: "boutStart", exercise, boutId: this.bout.id, boutReps: 0 });
    for (const r of reps) this.pushRep(r, events);
  }

  private pushRep(rep: Rep, events: AutoEvent[]): void {
    const b = this.bout;
    if (!b) return;
    b.reps.push(rep);
    const detail = `${b.exercise} ${Math.round(rep.peak)}° top [${rep.top.map((v) => v.toFixed(2)).join(",")}]`;
    events.push({ kind: "rep", exercise: b.exercise, boutId: b.id, boutReps: b.reps.length, rep: this.toRep(rep, b.exercise, 0), detail });
  }

  private toRep(rep: Rep, exercise: ArmExercise, offset: number): RepEvent {
    const cfg = EXERCISES[exercise];
    return {
      start: Math.round(rep.start - offset),
      end: Math.round(rep.end - offset),
      peak: Math.round(rep.peak * 10) / 10,
      tooFast: rep.end - rep.start < cfg.minRepMs,
      partialRange: this.profile ? rep.peak < 0.75 * this.span(exercise) : false,
    };
  }

  private closeBout(events: AutoEvent[]): void {
    const b = this.bout;
    this.bout = null;
    if (!b) return;
    for (const p of this.pending) b.reps.push(p.rep);
    this.pending = [];
    if (!b.reps.length) return;
    const from = Math.max(0, b.reps[0].start - 800);
    const to = Math.min(this.times[this.times.length - 1] ?? 0, b.reps[b.reps.length - 1].end + 800);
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
      record: { hz: STORE_HZ, values: resample(times, this.angles.slice(i0, i1), STORE_HZ, durationMs), reps, targetReps: reps.length, durationMs },
    };
    this.completed.push(done);
    events.push({ kind: "boutEnd", bout: done });
  }

  private frame(
    events: AutoEvent[],
    f: { phase: AutoFrame["phase"]; calibration: number; t: number; angle: number; g?: Vec3 },
  ): AutoFrame {
    const teaching = f.phase === "teach";
    const teachEx = TEACH_ORDER[this.teachStep % TEACH_ORDER.length];
    let shown: ExerciseId | null = null;
    const moving = f.angle >= MOVING_DEG && (f.phase === "active" || teaching);
    if (teaching) shown = teachEx;
    else if (f.phase === "active") shown = moving && f.g ? this.heading(f.g) : this.lastRepExercise ?? this.bout?.exercise ?? null;
    // Scale the figure to the user's own range: their usual top is the full movement on screen.
    const own = shown === "bicepCurl" || shown === "armRaise" ? this.reach[shown] : undefined;
    const span = Math.max(45, (own ?? 75) * 0.95);
    return {
      phase: f.phase,
      calibration: f.calibration,
      t: f.t,
      tilt: f.angle,
      forward: f.angle,
      side: 0,
      lift: 0,
      steady: this.steady,
      shown,
      progress: shown ? Math.max(0, f.angle / span) : 0,
      moving,
      bout: this.bout ? { id: this.bout.id, exercise: this.bout.exercise, reps: this.bout.reps.length } : null,
      teach: teaching ? { exercise: teachEx, reps: this.teachTops.length, of: TEACH_REPS, ready: this.restKnown, set: this.teachStep + 1 } : undefined,
      events,
    };
  }
}
