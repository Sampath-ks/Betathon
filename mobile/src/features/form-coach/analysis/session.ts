/**
 * One Form Coach workout, frame by frame: positioning guidance → 3-2-1 countdown → live coaching
 * → stats for the summary. Pure TypeScript: the live screen feeds it pose frames and draws what it
 * returns.
 *
 * The exercise is recognised automatically (detect.ts) and can change during the workout. Every
 * exercise's rep counter watches all the time, but a rep only counts for the exercise being done,
 * so the first rep isn't lost while the exercise is being recognised. A session can also be fixed
 * to one exercise (used by the tests).
 */
import { mirrorPose, seen, toWindow, visibleWindow } from "../pose/landmarks.ts";
import type { Pose } from "../pose/landmarks.ts";
import { Smoother } from "./angles.ts";
import { CueManager } from "./cues.ts";
import type { Cue } from "./cues.ts";
import { ExerciseDetector } from "./detect.ts";
import { FAULT_CUES, FORM_EXERCISES, FORM_EXERCISE_IDS } from "./exercises.ts";
import type { FaultId, FormExercise, FormExerciseId } from "./exercises.ts";
import { POSITION_CUES, WHOLE_BODY, checkPosition, facingCheck } from "./positioning.ts";
import type { PositionCheck } from "./positioning.ts";
import { RepCounter } from "./reps.ts";
import type { RepResult } from "./reps.ts";

export interface PoseFrame {
  /** ms */
  t: number;
  /** Raw from the camera (not mirrored), or null when nobody is seen. */
  pose: Pose | null;
  frameW: number;
  frameH: number;
  /** Average brightness 0–255, when measured. */
  brightness: number | null;
  /** The picture is shown mirrored (selfie camera). Default true. */
  mirrored?: boolean;
}

export type CoachPhase = "positioning" | "countdown" | "active";

export interface CoachView {
  phase: CoachPhase;
  /** The exercise being done, once recognised. */
  exercise: FormExerciseId | null;
  /** Positioning instruction (also shown during the workout when the user is lost). */
  guidance: PositionCheck | null;
  /** 3, 2, 1 during the countdown. */
  countdown: number | null;
  /** Reps of the current exercise. */
  reps: number;
  goodReps: number;
  /** Reps of every exercise in this workout. */
  totalReps: number;
  holdSec: number;
  /** The pose in screen coordinates (0–1 across the view, matching the preview). */
  pose: Pose | null;
  angle: number | null;
  angleJoint: number | null;
  /** Joints where a form problem is happening now. */
  faultJoints: number[];
  /** The cue on screen now. */
  cue: Cue | null;
  /** Things to say this frame (cues and countdown), in order. */
  speak: string[];
  /** Set on the frame a rep completes. */
  rep: RepResult | null;
}

/** One exercise within the workout. */
export interface ExerciseBreakdown {
  exercise: FormExerciseId;
  name: string;
  reps: number;
  goodReps: number;
  holdSec: number;
  formScore: number;
}

export interface SessionStats {
  /** The main exercise (most time spent). */
  exercise: FormExerciseId;
  /** Every exercise done, e.g. "Squat + Bicep curl". */
  exerciseName: string;
  /** "hold" when the workout was only planks. */
  kind: "reps" | "hold";
  startedAt: string;
  durationSec: number;
  sets: number;
  reps: number;
  goodReps: number;
  badReps: number;
  /** 0–100: average rep score (or the share of plank time with good form). */
  formScore: number;
  mistakes: { cue: string; count: number }[];
  /** Average seconds per rep. */
  avgRepSec: number;
  tooFastReps: number;
  holdSec: number;
  goodHoldSec: number;
  calories: number;
  repScores: number[];
  /** Per exercise, in the order first done. */
  breakdown?: ExerciseBreakdown[];
}

/** Position must be right for this long before the countdown starts. */
const SETTLE_MS = 700;
const COUNTDOWN_MS = 3000;
/** A fault must last this long to count (one noisy frame isn't a fault). */
const FAULT_HOLD_MS = 300;
/** Lost the user for this long during the workout: ask them back into frame. */
const LOST_MS = 1500;
/** A pause this long between reps starts a new set. */
const SET_BREAK_MS = 20000;
const HOLD_PRAISE_MS = 10000;
/** Turned the wrong way for this long: suggest turning. */
const FACING_MS = 2500;

