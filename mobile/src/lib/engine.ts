/**
 * The twin engine: turns a day of lifestyle data into six body-system scores.
 *
 * Every score starts from a baseline and moves by explicit, named deltas, so the
 * app can always answer "why is this score what it is?" (and the same deltas
 * feed the habit receipt, the ripple chain and the Future Self simulator).
 */
import { dailyTargets, sumNutrients } from "./nutrition";
import { SYSTEM_KEYS } from "./types";
import type { DayLog, Profile, Reason, SystemKey, Systems, TimelineEntry } from "./types";

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const r0 = (n: number) => Math.round(n);

export function dayNutrients(day: DayLog) {
  return sumNutrients(day.meals.flatMap((m) => m.items));
}

export function hourOf(iso: string): number {
  const d = new Date(iso);
  return d.getHours() + d.getMinutes() / 60;
}

export function lastMealHour(day: DayLog): number | null {
  if (!day.meals.length) return null;
  return Math.max(...day.meals.map((m) => hourOf(m.time)));
}

/** True when the last meal was within 2.5 hours of bedtime. */
function lateMeal(day: DayLog): boolean {
  const last = lastMealHour(day);
  if (last === null || !day.bedtime) return false;
  return day.bedtime - last < 2.5 && last >= 19;
}

function build(base: number, reasons: Reason[]) {
  const kept = reasons.filter((r) => Math.abs(r.delta) >= 1).map((r) => ({ ...r, delta: r0(r.delta) }));
  const score = clamp(r0(base + kept.reduce((s, r) => s + r.delta, 0)), 8, 97);
  kept.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  return { score, reasons: kept };
}

