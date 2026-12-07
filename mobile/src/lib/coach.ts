/**
 * The daily coach: what to do with the time left today. Recomputed on every render from
 * the clock, today's log and the scan plan, so it changes through the day without a
 * server: breakfast advice in the morning, a walk plan at lunch, wind-down at night.
 */
import type { IconKey } from "@/components/Icon";
import type { Plan } from "./plan";
import type { DayLog, Profile, Systems } from "./types";

export interface CoachItem {
  time: number; // clock hour
  icon: IconKey;
  title: string;
  detail: string;
  kind: "eat" | "move" | "sleep" | "mind";
  /** Stable name for this kind of item, so the user can move it to their own time. */
  slot?: string;
  /** True when the time is the user's choice, not the suggestion. */
  custom?: boolean;
}

/** User-chosen clock hours by slot (e.g. { workout: 19, bed: 23.5 }). */
export type Schedule = Record<string, number>;

export const SLOT_LABEL: Record<string, string> = {
  breakfast: "Breakfast", lunch: "Lunch", snack: "Snack", dinner: "Dinner", walk: "Walk", walk2: "Second walk",
  workout: "Workout", breathe: "Breathing break", caffeine: "Last tea or coffee", screens: "Screens off", bed: "Bedtime",
};

function slotOf(title: string, seen: Set<string>): string | undefined {
  const t = title.toLowerCase();
  const base = t.startsWith("walk") ? "walk" : t.startsWith("workout") || t.startsWith("stretch") ? "workout"
    : t.startsWith("breathe") ? "breathe" : t.startsWith("last tea") ? "caffeine" : t.startsWith("screens") ? "screens"
    : t.startsWith("bed") ? "bed" : ["breakfast", "lunch", "snack", "dinner"].find((m) => t.startsWith(m));
  if (!base) return undefined;
  const slot = base === "walk" && seen.has("walk") ? "walk2" : base;
  seen.add(slot);
  return slot;
}

/** Clock hour to the coach's timeline (after-midnight times sit past 24). */
const toLine = (h: number) => (h < 5 ? h + 24 : h);

export interface Coach {
  greeting: string;
  headline: string;
  awakeLeft: number; // hours until planned bedtime
  items: CoachItem[];
  sleep: { bedtime: number; screensOff: number; caffeineCutoff: number; note: string };
}

const clockH = (d: Date) => d.getHours() + d.getMinutes() / 60;
const roundUp = (h: number) => Math.ceil(h * 2) / 2; // next half hour

export function fmtH(h: number) {
  const x = ((h % 24) + 24) % 24;
  const hh = Math.floor(x);
  const mm = Math.round((x - hh) * 60);
  const ap = hh >= 12 ? "pm" : "am";
  return `${hh % 12 === 0 ? 12 : hh % 12}:${String(mm === 60 ? 0 : mm).padStart(2, "0")} ${ap}`;
}