/** Short, useful pointers given once when an exercise is recognised. */
const FIRST_TIP: Record<FormExerciseId, string> = {
  squat: "Sit back into your hips and keep your chest up",
  pushup: "Keep a straight line from head to heels",
  lunge: "Lower your back knee straight down",
  plank: "Squeeze your stomach and glutes",
  curl: "Keep your elbows pinned to your sides",
  press: "Press straight up and finish with your arms locked",
};

const SPOKEN_NAME: Record<FormExerciseId, string> = {
  squat: "Squats",
  pushup: "Push-ups",
  lunge: "Lunges",
  plank: "Plank",
  curl: "Bicep curls",
  press: "Shoulder press",
};

interface Tally {
  reps: RepResult[];
  holdMs: number;
  goodHoldMs: number;
  activeMs: number;
}

export class FormCoachSession {
  /** Fixed to one exercise, or null to recognise it automatically. */
  private readonly fixed: FormExercise | null;
  private readonly weightKg: number;
  private viewW = 1;
  private viewH = 1;

  private phase: CoachPhase = "positioning";
  private okSince: number | null = null;
  private countdownStart = 0;
  private lastCount = 0;
  private activeStart: number | null = null;
  private lastT: number | null = null;
  private lastSeen = 0;
  private startedAt: string | null = null;
  private brightness: number | null = null;

  private readonly cues = new CueManager();
  private readonly detector = new ExerciseDetector();
  private current: FormExerciseId | null;
  private readonly counters = new Map<FormExerciseId, RepCounter>();
  private readonly smoothers = new Map<FormExerciseId, Smoother>();
  private readonly tallies = new Map<FormExerciseId, Tally>();
  private readonly order: FormExerciseId[] = [];
  private readonly faultSince = new Map<FaultId, number>();
  private readonly mistakes = new Map<string, number>();
  private sets = 0;
  private lastRepEnd = -Infinity;
  private goodStreakMs = 0;
  private wrongWaySince: number | null = null;
  private smoothPose: Pose | null = null;

  constructor(exercise: FormExerciseId | null = null, opts: { weightKg?: number } = {}) {
    this.fixed = exercise ? FORM_EXERCISES[exercise] : null;
    this.current = exercise;
    this.weightKg = opts.weightKg ?? 70;
    const ids = exercise ? [exercise] : FORM_EXERCISE_IDS;
    for (const id of ids) {
      const th = FORM_EXERCISES[id].reps;
      if (th) {
        this.counters.set(id, new RepCounter(th));
        this.smoothers.set(id, new Smoother(0.5));
      }
    }
    if (exercise) this.tally(exercise);
  }

  /** The size of the view showing the camera, so positioning and the overlay match the screen. */
  setView(w: number, h: number): void {
    if (w > 0 && h > 0) {
      this.viewW = w;
      this.viewH = h;
    }
  }

  private tally(id: FormExerciseId): Tally {
    let t = this.tallies.get(id);
    if (!t) {
      t = { reps: [], holdMs: 0, goodHoldMs: 0, activeMs: 0 };
      this.tallies.set(id, t);
      this.order.push(id);
    }
    return t;
  }

  private counts(): Pick<CoachView, "reps" | "goodReps" | "totalReps" | "holdSec"> {
    const t = this.current ? this.tallies.get(this.current) : undefined;
    let total = 0;
    for (const x of this.tallies.values()) total += x.reps.length;
    return {
      reps: t?.reps.length ?? 0,
      goodReps: t?.reps.filter((r) => r.good).length ?? 0,
      totalReps: total,
      holdSec: Math.floor((t?.holdMs ?? 0) / 1000),
    };
  }