export function computeSystems(day: DayLog, profile: Profile, postureScore?: number): Systems {
  const n = dayNutrients(day);
  const t = dailyTargets(profile);
  const hasMeals = day.meals.length > 0;
  const h = day.sleepHours;
  const spikes = day.meals.filter((m) => m.glycemic === "spike").length;
  const avgMealScore = hasMeals ? day.meals.reduce((s, m) => s + m.score, 0) / day.meals.length : 0;
  const late = lateMeal(day);

  const recovery = build(70, [
    h > 0 && h < 7 ? { text: `Only ${h.toFixed(1)}h sleep`, delta: -(7 - h) * 10, habit: "sleep" } : null,
    h >= 7.5 && h <= 9.5 ? { text: `${h.toFixed(1)}h of solid sleep`, delta: 15, habit: "sleep" } : null,
    h >= 7 && h < 7.5 ? { text: `${h.toFixed(1)}h sleep`, delta: 8, habit: "sleep" } : null,
    day.bedtime > 24 ? { text: `Bedtime after midnight`, delta: -(day.bedtime - 24) * 5, habit: "late_night" } : null,
    day.lateScreenMin > 0 ? { text: `${day.lateScreenMin}m screen after 11pm`, delta: -Math.min(14, day.lateScreenMin / 8), habit: "screen" } : null,
    late ? { text: "Heavy meal close to bedtime", delta: -6, habit: "late_meal" } : null,
    day.steps >= 8000 ? { text: "Active day helps deep sleep", delta: 5, habit: "movement" } : null,
    day.heartRate > 85 ? { text: `Resting pulse high (${day.heartRate} bpm)`, delta: -6, habit: "stress" } : null,
    day.heartRate > 0 && day.heartRate <= 68 ? { text: `Calm resting pulse (${day.heartRate} bpm)`, delta: 4, habit: "stress" } : null,
  ].filter(Boolean) as Reason[]);

  const mind = build(68, [
    h > 0 && h < 7 ? { text: "Sleep debt slows the brain", delta: -(7 - h) * 8, habit: "sleep" } : null,
    h >= 7.5 ? { text: "Well-rested brain", delta: 8, habit: "sleep" } : null,
    day.focusMin > 0 ? { text: `${day.focusMin}m of deep focus`, delta: Math.min(12, day.focusMin / 10), habit: "focus" } : null,
    day.distractions > 0 ? { text: `${day.distractions} distractions during focus`, delta: -Math.min(10, day.distractions * 1.2), habit: "screen" } : null,
    day.screenMin > 180 ? { text: `${Math.round(day.screenMin / 60 * 10) / 10}h total screen time`, delta: -Math.min(12, (day.screenMin - 180) / 15), habit: "screen" } : null,
    day.mood > 0 ? { text: `Mood ${["", "very low", "low", "okay", "good", "great"][day.mood]}`, delta: (day.mood - 3) * 4, habit: "mood" } : null,
    day.reactionMs > 0 && day.reactionMs < 290 ? { text: `Sharp reactions (${day.reactionMs}ms)`, delta: 6, habit: "alertness" } : null,
    day.reactionMs > 380 ? { text: `Slow reactions (${day.reactionMs}ms)`, delta: -8, habit: "alertness" } : null,
    day.water > 0 && day.water < 4 ? { text: `Only ${day.water} glasses of water`, delta: -5, habit: "hydration" } : null,
    day.water >= 7 ? { text: "Well hydrated", delta: 3, habit: "hydration" } : null,
    day.steps > 6000 ? { text: "Movement boosts blood flow to the brain", delta: 4, habit: "movement" } : null,
  ].filter(Boolean) as Reason[]);

  const heart = build(70, [
    day.steps >= 8000 ? { text: `${day.steps.toLocaleString()} steps`, delta: Math.min(12, (day.steps - 8000) / 500 + 6), habit: "movement" } : null,
    day.steps > 0 && day.steps < 4000 ? { text: `Only ${day.steps.toLocaleString()} steps`, delta: -(4000 - day.steps) / 400, habit: "movement" } : null,
    day.workoutMin > 0 ? { text: `${day.workoutMin}m workout`, delta: Math.min(12, day.workoutMin / 4), habit: "workout" } : null,
    day.heartRate > 0 && day.heartRate < 65 ? { text: `Resting pulse ${day.heartRate} bpm`, delta: 8, habit: "stress" } : null,
    day.heartRate > 85 ? { text: `Resting pulse ${day.heartRate} bpm`, delta: -10, habit: "stress" } : null,
    day.heartRate > 75 && day.heartRate <= 85 ? { text: `Resting pulse ${day.heartRate} bpm`, delta: -4, habit: "stress" } : null,
    h > 0 && h < 6 ? { text: "Short sleep raises stress hormones", delta: -8, habit: "sleep" } : null,
    n.sodium > 2300 ? { text: `${r0(n.sodium)}mg sodium`, delta: -Math.min(10, (n.sodium - 2300) / 200), habit: "diet" } : null,
    day.lateScreenMin > 60 ? { text: "Late-night scrolling keeps stress up", delta: -4, habit: "screen" } : null,
  ].filter(Boolean) as Reason[]);

  const calRatio = hasMeals ? n.calories / t.calories : 1;
  const energy = build(66, [
    h > 0 && h < 7 ? { text: `${h.toFixed(1)}h sleep drains energy`, delta: -(7 - h) * 10, habit: "sleep" } : null,
    h >= 7.5 ? { text: "Fully recharged by sleep", delta: 10, habit: "sleep" } : null,
    hasMeals && calRatio < 0.6 ? { text: "Under-fuelled today", delta: -8, habit: "diet" } : null,
    hasMeals && calRatio > 1.3 ? { text: "Overate: digestion pulls energy", delta: -8, habit: "diet" } : null,
    spikes > 0 ? { text: `${spikes} sugar-spike meal${spikes > 1 ? "s" : ""}`, delta: -6 * spikes, habit: "sugar" } : null,
    n.sugar > 50 ? { text: `${r0(n.sugar)}g sugar`, delta: -Math.min(10, (n.sugar - 50) / 5), habit: "sugar" } : null,
    day.steps >= 5000 ? { text: "Daily movement", delta: 6, habit: "movement" } : null,
    day.water >= 6 ? { text: "Hydrated", delta: 5, habit: "hydration" } : null,
    day.water > 0 && day.water < 3 ? { text: "Dehydrated", delta: -6, habit: "hydration" } : null,
    day.workoutMin > 0 ? { text: "Workout endorphins", delta: 4, habit: "workout" } : null,
  ].filter(Boolean) as Reason[]);

  const metabolism = build(64, [
    hasMeals ? { text: `Meal quality ${r0(avgMealScore)}/100`, delta: (avgMealScore - 60) / 2, habit: "diet" } : null,
    hasMeals && n.fiber >= 25 ? { text: `${r0(n.fiber)}g fibre`, delta: 8, habit: "diet" } : null,
    hasMeals && n.fiber < 12 ? { text: `Only ${r0(n.fiber)}g fibre`, delta: -6, habit: "diet" } : null,
    n.sugar > 50 ? { text: `${r0(n.sugar)}g sugar`, delta: -Math.min(14, (n.sugar - 50) / 4), habit: "sugar" } : null,
    late ? { text: "Late dinner slows overnight metabolism", delta: -8, habit: "late_meal" } : null,
    day.steps > 7000 ? { text: "Steps keep blood sugar steady", delta: 6, habit: "movement" } : null,
    day.steps > 0 && day.steps < 3000 ? { text: "Sitting most of the day", delta: -6, habit: "movement" } : null,
    hasMeals && n.protein >= t.protein * 0.8 ? { text: `${r0(n.protein)}g protein`, delta: 5, habit: "protein" } : null,
  ].filter(Boolean) as Reason[]);

  const protRatio = n.protein / t.protein;
  const muscles = build(60, [
    day.workoutMin >= 30 ? { text: `${day.workoutMin}m training`, delta: 18, habit: "workout" } : null,
    day.workoutMin > 0 && day.workoutMin < 30 ? { text: `${day.workoutMin}m light training`, delta: 8, habit: "workout" } : null,
    day.workoutMin === 0 ? { text: "No workout today", delta: -6, habit: "workout" } : null,
    hasMeals && protRatio >= 0.9 ? { text: `Protein target hit (${r0(n.protein)}g)`, delta: 10, habit: "protein" } : null,
    hasMeals && protRatio < 0.6 ? { text: `Low protein (${r0(n.protein)}g of ${t.protein}g)`, delta: -8, habit: "protein" } : null,
    day.steps > 8000 ? { text: "Legs worked all day", delta: 5, habit: "movement" } : null,
    h > 0 && h < 6 ? { text: "Muscles repair during sleep, and you skipped it", delta: -6, habit: "sleep" } : null,
    postureScore !== undefined ? { text: `Posture score ${postureScore}`, delta: (postureScore - 70) / 3, habit: "posture" } : null,
  ].filter(Boolean) as Reason[]);

  return { mind, heart, energy, metabolism, muscles, recovery };
}

