/**
 * Two weeks of sample workouts for demos. Each one is made by feeding the simulator through the
 * real detector, so the history replays exactly like a real session.
 */
import { EXERCISES } from "./config.ts";
import { RepDetector } from "./detector.ts";
import { simulateSet } from "./simulator.ts";
import { buildSession } from "./summary.ts";
import type { ExerciseId, SetRecord, WorkoutSession } from "./types.ts";

const PLAN: { daysAgo: number; exercise: ExerciseId; sets: number[] }[] = [
  { daysAgo: 13, exercise: "shoulderPress", sets: [7, 6] },
  { daysAgo: 12, exercise: "bicepCurl", sets: [8, 8, 6] },
  { daysAgo: 12, exercise: "lateralRaise", sets: [7] },
  { daysAgo: 10, exercise: "armRaise", sets: [8, 7] },
  { daysAgo: 9, exercise: "shoulderPress", sets: [8, 7, 7] },
  { daysAgo: 8, exercise: "lateralRaise", sets: [8, 7] },
  { daysAgo: 6, exercise: "bicepCurl", sets: [10, 9, 8] },
  { daysAgo: 6, exercise: "shoulderPress", sets: [8] },
  { daysAgo: 5, exercise: "lateralRaise", sets: [8, 8] },
  { daysAgo: 4, exercise: "armRaise", sets: [10, 10, 9] },
  { daysAgo: 3, exercise: "shoulderPress", sets: [8, 7, 7] },
  { daysAgo: 3, exercise: "bicepCurl", sets: [10] },
  { daysAgo: 2, exercise: "armRaise", sets: [10, 9] },
  { daysAgo: 1, exercise: "bicepCurl", sets: [11, 10, 10] },
  { daysAgo: 1, exercise: "lateralRaise", sets: [9, 8] },
];

/** A detected set from the simulator. Shared with demo mode's rest replays and the tests. */
export function simulatedRecord(exercise: ExerciseId, reps: number, targetReps: number, seed: number, flags = true): SetRecord {
  const sim = simulateSet(exercise, {
    reps,
    seed,
    fastRep: flags && seed % 3 !== 0 ? 1 + (seed % Math.max(1, reps - 1)) : -1,
    partialRep: flags && seed % 2 === 0 ? Math.max(0, reps - 2) : -1,
    leadMs: 300,
  });
  const d = new RepDetector(EXERCISES[exercise]);
  for (const s of sim.samples) d.push(s);
  return d.finish(targetReps);
}

export function sampleHistory(weightKg: number, now = new Date()): WorkoutSession[] {
  return PLAN.map((p, i) => {
    const day = new Date(now);
    day.setDate(day.getDate() - p.daysAgo);
    // Exercises on the same day form one tracking session, a few minutes apart.
    const first = PLAN.findIndex((q) => q.daysAgo === p.daysAgo);
    day.setHours(7 + (first % 3) * 5, 15 + ((first * 17) % 30) + (i - first) * 6, 0, 0);
    const target = Math.max(...p.sets);
    // Later sessions are cleaner: flags fade out over the two weeks.
    const sets = p.sets.map((reps, k) => simulatedRecord(p.exercise, reps, target, i * 10 + k + 1, p.daysAgo > 3 || k === 0));
    const active = sets.reduce((ms, s) => ms + s.durationMs, 0);
    const startedAt = day.getTime();
    const endedAt = startedAt + active + (sets.length - 1) * 60_000 + 90_000;
    return { ...buildSession({ exercise: p.exercise, sets, startedAt, endedAt, weightKg, simulated: true }), trackId: `sample-${p.daysAgo}` };
  });
}