  push(f: PoseFrame): CoachView {
    const t = f.t;
    const dt = this.lastT === null ? 0 : Math.max(0, Math.min(500, t - this.lastT));
    this.lastT = t;
    this.startedAt ??= new Date().toISOString();
    const speak: string[] = [];
    if (f.brightness !== null) this.brightness = f.brightness;
    const aspect = this.viewW / this.viewH;

    // Screen coordinates: like the preview (mirrored for the selfie camera), relative to the part
    // of the frame on screen.
    const mirrored = f.mirrored ?? true;
    let pose: Pose | null = null;
    if (f.pose && f.frameW > 0 && f.frameH > 0) {
      const win = visibleWindow(f.frameW, f.frameH, this.viewW, this.viewH);
      pose = this.smooth(toWindow(mirrored ? mirrorPose(f.pose) : f.pose, win));
    } else {
      this.smoothPose = null;
    }

    const base = {
      ...this.counts(),
      exercise: this.current,
      pose,
      angle: null as number | null,
      angleJoint: null as number | null,
      faultJoints: [] as number[],
      rep: null as RepResult | null,
      countdown: null as number | null,
    };

    if (this.phase !== "active") {
      const check = checkPosition(pose, this.fixed, aspect, this.brightness, mirrored);
      if (check.code !== "ok") {
        if (this.phase === "countdown") speak.push("Hold on.");
        this.phase = "positioning";
        this.okSince = null;
        const c = this.cues.offer(check.text, "info", t);
        if (c) speak.push(c.text);
        return { ...base, phase: "positioning", guidance: check, cue: this.cues.current(t), speak };
      }
      if (this.phase === "positioning") {
        this.okSince ??= t;
        if (t - this.okSince < SETTLE_MS) {
          return { ...base, phase: "positioning", guidance: check, cue: null, speak };
        }
        this.phase = "countdown";
        this.countdownStart = t;
        this.lastCount = 0;
      }
      const left = COUNTDOWN_MS - (t - this.countdownStart);
      if (left > 0) {
        const n = Math.ceil(left / 1000);
        if (n !== this.lastCount) {
          this.lastCount = n;
          speak.push(String(n));
        }
        return { ...base, phase: "countdown", guidance: null, countdown: n, cue: null, speak };
      }
      this.phase = "active";
      this.activeStart = t;
      this.lastSeen = t;
      this.cues.reset();
      speak.push(this.fixed ? (this.fixed.kind === "hold" ? "Go! Hold it." : "Go!") : "Go! Start any exercise.");
    }

    // Active: is the user still in view?
    if (!pose || !this.bodySeen(pose)) {
      if (t - this.lastSeen > LOST_MS) {
        const c = this.cues.offer("Step back into the frame", "info", t);
        if (c) speak.push(c.text);
        this.faultSince.clear();
        this.goodStreakMs = 0;
        return { ...base, phase: "active", guidance: { code: "wholeBody", text: "Step back into the frame" }, cue: this.cues.current(t), speak };
      }
      return { ...base, phase: "active", guidance: null, cue: this.cues.current(t), speak };
    }
    this.lastSeen = t;

    // Which exercise is this?
    if (!this.fixed) {
      const found = this.detector.push(t, pose, aspect);
      if (found && found !== this.current) this.switchTo(found, t, speak);
    }

    // Every counter follows its own angle; only the current exercise's reps count.
    let rep: RepResult | null = null;
    let label: { angle: number; joint: number } | null = null;
    for (const [id, counter] of this.counters) {
      const m = FORM_EXERCISES[id].measure(pose, aspect);
      if (!m) continue;
      const angle = this.smoothers.get(id)?.push(m.angle) ?? m.angle;
      if (id === this.current) label = { angle, joint: m.joint };
      const r = counter.push(t, angle);
      if (r && id === this.current) rep = r;
    }

    const ex = this.current ? FORM_EXERCISES[this.current] : null;
    if (!ex) {
      // Moving, but nothing recognised yet.
      return { ...base, phase: "active", guidance: null, cue: this.cues.current(t), speak };
    }
    const tally = this.tally(ex.id);
    tally.activeMs += dt;
    if (ex.kind === "hold") label = ex.measure(pose, aspect);

    // Turned the wrong way to check this exercise: suggest turning.
    const facing = facingCheck(pose, ex, aspect);
    if (facing) {
      this.wrongWaySince ??= t;
      if (t - this.wrongWaySince > FACING_MS) {
        const text = facing === "turnSideways" ? `Turn sideways so I can check your ${ex.name.toLowerCase()}` : POSITION_CUES.faceCamera;
        const c = this.cues.offer(text, "info", t);
        if (c) speak.push(c.text);
      }
    } else {
      this.wrongWaySince = null;
    }

    // Form checks, held for a moment before they count.
    const counter = this.counters.get(ex.id);
    const inRep = counter ? counter.inRep : true;
    const faultJoints: number[] = [];
    const now = new Set<FaultId>();
    for (const fault of ex.faults(pose, aspect, inRep)) {
      now.add(fault.id);
      if (!this.faultSince.has(fault.id)) this.faultSince.set(fault.id, t);
      const since = this.faultSince.get(fault.id) ?? t;
      if (t - since < FAULT_HOLD_MS) continue;
      faultJoints.push(...fault.joints);
      counter?.addFault(fault.id);
      if (ex.kind === "hold" && t - since < FAULT_HOLD_MS + dt + 1) this.count(FAULT_CUES[fault.id]);
      const c = this.cues.offer(FAULT_CUES[fault.id], "fix", t);
      if (c) speak.push(c.text);
    }
    for (const id of [...this.faultSince.keys()]) if (!now.has(id)) this.faultSince.delete(id);

    if (rep) {
      this.onRep(ex, rep, t, speak);
    } else if (ex.kind === "hold") {
      // Hold: time with good form.
      tally.holdMs += dt;
      if (faultJoints.length === 0) {
        tally.goodHoldMs += dt;
        this.goodStreakMs += dt;
        if (this.goodStreakMs >= HOLD_PRAISE_MS) {
          this.goodStreakMs = 0;
          const c = this.cues.offer("Good form, hold it!", "praise", t);
          if (c) speak.push(c.text);
        }
      } else {
        this.goodStreakMs = 0;
      }
    }

    return {
      ...base,
      ...this.counts(),
      exercise: this.current,
      phase: "active",
      guidance: null,
      angle: label ? Math.round(label.angle) : null,
      angleJoint: label ? label.joint : null,
      faultJoints,
      cue: this.cues.current(t),
      speak,
      rep,
    };
  }