export function twinScore(s: Systems): number {
  return r0(SYSTEM_KEYS.reduce((sum, k) => sum + s[k].score, 0) / SYSTEM_KEYS.length);
}

/** Body age: real age nudged by how well the body is functioning (bounded to stay believable). */
export function bodyAgeFromScore(score: number, age: number): number {
  const lower = Math.max(age - 8, Math.min(age, 18));
  return clamp(r0(age + (70 - score) / 3), lower, age + 15);
}

export function bodyAge(s: Systems, age: number): number {
  return bodyAgeFromScore(twinScore(s), age);
}

export function weakest(s: Systems, count = 3): SystemKey[] {
  return [...SYSTEM_KEYS].sort((a, b) => s[a].score - s[b].score).slice(0, count);
}

// ---------- Habit receipt ----------

const HABIT_LABEL: Record<string, (d: DayLog) => string> = {
  sleep: (d) => `Sleep (${d.sleepHours.toFixed(1)}h)`,
  late_night: (d) => `Late bedtime (${clock(d.bedtime)})`,
  screen: (d) => `Screens (${d.lateScreenMin}m after 11pm)`,
  late_meal: () => "Late dinner",
  movement: (d) => `Movement (${d.steps.toLocaleString()} steps)`,
  stress: (d) => `Stress (pulse ${d.heartRate || "?"})`,
  focus: (d) => `Focus (${d.focusMin}m)`,
  mood: () => "Mood",
  alertness: (d) => `Reaction time (${d.reactionMs}ms)`,
  hydration: (d) => `Water (${d.water} glasses)`,
  workout: (d) => `Workout (${d.workoutMin}m)`,
  diet: () => "Food quality",
  sugar: () => "Sugar",
  protein: () => "Protein",
  posture: () => "Posture",
};

