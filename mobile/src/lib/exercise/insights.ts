/**
 * What the coach says about a workout: the data sent to the AI, and built-in notes used when the
 * AI server can't be reached. Also groups history by day for the day-by-day view. Pure functions.
 */
import { EXERCISES } from "./config.ts";
import { flagCounts } from "./summary.ts";
import type { ActivityInsight, ExerciseId, ExerciseInsight, WorkoutSession } from "./types.ts";

const LIBRARY: Record<ExerciseId, { muscles: string[]; benefits: string[]; impact: string }> = {
  armRaise: {
    muscles: ["Front shoulders", "Upper chest", "Core"],
    benefits: [
      "Strengthens the front of your shoulders for reaching and lifting things in front of you.",
      "Trains your core to keep your back still while your arm moves, which helps posture.",
    ],
    impact: "Your Muscles system gets a lift, and moving after sitting wakes up circulation in your upper body.",
  },
  bicepCurl: {
    muscles: ["Biceps", "Forearms", "Grip"],
    benefits: [
      "Builds arm strength for carrying bags, kids and everyday loads.",
      "Strengthens your grip and the tendons around the elbow.",
      "Working muscles pull sugar out of your blood for hours afterwards.",
    ],
    impact: "Your Muscles score rises, and your Metabolism gets a small boost as your arms burn glucose.",
  },
  lateralRaise: {
    muscles: ["Side shoulders", "Upper back", "Rotator cuff"],
    benefits: [
      "Builds the side of the shoulder, which keeps the joint stable and protects it from injury.",
      "Strengthens the upper back muscles that pull your shoulders back, countering a hunched posture.",
    ],
    impact: "Your Muscles system and posture benefit, which eases neck and shoulder tension from screen time.",
  },
  shoulderPress: {
    muscles: ["Shoulders", "Triceps", "Upper back", "Core"],
    benefits: [
      "Builds pushing strength for lifting things overhead, like putting a bag on a shelf.",
      "Works several big muscles at once, so it raises your heart rate more than arm-only moves.",
      "Strengthens your core, which has to brace to keep you upright under the press.",
    ],
    impact: "Your Muscles and Heart systems both get work, and the bigger effort lifts your Energy afterwards.",
  },
};

/** The numbers sent to the AI for one bout. */
export function boutPayload(s: WorkoutSession, profile?: { age?: number; weightKg?: number; goal?: string }) {
  const f = flagCounts(s.sets);
  return {
    exercise: EXERCISES[s.exercise].name,
    reps: s.totalReps,
    durationSec: s.durationSec,
    formScore: s.formScore,
    tooFastReps: f.tooFast,
    partialRangeReps: f.partialRange,
    caloriesEstimate: s.calories,
    profile: profile ?? {},
  };
}

export function offlineExerciseInsight(s: WorkoutSession): ExerciseInsight {
  const c = EXERCISES[s.exercise];
  const lib = LIBRARY[s.exercise];
  const f = flagCounts(s.sets);
  const tip = f.tooFast ? c.tips.tooFast : f.partialRange ? c.tips.partial : c.tips.good;
  return {
    headline: `${s.totalReps} ${c.name.toLowerCase()} done${s.formScore >= 90 ? " with great form" : ""}!`,
    benefits: lib.benefits.slice(0, 3),
    impact: lib.impact,
    muscles: lib.muscles,
    tip,
    source: "offline",
  };
}

export interface DayTotals {
  key: string;
  date: Date;
  reps: number;
  minutes: number;
  calories: number;
  exercises: ExerciseId[];
  sessions: WorkoutSession[];
}

function localKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** History grouped by local day, newest first. */
export function byDay(sessions: WorkoutSession[]): DayTotals[] {
  const map = new Map<string, DayTotals>();
  for (const s of sessions) {
    const d = new Date(s.date);
    const key = localKey(d);
    let day = map.get(key);
    if (!day) {
      day = { key, date: new Date(d.getFullYear(), d.getMonth(), d.getDate()), reps: 0, minutes: 0, calories: 0, exercises: [], sessions: [] };
      map.set(key, day);
    }
    day.reps += s.totalReps;
    day.minutes += s.durationSec / 60;
    day.calories += s.calories;
    if (!day.exercises.includes(s.exercise)) day.exercises.push(s.exercise);
    day.sessions.push(s);
  }
  return [...map.values()].sort((a, b) => b.key.localeCompare(a.key));
}

export function dayKeyOf(iso: string): string {
  return localKey(new Date(iso));
}

/** The numbers sent to the AI for a whole session, with today and the last 7 days for context. */
export function sessionPayload(bouts: WorkoutSession[], history: WorkoutSession[], now = new Date()) {
  const ids = new Set(bouts.map((b) => b.id));
  const days = byDay([...history.filter((h) => !ids.has(h.id)), ...bouts]);
  const weekAgo = new Date(now);
  weekAgo.setDate(weekAgo.getDate() - 6);
  const week = days
    .filter((d) => d.date >= new Date(weekAgo.getFullYear(), weekAgo.getMonth(), weekAgo.getDate()))
    .map((d) => ({
      date: d.date.toDateString(),
      reps: d.reps,
      minutes: Math.round(d.minutes),
      exercises: d.exercises.map((e) => EXERCISES[e].name),
    }));
  return {
    session: bouts.map((b) => boutPayload(b)),
    sessionMinutes: Math.round(bouts.reduce((n, b) => n + b.durationSec, 0) / 60),
    sessionCalories: bouts.reduce((n, b) => n + b.calories, 0),
    today: week.find((d) => d.date === now.toDateString()) ?? null,
    last7Days: week,
  };
}

export function offlineActivityInsight(bouts: WorkoutSession[], history: WorkoutSession[], now = new Date()): ActivityInsight {
  const p = sessionPayload(bouts, history, now);
  const reps = bouts.reduce((n, b) => n + b.totalReps, 0);
  const names = bouts.map((b) => EXERCISES[b.exercise].name.toLowerCase());
  const unique = [...new Set(names)];
  const muscles = [...new Set(bouts.flatMap((b) => LIBRARY[b.exercise].muscles))];
  const activeDays = p.last7Days.filter((d) => d.reps > 0).length;
  const missing = (Object.keys(LIBRARY) as ExerciseId[]).filter((e) => !bouts.some((b) => b.exercise === e));
  return {
    headline: `${reps} reps across ${unique.length} exercise${unique.length === 1 ? "" : "s"}!`,
    summary: `You did ${unique.join(", ")}, working your ${muscles.slice(0, 4).join(", ").toLowerCase()}. ` +
      "Short strength sessions like this keep muscles and joints strong and help your body handle blood sugar.",
    benefits: [...new Set(bouts.map((b) => b.exercise))].slice(0, 3).map((e) => LIBRARY[e].benefits[0]),
    today: p.today ? `Today you've done ${p.today.reps} reps in about ${Math.max(1, p.today.minutes)} minutes.` : `Today: ${reps} reps.`,
    week: `You've been active on ${activeDays} of the last 7 days${activeDays >= 4 ? ", a strong habit" : "; aim for 4"}.`,
    tip: missing.length ? `Next time, add ${EXERCISES[missing[0]].name.toLowerCase()} to round out your upper body.` : "Next time, add a rep or two to each exercise.",
    source: "offline",
    date: now.toISOString(),
  };
}