  /** A new exercise was recognised: say so, with one pointer for it. */
  private switchTo(id: FormExerciseId, t: number, speak: string[]): void {
    this.current = id;
    this.tally(id);
    this.faultSince.clear();
    this.goodStreakMs = 0;
    this.wrongWaySince = null;
    const c = this.cues.offer(`${SPOKEN_NAME[id]}. ${FIRST_TIP[id]}`, "info", t, true);
    if (c) speak.push(c.text);
  }

  private onRep(ex: FormExercise, rep: RepResult, t: number, speak: string[]): void {
    if (rep.start - this.lastRepEnd > SET_BREAK_MS) this.sets += 1;
    this.lastRepEnd = rep.end;
    const tally = this.tally(ex.id);
    const numbered = { ...rep, n: tally.reps.length + 1 };
    tally.reps.push(numbered);
    for (const id of rep.faults) this.count(FAULT_CUES[id]);
    if (!rep.reachedTarget) this.count(ex.depthCue);
    if (!rep.returned) this.count(ex.returnCue);
    if (rep.tooFast) this.count("Slow down");

    // One cue for the rep: the most important problem, or praise.
    let text: string;
    let kind: Cue["kind"] = "fix";
    if (!rep.reachedTarget) text = ex.depthCue;
    else if (rep.faults.length) text = FAULT_CUES[rep.faults[0]];
    else if (!rep.returned) text = ex.returnCue;
    else if (rep.tooFast) text = "Slow down";
    else {
      text = "Good rep!";
      kind = "praise";
    }
    const c = this.cues.offer(text, kind, t, true);
    if (c) speak.push(c.text);
    else if (kind === "praise" || rep.good) speak.push(String(numbered.n));
  }

  private count(cue: string): void {
    if (cue) this.mistakes.set(cue, (this.mistakes.get(cue) ?? 0) + 1);
  }

  /** During the workout, the body must still be in view (loosely: lying down hides some points). */
  private bodySeen(pose: Pose): boolean {
    const { eitherSide } = this.fixed ? this.fixed.needs : WHOLE_BODY;
    return eitherSide.some((s) => s.filter((i) => seen(pose, i, 0.3)).length >= s.length - 1);
  }