export interface ReceiptLine {
  habit: string;
  label: string;
  total: number;
  bySystem: { key: SystemKey; delta: number }[];
}

export function habitReceipt(day: DayLog, s: Systems): ReceiptLine[] {
  const map = new Map<string, ReceiptLine>();
  for (const key of SYSTEM_KEYS) {
    for (const r of s[key].reasons) {
      const line = map.get(r.habit) ?? {
        habit: r.habit,
        label: (HABIT_LABEL[r.habit] ?? (() => r.habit))(day),
        total: 0,
        bySystem: [],
      };
      line.total += r.delta;
      line.bySystem.push({ key, delta: r.delta });
      map.set(r.habit, line);
    }
  }
  return [...map.values()].sort((a, b) => a.total - b.total);
}

// ---------- Ripple chain ----------

export interface RippleNode {
  icon: string;
  label: string;
}

export function rippleChain(day: DayLog): { tone: "bad" | "good"; nodes: RippleNode[] } {
  const n = dayNutrients(day);
  const bad: RippleNode[] = [];
  if (day.lateScreenMin >= 30) bad.push({ icon: "phone", label: `${day.lateScreenMin}m on phone after 11pm` });
  if (lateMeal(day)) bad.push({ icon: "moon", label: "Late heavy dinner" });
  if (day.sleepHours > 0 && day.sleepHours < 6.5) bad.push({ icon: "sleep", label: `Only ${day.sleepHours.toFixed(1)}h sleep` });
  if (day.heartRate > 80 || (day.sleepHours > 0 && day.sleepHours < 6))
    bad.push({ icon: "heart", label: day.heartRate ? `Stress up: pulse ${day.heartRate}` : "Stress hormones up" });
  if (n.sugar > 45 || day.meals.some((m) => m.glycemic === "spike"))
    bad.push({ icon: "sugar", label: `Sugar cravings (${r0(n.sugar)}g)` });
  if (day.workoutMin === 0) bad.push({ icon: "workout", label: "Skipped workout" });
  if (day.distractions > 5 || (day.sleepHours > 0 && day.sleepHours < 6))
    bad.push({ icon: "mind", label: day.distractions ? `Focus broke ${day.distractions}×` : "Foggy focus" });
  if (bad.length >= 3) return { tone: "bad", nodes: bad };

  const good: RippleNode[] = [];
  if (day.steps >= 7000) good.push({ icon: "steps", label: `${day.steps.toLocaleString()} steps` });
  if (day.workoutMin > 0) good.push({ icon: "workout", label: `${day.workoutMin}m workout` });
  if (day.lateScreenMin < 20) good.push({ icon: "phone", label: "Phone down before bed" });
  if (day.sleepHours >= 7) good.push({ icon: "sleep", label: `${day.sleepHours.toFixed(1)}h deep sleep` });
  if (day.focusMin >= 45) good.push({ icon: "mind", label: `${day.focusMin}m sharp focus` });
  good.push({ icon: "energy", label: "Energy up tomorrow" });
  return bad.length > good.length ? { tone: "bad", nodes: bad } : { tone: "good", nodes: good };
}

// ---------- Forecast & brief ----------

export function clock(hour: number): string {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  const m = Math.round((hour - Math.floor(hour)) * 60);
  const hh = ((h + 11) % 12) + 1;
  return `${hh}:${String(m === 60 ? 0 : m).padStart(2, "0")}${h < 12 ? "am" : "pm"}`;
}

