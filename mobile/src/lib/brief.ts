/**
 * The Future page's daily brief: everything the app knows goes to the AI, which judges
 * the day and plans what's left of it (food, movement, sleep, products). The user's own
 * times are sent along and must be respected. Offline, the same brief is assembled from
 * the rule-based coach, habit costs and product matcher.
 */
import { reachableServer } from "./ai";
import { buildCoach, type Schedule } from "./coach";
import { habitCosts } from "./costs";
import { dayNutrients } from "./engine";
import type { Plan } from "./plan";
import type { Recommendation } from "./shop";
import type { WorkoutSession } from "./exercise/types";
import type { Walk } from "./track";
import type { BodyScan, DayLog, FaceScan, HealthProfile, Profile, Systems } from "./types";

export interface BriefAction {
  slot: string;
  time: number;
  kind: "eat" | "move" | "sleep" | "mind" | "skin";
  title: string;
  detail: string;
}

export interface TodayBrief {
  status: "on_track" | "slipping" | "off_track";
  headline: string;
  why: string;
  actions: BriefAction[];
  foods: { name: string; why: string }[];
  products: { id: string; why: string }[];
  encouragement: string;
  source: "ai" | "offline";
  at: string;
}

export interface WorkoutSummary {
  gps: { type: string; km: number; min: number; when: string }[];
  arms: { exercise: string; reps: number; min: number; when: string }[];
}

export function summarizeWorkouts(walks: Walk[], sessions: WorkoutSession[], sinceMs: number): WorkoutSummary {
  return {
    gps: walks
      .filter((w) => w.start >= sinceMs)
      .map((w) => ({ type: w.type ?? "walk", km: Math.round(w.meters / 10) / 100, min: Math.round((w.movingSec ?? (w.end - w.start) / 1000) / 60), when: new Date(w.start).toISOString() })),
    arms: sessions
      .filter((s) => !s.simulated && new Date(s.date).getTime() >= sinceMs)
      .map((s) => ({ exercise: s.exercise, reps: s.totalReps, min: Math.round(s.durationSec / 60), when: s.date })),
  };
}

interface Inputs {
  serverUrl: string;
  profile: Profile;
  today: DayLog;
  history: DayLog[];
  systems: Systems;
  plan: Plan;
  scan: BodyScan | null;
  face: FaceScan | null;
  health: HealthProfile | null;
  workouts: WorkoutSummary;
  recs: Recommendation[];
  schedule: Schedule;
}

const clockH = (d: Date) => Math.round((d.getHours() + d.getMinutes() / 60) * 100) / 100;

function context(i: Inputs) {
  const n = dayNutrients(i.today);
  const yesterday = i.history.filter((d) => d.date < i.today.date).at(-1);
  return {
    nowHour: clockH(new Date()),
    profile: { age: i.profile.age, sex: i.profile.sex, heightCm: i.profile.heightCm, weightKg: i.profile.weightKg, bedtime: i.profile.bedtime, wakeTime: i.profile.wakeTime },
    goal: i.plan.goalTitle,
    targets: { calories: i.plan.targets.calories, protein: i.plan.targets.protein, sugarMax: i.plan.targets.sugar, steps: i.plan.today.stepsLeft + i.today.steps },
    today: {
      sleepHours: i.today.sleepHours, steps: i.today.steps, screenMin: i.today.screenMin, lateScreenMin: i.today.lateScreenMin,
      water: i.today.water, workoutMin: i.today.workoutMin, mood: i.today.mood || undefined,
      ate: { calories: Math.round(n.calories), protein: Math.round(n.protein), sugar: Math.round(n.sugar), meals: i.today.meals.map((m) => m.name) },
    },
    yesterday: yesterday ? { sleepHours: yesterday.sleepHours, steps: yesterday.steps, screenMin: yesterday.screenMin } : undefined,
    systems: Object.fromEntries(Object.entries(i.systems).map(([k, v]) => [k, v.score])),
    bodyScan: i.scan ? { shape: i.scan.metrics.bodyShape, waistHeightRatio: i.scan.metrics.waistHeightRatio, postureScore: i.scan.metrics.postureScore, headForwardDeg: i.scan.metrics.headForwardDeg } : undefined,
    faceScan: i.face ? { skinType: i.face.skinType, fatigue: i.face.fatigue, concerns: i.face.concerns.map((c) => c.key) } : undefined,
    conditions: i.health?.conditions.map((c) => c.label) ?? [],
    allergies: i.health?.allergies ?? [],
    workoutsThisWeek: i.workouts,
    habitProblems: habitCosts(i.today, i.history).costs.map((c) => c.habit),
    userTimes: i.schedule,
    productCandidates: i.recs.slice(0, 8).map((r) => ({ id: r.product.id, name: r.product.name, reason: r.reason })),
  };
}

function offline(i: Inputs): TodayBrief {
  const coach = buildCoach(i.profile, i.today, i.systems, i.plan, new Date(), i.schedule);
  const costs = habitCosts(i.today, i.history).costs;
  const bad = costs.filter((c) => c.severity >= 2).length;
  const status: TodayBrief["status"] = bad >= 3 ? "off_track" : bad >= 1 ? "slipping" : "on_track";
  const diabetic = i.health?.conditions.some((c) => /diabet|prediab|pcos/i.test(c.label));
  const foods = [
    i.plan.today.proteinLeft > 30 ? { name: "Paneer, eggs or dal", why: `${i.plan.today.proteinLeft} g protein still to go today` } : null,
    { name: diabetic ? "Millet roti with sabzi" : "Dal, rice and a big salad", why: diabetic ? "Low-GI carbs keep sugar steady" : "Fibre and steady energy for the evening" },
    i.today.water < 6 ? { name: "Water or coconut water", why: `Only ${i.today.water} glasses so far` } : null,
    { name: "Curd or buttermilk", why: "Protein and gut-friendly, easy on a late stomach" },
  ].filter(Boolean) as TodayBrief["foods"];
  return {
    status,
    headline: status === "on_track" ? "Today is going well. Keep it steady." : status === "slipping" ? "Today is slipping a little. A few fixes put it back." : "Today isn't going well, but the evening can still save it.",
    why: costs.length ? costs.slice(0, 2).map((c) => c.habit).join(" and ") + "." : "Sleep, steps and food are all in range.",
    actions: coach.items.slice(0, 6).map((it) => ({ slot: it.slot ?? it.title.toLowerCase(), time: it.time, kind: it.kind, title: it.title, detail: it.detail })),
    foods: foods.slice(0, 4),
    products: i.recs.slice(0, 2).map((r) => ({ id: r.product.id, why: r.reason })),
    encouragement: "One good evening resets more than you think.",
    source: "offline",
    at: new Date().toISOString(),
  };
}

export async function fetchTodayBrief(i: Inputs): Promise<TodayBrief> {
  try {
    const base = await reachableServer(i.serverUrl);
    if (!base) throw new Error("offline");
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 45000);
    const r = await fetch(`${base}/api/today-plan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(context(i)),
      signal: ctl.signal,
    }).finally(() => clearTimeout(timer));
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const b = (await r.json()) as Omit<TodayBrief, "source" | "at">;
    if (!b.headline) throw new Error("empty");
    // The user's own times always win, even if the model drifted.
    const actions = b.actions.map((a) => (i.schedule[a.slot] != null ? { ...a, time: i.schedule[a.slot] } : a)).sort((x, y) => x.time - y.time);
    return { ...b, actions, source: "ai", at: new Date().toISOString() };
  } catch {
    return offline(i);
  }
}
