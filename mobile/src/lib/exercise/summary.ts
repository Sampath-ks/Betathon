/** Workout maths: calories, form score, per-set results, feedback and next target. Pure functions. */
import { EXERCISES } from "./config.ts";
import type { ExerciseConfig } from "./config.ts";
import type { ExerciseId, SetRecord, WorkoutSession } from "./types.ts";

export const PENALTY = { tooFast: 5, partialRange: 7 };

export function totalReps(sets: SetRecord[]): number {
  return sets.reduce((n, s) => n + s.reps.length, 0);
}

export function flagCounts(sets: SetRecord[]): { tooFast: number; partialRange: number } {
  let tooFast = 0;
  let partialRange = 0;
  for (const s of sets) {
    for (const r of s.reps) {
      if (r.tooFast) tooFast++;
      if (r.partialRange) partialRange++;
    }
  }
  return { tooFast, partialRange };
}

/** 100 minus a penalty for every flagged rep. */
export function formScore(sets: SetRecord[]): number {
  const f = flagCounts(sets);
  return Math.max(0, 100 - f.tooFast * PENALTY.tooFast - f.partialRange * PENALTY.partialRange);
}

/** kcal = MET × weight (kg) × hours. */
export function calories(exercise: ExerciseId, weightKg: number, durationSec: number): number {
  return Math.round(EXERCISES[exercise].met * weightKg * (durationSec / 3600));
}

export function buildSession(args: {
  exercise: ExerciseId;
  sets: SetRecord[];
  startedAt: number;
  endedAt: number;
  weightKg: number;
  simulated?: boolean;
}): WorkoutSession {
  const durationSec = Math.max(1, Math.round((args.endedAt - args.startedAt) / 1000));
  return {
    id: `w${args.startedAt.toString(36)}`,
    date: new Date(args.startedAt).toISOString(),
    exercise: args.exercise,
    sets: args.sets,
    durationSec,
    totalReps: totalReps(args.sets),
    calories: calories(args.exercise, args.weightKg, durationSec),
    formScore: formScore(args.sets),
    ...(args.simulated ? { simulated: true } : {}),
  };
}

export interface SetResult {
  reps: number;
  target: number;
  hit: boolean;
  flagged: number;
}

export function setResults(sets: SetRecord[]): SetResult[] {
  return sets.map((s) => ({
    reps: s.reps.length,
    target: s.targetReps,
    hit: s.reps.length >= s.targetReps,
    flagged: s.reps.filter((r) => r.tooFast || r.partialRange).length,
  }));
}

/** The most recent earlier session of the same exercise. */
export function previousSession(history: WorkoutSession[], session: WorkoutSession): WorkoutSession | null {
  const earlier = history
    .filter((h) => h.exercise === session.exercise && h.id !== session.id && h.date < session.date)
    .sort((a, b) => b.date.localeCompare(a.date));
  return earlier[0] ?? null;
}

/** Reps per set to aim for next time. */
export function nextTarget(session: WorkoutSession): number {
  const results = setResults(session.sets);
  const target = results.length ? Math.max(...results.map((r) => r.target)) : 10;
  if (!results.length) return target;
  if (results.every((r) => r.hit) && session.formScore >= 80) return target + 2;
  if (results.every((r) => r.hit)) return target + 1;
  if (session.formScore < 70) return target;
  return Math.max(...results.map((r) => r.reps), Math.round(target * 0.8));
}

/** Two to four plain-language lines about the workout, from simple rules. */
export function feedback(session: WorkoutSession, previous: WorkoutSession | null): string[] {
  const c = EXERCISES[session.exercise];
  const lines: string[] = [];
  const f = flagCounts(session.sets);
  const results = setResults(session.sets);
  const reps = session.totalReps;

  if (reps === 0) {
    return ["No reps were counted. Check the phone position in the tips, then try one slow rep.", c.hold];
  }
  if (f.tooFast >= 2 || (f.tooFast > 0 && f.tooFast / reps >= 0.2)) lines.push(`${f.tooFast} reps were rushed. ${c.tips.tooFast}`);
  if (f.partialRange >= 2 || (f.partialRange > 0 && f.partialRange / reps >= 0.2)) lines.push(`${f.partialRange} reps stopped short. ${c.tips.partial}`);

  if (results.length >= 2) {
    const first = results[0].reps;
    const last = results[results.length - 1].reps;
    if (first > 0 && last < first * 0.7) lines.push(`Reps dropped from ${first} to ${last} across sets. Rest a little longer between sets.`);
    else if (last >= first) lines.push("You held your reps steady through every set: good endurance.");
  }
  if (results.length && results.every((r) => r.hit)) lines.push("Every set hit its target.");

  const durations = session.sets.flatMap((s) => s.reps.map((r) => r.end - r.start));
  if (durations.length >= 4) {
    const mean = durations.reduce((a, b) => a + b, 0) / durations.length;
    const sd = Math.sqrt(durations.reduce((a, b) => a + (b - mean) ** 2, 0) / durations.length);
    if (sd / mean < 0.2) lines.push("Your tempo was very even from rep to rep.");
  }
  if (previous) {
    const diff = reps - previous.totalReps;
    if (session.formScore > previous.formScore + 5) lines.push(`Form improved from ${previous.formScore} to ${session.formScore} since last time.`);
    else if (diff < 0) lines.push(`${-diff} fewer reps than last session. Recovery days count too.`);
  }
  if (lines.length < 2) lines.push(session.formScore >= 90 ? c.tips.good : c.tips.partial);
  if (lines.length < 2) lines.push(c.tips.tooFast);
  return lines.slice(0, 4);
}

/** One tip for the next set, based on the set just finished. */
export function restTip(set: SetRecord, c: ExerciseConfig): string {
  const fast = set.reps.filter((r) => r.tooFast).length;
  const partial = set.reps.filter((r) => r.partialRange).length;
  if (set.reps.length === 0) return c.hold;
  if (partial > fast) return c.tips.partial;
  if (fast > 0) return c.tips.tooFast;
  if (set.reps.length < set.targetReps) return "Short of target. Breathe out on the effort and keep going until the last rep.";
  return c.tips.good;
}