export interface ForecastItem {
  icon: string;
  title: string;
  detail: string;
}

export function forecast(day: DayLog, s: Systems): ForecastItem[] {
  const wake = day.wakeTime || 7;
  const items: ForecastItem[] = [];
  if (day.sleepHours > 0 && day.sleepHours < 6.5)
    items.push({ icon: "dip", title: "Energy dip 2–4pm", detail: "Sleep debt hits after lunch. Plan light tasks then and take a walk." });
  else items.push({ icon: "sun", title: "Steady energy", detail: "Your battery should last the whole day." });
  items.push({ icon: "focus", title: `Peak focus ${clock(wake + 2.5)}–${clock(wake + 4.5)}`, detail: "Schedule your hardest work here." });
  if (s.muscles.score < 65 && day.workoutMin === 0)
    items.push({ icon: "workout", title: "Good day to train", detail: `Muscles are under-used. Try a session around ${clock(wake + 11)}.` });
  if (day.lateScreenMin > 45)
    items.push({ icon: "storm", title: "Sleep storm risk", detail: "Late screens are delaying sleep. Phone away by 11pm." });
  items.push({ icon: "moon", title: `Best sleep window ${clock(wake - 8.25 + 24)}`, detail: "Lights out then gives you a full 8h." });
  return items;
}

const ACTIONS: Record<SystemKey, (d: DayLog) => string> = {
  recovery: (d) => (d.lateScreenMin > 20 ? "Phone on charge outside the bedroom by 11pm" : "Get to bed 30 minutes earlier tonight"),
  mind: (d) => (d.distractions > 3 ? "One 25-min focus block with notifications off" : "Take a 10-min walk without your phone"),
  heart: (d) => (d.steps < 6000 ? `Add a 20-min walk (you're at ${d.steps.toLocaleString()} steps)` : "Try 5 minutes of slow breathing"),
  energy: (d) => (d.water < 6 ? "Drink 2 glasses of water before noon" : "Swap the sugary snack for nuts or fruit"),
  metabolism: () => "Add a bowl of salad or dal for fibre at lunch",
  muscles: () => "20 minutes of bodyweight training + a protein-rich dinner",
};

export function morningBrief(day: DayLog, s: Systems): { key: SystemKey; action: string }[] {
  return weakest(s, 3).map((key) => ({ key, action: ACTIONS[key](day) }));
}

// ---------- Twin mood ----------

export interface TwinMood {
  state: "thriving" | "okay" | "tired" | "stressed" | "sluggish" | "screen";
  aura: string;
  bubble: string;
  slouch: number; // 0..1
  bobMs: number;
  caption: string;
}

export function twinMood(day: DayLog, s: Systems): TwinMood {
  const score = twinScore(s);
  if (day.sleepHours > 0 && day.sleepHours < 6)
    return { state: "tired", aura: "#4F6478", bubble: "", slouch: 0.7, bobMs: 2600, caption: "Running on low sleep" };
  if (day.heartRate > 85 || s.heart.score < 45)
    return { state: "stressed", aura: "#8E2F28", bubble: "", slouch: 0.3, bobMs: 700, caption: "Stress is high" };
  if (day.lateScreenMin > 60 || day.screenMin > 300)
    return { state: "screen", aura: "#6E5A7E", bubble: "", slouch: 0.6, bobMs: 2000, caption: "Too much screen time" };
  if (s.metabolism.score < 50)
    return { state: "sluggish", aura: "#A65A32", bubble: "", slouch: 0.4, bobMs: 2200, caption: "Food is weighing you down" };
  if (score >= 72)
    return { state: "thriving", aura: "#5F7A5C", bubble: "", slouch: 0, bobMs: 1100, caption: "Thriving" };
  return { state: "okay", aura: "#8A847A", bubble: "", slouch: 0.15, bobMs: 1500, caption: "Holding steady" };
}

// ---------- Timeline ----------