export function buildCoach(profile: Profile, day: DayLog, systems: Systems | null, plan: Plan, now = new Date(), schedule: Schedule = {}): Coach {
  const t = clockH(now);
  const bed = profile.bedtime ?? 23;
  const bedAbs = bed < 12 ? bed + 24 : bed; // 0.5 -> 24.5
  const awakeLeft = Math.max(0, bedAbs - t);
  const items: CoachItem[] = [];
  let slot = roundUp(t + 0.25);

  const eaten = day.meals.length;
  const proteinLeft = plan.today.proteinLeft;
  const kcalLeft = plan.today.caloriesLeft;
  const sugar = day.meals.reduce((n, m) => n + m.items.reduce((a, i) => a + i.sugar, 0), 0);

  // ---- Eat: the next meal that still fits before bed (no heavy food in the last 3 h).
  const mealSlots = [
    { at: 8, name: "Breakfast" },
    { at: 13, name: "Lunch" },
    { at: 17, name: "Snack" },
    { at: Math.min(20.5, bedAbs - 3), name: "Dinner" },
  ];
  const next = mealSlots.find((m) => m.at >= t - 0.5 && m.at <= bedAbs - 2.5);
  if (next && kcalLeft > 150) {
    const heavy = proteinLeft > 40;
    const what =
      next.name === "Snack"
        ? proteinLeft > 25
          ? "curd, roasted chana or 2 boiled eggs"
          : "a fruit and a handful of nuts"
        : heavy
          ? `protein first: paneer, dal, eggs or chicken (${proteinLeft} g protein still to go)`
          : "half a plate of vegetables, dal and one portion of rice or roti";
    items.push({
      time: Math.max(slot, next.at),
      icon: "meal",
      title: `${next.name}`,
      detail: `${what}.${sugar > plan.targets.sugar ? " Skip sweets today, sugar is already over." : ""} About ${Math.min(kcalLeft, next.name === "Snack" ? 250 : 650)} kcal.`,
      kind: "eat",
    });
  } else if (kcalLeft <= 150 && eaten) {
    items.push({ time: slot, icon: "water", title: "You've eaten enough today", detail: "Water or herbal tea only from here.", kind: "eat" });
  }

  // ---- Move: steps left, converted to minutes of brisk walking (~100 steps/min).
  const stepsLeft = plan.today.stepsLeft;
  if (stepsLeft > 300 && awakeLeft > 0.75) {
    const mins = Math.ceil(stepsLeft / 100);
    const chunks = mins > 30 && awakeLeft > 3 ? 2 : 1;
    for (let i = 0; i < chunks; i++) {
      const at = i === 0 ? slot : Math.min(bedAbs - 1.5, slot + awakeLeft / 2);
      items.push({
        time: at,
        icon: "steps",
        title: `Walk ${Math.ceil(mins / chunks)} min`,
        detail: `${Math.round(stepsLeft / chunks).toLocaleString()} steps to reach your ${(day.steps + stepsLeft).toLocaleString()} goal.`,
        kind: "move",
      });
    }
    slot += 0.5;
  }

  // ---- Exercise: the plan's workout if there's room for it; mobility only when bed is close.
  if (day.workoutMin < 20) {
    if (awakeLeft >= 3) {
      const blocks = plan.workout.blocks.slice(0, 3).map((b) => `${b.name} ${b.dose}`).join(" · ");
      items.push({ time: Math.min(Math.max(slot, 18), bedAbs - 2.5), icon: "workout", title: "Workout · 25 min", detail: blocks, kind: "move" });
    } else if (awakeLeft >= 0.75) {
      items.push({ time: Math.max(slot, bedAbs - 1.25), icon: "workout", title: "Stretch · 10 min", detail: "Too close to bed for hard training: chin tucks, wall angels, hip stretch.", kind: "move" });
    }
  }

  // ---- Mind: a breathing break when stress or screens are high.
  const stressed = (systems?.heart.score ?? 70) < 55 || day.screenMin > 240 || (day.mood > 0 && day.mood <= 2);
  if (stressed && awakeLeft > 1) {
    items.push({ time: slot + 0.25, icon: "mind", title: "Breathe · 2 min", detail: "Box breathing lowers your heart rate. Open Mind → Breathe.", kind: "mind" });
  }

  // ---- Sleep: the wind-down.
  const short = day.sleepHours > 0 && day.sleepHours < 7;
  const target = schedule.bed != null ? toLine(schedule.bed) : short ? bedAbs - 0.5 : bedAbs;
  const screensOff = schedule.screens != null ? toLine(schedule.screens) : target - 1;
  const caffeineCutoff = schedule.caffeine != null ? toLine(schedule.caffeine) : target - 8;
  if (awakeLeft > 0) {
    if (t < caffeineCutoff) items.push({ time: caffeineCutoff, icon: "sugar", title: "Last tea or coffee", detail: "Caffeine after this keeps you up.", kind: "sleep" });
    items.push({ time: screensOff, icon: "phone", title: "Screens off", detail: "Phone away: the agent counts screen time after this as lost sleep.", kind: "sleep" });
    items.push({
      time: target,
      icon: "moon",
      title: short ? "Bed 30 min early" : "Bed",
      detail: short ? `You slept ${day.sleepHours} h last night. Catch up tonight.` : `Aim for ${fmtH(target)} → ${fmtH(profile.wakeTime ?? 7)}.`,
      kind: "sleep",
    });
  }

  // The user's own times win over the suggestions.
  const seen = new Set<string>();
  for (const it of items) {
    it.slot = slotOf(it.title, seen);
    const mine = it.slot ? schedule[it.slot] : undefined;
    if (mine != null) {
      it.time = toLine(mine);
      it.custom = true;
    }
  }
  items.sort((a, b) => a.time - b.time);
  const upcoming = items.filter((i) => i.time >= t - 0.25 || i.custom);

  const greeting = t < 12 ? "Good morning" : t < 17 ? "Good afternoon" : "Good evening";
  const headline =
    awakeLeft <= 0
      ? "It's past your bedtime. Sleep is the only thing left on the list."
      : `${awakeLeft >= 1 ? `${Math.floor(awakeLeft)} h ${Math.round((awakeLeft % 1) * 60)} min` : `${Math.round(awakeLeft * 60)} min`} left before bed. Here's how to use it.`;

  return {
    greeting,
    headline,
    awakeLeft,
    items: upcoming,
    sleep: {
      bedtime: target,
      screensOff,
      caffeineCutoff,
      note: short ? `Short on sleep (${day.sleepHours} h): bed 30 min earlier tonight.` : "Same bedtime every night keeps your energy steady.",
    },
  };
}