  /** Light smoothing so the skeleton doesn't jitter. */
  private smooth(pose: Pose): Pose {
    const prev = this.smoothPose;
    const out = prev && prev.length === pose.length
      ? pose.map((p, i) => ({ x: prev[i].x + (p.x - prev[i].x) * 0.6, y: prev[i].y + (p.y - prev[i].y) * 0.6, v: p.v }))
      : pose;
    this.smoothPose = out;
    return out;
  }

  get started(): boolean {
    return this.activeStart !== null;
  }

  /** The workout's stats, for the summary and the AI coach. */
  finish(t: number): SessionStats {
    const durationMs = this.activeStart === null ? 0 : Math.max(0, t - this.activeStart);
    const ids = this.order.filter((id) => {
      const x = this.tallies.get(id);
      return x && (x.reps.length > 0 || x.holdMs >= 1000);
    });
    const all = ids.flatMap((id) => this.tallies.get(id)?.reps ?? []);
    const holdMs = ids.reduce((n, id) => n + (this.tallies.get(id)?.holdMs ?? 0), 0);
    const goodHoldMs = ids.reduce((n, id) => n + (this.tallies.get(id)?.goodHoldMs ?? 0), 0);
    const reps = all.length;
    const goodReps = all.filter((r) => r.good).length;
    const onlyHold = ids.length > 0 && ids.every((id) => FORM_EXERCISES[id].kind === "hold");
    const formScore = reps
      ? Math.round(all.reduce((n, r) => n + r.score, 0) / reps)
      : holdMs > 0 ? Math.round((100 * goodHoldMs) / holdMs) : 0;
    const avgRepMs = reps ? all.reduce((n, r) => n + r.durationMs, 0) / reps : 0;

    // Calories: each exercise's effort for the time spent on it; unrecognised time counts as light.
    const tracked = ids.reduce((n, id) => n + (this.tallies.get(id)?.activeMs ?? 0), 0);
    const kcalPerMs = (met: number) => (met * this.weightKg) / 3_600_000;
    const calories =
      ids.reduce((n, id) => n + kcalPerMs(FORM_EXERCISES[id].met) * (this.tallies.get(id)?.activeMs ?? 0), 0) +
      kcalPerMs(2.5) * Math.max(0, durationMs - tracked);

    const main = ids.slice().sort((a, b) => (this.tallies.get(b)?.activeMs ?? 0) - (this.tallies.get(a)?.activeMs ?? 0))[0] ?? this.current ?? "squat";
    const breakdown: ExerciseBreakdown[] = ids.map((id) => {
      const x = this.tallies.get(id) as Tally;
      const score = x.reps.length
        ? Math.round(x.reps.reduce((n, r) => n + r.score, 0) / x.reps.length)
        : x.holdMs > 0 ? Math.round((100 * x.goodHoldMs) / x.holdMs) : 0;
      return { exercise: id, name: FORM_EXERCISES[id].name, reps: x.reps.length, goodReps: x.reps.filter((r) => r.good).length, holdSec: Math.round(x.holdMs / 1000), formScore: score };
    });

    return {
      exercise: main,
      exerciseName: ids.length ? ids.map((id) => FORM_EXERCISES[id].name).join(" + ") : FORM_EXERCISES[main].name,
      kind: onlyHold ? "hold" : "reps",
      startedAt: this.startedAt ?? new Date().toISOString(),
      durationSec: Math.round(durationMs / 1000),
      sets: onlyHold ? 1 : Math.max(this.sets, reps ? 1 : 0),
      reps,
      goodReps,
      badReps: reps - goodReps,
      formScore,
      mistakes: [...this.mistakes.entries()].map(([cue, count]) => ({ cue, count })).sort((a, b) => b.count - a.count),
      avgRepSec: Math.round(avgRepMs / 100) / 10,
      tooFastReps: all.filter((r) => r.tooFast).length,
      holdSec: Math.round(holdMs / 1000),
      goodHoldSec: Math.round(goodHoldMs / 1000),
      calories: Math.round(calories * 10) / 10,
      repScores: all.map((r) => r.score),
      breakdown,
    };
  }
}