export function buildTimeline(day: DayLog): TimelineEntry[] {
  const out: TimelineEntry[] = [];
  if (day.sleepHours > 0)
    out.push({
      id: "sleep", hour: day.wakeTime || 7, icon: "sleep", title: `Woke up · ${day.sleepHours.toFixed(1)}h sleep`,
      detail: `Asleep ${clock(day.bedtime)} → awake ${clock(day.wakeTime)}`, source: day.sleepSource,
    });
  for (const p of day.places) {
    const icon = { gym: "workout", food: "food", work: "work", home: "home", park: "park", other: "place" }[p.kind];
    out.push({
      id: p.id, hour: hourOf(p.start), icon, title: `${p.name}`,
      detail: `${p.minutes} min${p.kind === "gym" ? " · workout detected" : ""}`, source: p.confirmed ? "asked" : "inferred",
    });
  }
  for (const m of day.meals) {
    const cals = Math.round(m.items.reduce((s, i) => s + i.calories, 0));
    out.push({
      id: m.id, hour: hourOf(m.time), icon: "meal", title: m.name,
      detail: `${cals} kcal · score ${m.score} · ${m.glycemic === "spike" ? "sugar spike" : m.glycemic}`,
      source: m.source === "photo" || m.source === "barcode" ? "measured" : "asked",
    });
  }
  if (day.focusMin > 0)
    out.push({ id: "focus", hour: 11, icon: "focus", title: `${day.focusMin}m deep focus`, detail: `${day.distractions} distractions`, source: "measured" });
  if (day.heartRate > 0)
    out.push({ id: "hr", hour: (day.wakeTime || 7) + 0.3, icon: "heart", title: `Morning scan · ${day.heartRate} bpm`, detail: day.reactionMs ? `Reaction ${day.reactionMs}ms` : "Fingertip pulse", source: "measured" });
  if (day.steps > 0)
    out.push({ id: "steps", hour: 20, icon: "steps", title: `${day.steps.toLocaleString()} steps`, detail: "Phone step counter", source: "measured" });
  if (day.lateScreenMin > 0)
    out.push({ id: "screen", hour: 23.2, icon: "phone", title: `${day.lateScreenMin}m screen after 11pm`, detail: day.apps[0] ? `Mostly ${day.apps[0].name}` : "Late-night phone use", source: day.apps.length ? "measured" : "inferred" });
  return out.sort((a, b) => a.hour - b.hour);
}

// ---------- Future Self ----------

export interface FutureInputs {
  sleep: number; // hours
  steps: number;
  sugar: number; // g/day
  screen: number; // hours/day
  workouts: number; // per week
}

export interface FutureResult {
  systems: Record<SystemKey, number>;
  score: number;
  bodyAge: number;
  weightDeltaKg: number;
  waistScale: number;
  slouch: number;
  headline: string;
}

export function syntheticDay(inp: FutureInputs, profile: Profile): DayLog {
  const t = dailyTargets(profile);
  const lateScreen = Math.max(0, Math.round((inp.screen - 2.5) * 25));
  const workoutMin = Math.round((inp.workouts * 45) / 7);
  const sugarExtraKcal = Math.max(0, inp.sugar - 30) * 4;
  const meal = {
    id: "syn", time: new Date(2000, 0, 1, 13).toISOString(), name: "typical", score: inp.sugar > 60 ? 45 : 68,
    glycemic: (inp.sugar > 70 ? "spike" : "steady") as "spike" | "steady",
    impact: "", tips: [], source: "manual" as const,
    items: [{
      name: "typical day", portion: "", grams: 0, calories: t.calories + sugarExtraKcal, protein: t.protein * 0.8,
      carbs: t.carbs, fat: t.fat, fiber: inp.sugar > 60 ? 14 : 24, sugar: inp.sugar, sodium: 2100,
      iron: 12, calcium: 800, potassium: 3000, vitA: 600, vitC: 70, vitD: 8, vitB12: 2,
    }],
  };
  return {
    date: "future", steps: inp.steps, sleepHours: inp.sleep, bedtime: 7 - inp.sleep + 24, wakeTime: 7,
    sleepSource: "inferred", screenMin: Math.round(inp.screen * 60), lateScreenMin: lateScreen, apps: [],
    workoutMin, focusMin: inp.screen > 5 ? 20 : 60, distractions: Math.round(inp.screen * 1.5), meals: [meal],
    water: 6, mood: 0, heartRate: 0, reactionMs: 0, places: [],
  };
}

export function projectFuture(
  current: Systems,
  inp: FutureInputs,
  profile: Profile,
  days: number,
  baselineSurplusKcal = 120,
): FutureResult {
  const target = computeSystems(syntheticDay(inp, profile), profile);
  const progress = 1 - Math.exp(-days / 21);
  const systems = {} as Record<SystemKey, number>;
  for (const k of SYSTEM_KEYS) systems[k] = r0(current[k].score + (target[k].score - current[k].score) * progress);
  const score = r0(SYSTEM_KEYS.reduce((s, k) => s + systems[k], 0) / SYSTEM_KEYS.length);

  const dailySurplus =
    baselineSurplusKcal + Math.max(0, inp.sugar - 30) * 4 - (inp.steps - 5000) * 0.04 - (inp.workouts * 300) / 7 -
    (inp.sleep < 6.5 ? -120 : 0);
  // Adaptive thermogenesis: the body resists change, so effect tapers over long horizons.
  const effectiveDays = 120 * (1 - Math.exp(-days / 120));
  const weightDeltaKg = clamp((dailySurplus * effectiveDays) / 7700, -profile.weightKg * 0.12, profile.weightKg * 0.12);
  const waistScale = clamp(1 + (weightDeltaKg / profile.weightKg) * 2.4, 0.82, 1.3);
  const slouch = clamp(((inp.screen - 3) * 0.14 - inp.workouts * 0.05 + (70 - systems.muscles) / 120) * progress + 0.1, 0, 1);
  const age = bodyAgeFromScore(score, profile.age) + (days >= 365 ? 1 : 0);
  const nowScore = twinScore(current);
  const headline =
    score < 50 ? "Heading for burnout"
    : score >= nowScore + 3 ? "Stronger, lighter, sharper"
    : score <= nowScore - 3 ? "Slipping backwards. These habits cost you"
    : "Holding steady";
  return { systems, score, bodyAge: age, weightDeltaKg: Math.round(weightDeltaKg * 10) / 10, waistScale, slouch, headline };
}

/** Infer the inputs the user is living today from their recent history. */
/** Sugar actually eaten: grams per day, averaged over the recent days that have meals logged. */
export function sugarIntake(days: DayLog[]): { grams: number; meals: number; days: number } {
  const logged = days.slice(-7).filter((d) => d.meals.length);
  const meals = logged.reduce((n, d) => n + d.meals.length, 0);
  if (!logged.length) return { grams: 0, meals: 0, days: 0 };
  const total = logged.reduce((s, d) => s + dayNutrients(d).sugar, 0);
  return { grams: total / logged.length, meals, days: logged.length };
}

export function currentPath(days: DayLog[]): FutureInputs {
  const recent = days.slice(-7);
  if (!recent.length) return { sleep: 7, steps: 6000, sugar: 40, screen: 4, workouts: 2 };
  const avg = (f: (d: DayLog) => number) => recent.reduce((s, d) => s + f(d), 0) / recent.length;
  return {
    sleep: Math.round(avg((d) => d.sleepHours || 7) * 2) / 2,
    steps: Math.round(avg((d) => d.steps) / 500) * 500,
    // Days with no food logged would read as "no sugar", so only days with meals count.
    sugar: Math.round(sugarIntake(days).grams / 5) * 5,
    screen: Math.round(avg((d) => d.screenMin / 60) * 2) / 2,
    workouts: Math.round(recent.filter((d) => d.workoutMin > 0).length * (7 / recent.length)),
  };
}
