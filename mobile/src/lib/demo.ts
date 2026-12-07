import { FOOD_DB, buildMeal, scaleItem } from "./nutrition";
import type { DayLog, FoodItem, Meal, PlaceVisit, Profile } from "./types";

export const DEMO_PROFILE: Profile = {
  name: "Arjun",
  age: 21,
  heightCm: 175,
  weightKg: 74,
  sex: "male",
  goal: "more_energy",
};

/** True when the profile is still the made-up demo person. */
export function isDemoProfile(p: Profile | null | undefined): boolean {
  return !!p && (Object.keys(DEMO_PROFILE) as (keyof Profile)[]).every((k) => p[k] === DEMO_PROFILE[k]);
}

export function dateKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function emptyDay(date: string): DayLog {
  return {
    date, steps: 0, sleepHours: 0, bedtime: 0, wakeTime: 0, sleepSource: "inferred",
    screenMin: 0, lateScreenMin: 0, apps: [], workoutMin: 0, focusMin: 0, distractions: 0,
    meals: [], water: 0, mood: 0, heartRate: 0, reactionMs: 0, places: [],
  };
}

function food(name: string, factor = 1): FoodItem {
  const item = FOOD_DB.find((f) => f.name === name);
  if (!item) throw new Error(`Unknown demo food ${name}`);
  return factor === 1 ? item : scaleItem(item, factor, `${factor}× ${item.portion}`);
}

function at(date: Date, hour: number): Date {
  const d = new Date(date);
  d.setHours(Math.floor(hour), Math.round((hour % 1) * 60), 0, 0);
  return d;
}

function meal(date: Date, hour: number, names: string[], source: Meal["source"] = "photo"): Meal {
  return buildMeal(names.map((n) => food(n)), source, undefined, at(date, hour));
}

function place(date: Date, hour: number, kind: PlaceVisit["kind"], name: string, minutes: number): PlaceVisit {
  return { id: `${kind}-${hour}`, kind, name, start: at(date, hour).toISOString(), minutes, confirmed: true };
}

/** Small deterministic noise so the demo curves look organic but replay identically. */
function noise(i: number, k: number): number {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
  return x - Math.floor(x) - 0.5;
}

/** Two weeks of life: a rough exam week followed by a deliberate reset week. */
export function demoHistory(today = new Date()): DayLog[] {
  const out: DayLog[] = [];
  for (let i = 0; i < 14; i++) {
    const date = new Date(today);
    date.setDate(today.getDate() - (13 - i));
    const good = i >= 7;
    const ramp = good ? Math.min(1, (i - 6) / 4) : 0;
    const d = emptyDay(dateKey(date));

    if (!good) {
      d.sleepHours = +(5.2 + noise(i, 1) * 0.8).toFixed(1);
      d.bedtime = +(25.6 + noise(i, 2) * 0.8).toFixed(2);
      d.steps = Math.round(3200 + noise(i, 3) * 1600);
      d.screenMin = Math.round(380 + noise(i, 4) * 60);
      d.lateScreenMin = Math.round(95 + noise(i, 5) * 40);
      d.apps = [
        { name: "Instagram", minutes: 150, category: "social" },
        { name: "YouTube", minutes: 110, category: "video" },
        { name: "WhatsApp", minutes: 60, category: "social" },
      ];
      d.workoutMin = i === 2 ? 20 : 0;
      d.focusMin = Math.round(30 + noise(i, 6) * 20);
      d.distractions = Math.round(9 + noise(i, 7) * 4);
      d.water = 3;
      d.mood = 2;
      d.heartRate = Math.round(84 + noise(i, 8) * 6);
      d.reactionMs = Math.round(372 + noise(i, 9) * 40);
      d.meals = [
        meal(date, 10.5, ["Masala chai", "Samosa"]),
        meal(date, 14.2, ["Maggi noodles", "Cola / soft drink"]),
        meal(date, 23.4, i % 2 ? ["Pizza"] : ["Chicken biryani", "Gulab jamun"], "order"),
      ];
      d.places = [place(date, 9.5, "work", "College library", 240), place(date, 22.9, "home", "Home", 600)];
    } else {
      d.sleepHours = +(6.6 + ramp * 1.3 + noise(i, 1) * 0.3).toFixed(1);
      d.bedtime = +(23.9 - ramp * 0.9 + noise(i, 2) * 0.3).toFixed(2);
      d.steps = Math.round(6500 + ramp * 3500 + noise(i, 3) * 1200);
      d.screenMin = Math.round(260 - ramp * 90 + noise(i, 4) * 30);
      d.lateScreenMin = Math.max(0, Math.round(35 - ramp * 35 + noise(i, 5) * 10));
      d.apps = [
        { name: "YouTube", minutes: 70, category: "video" },
        { name: "Instagram", minutes: 45, category: "social" },
        { name: "Notion", minutes: 40, category: "work" },
      ];
      d.workoutMin = i % 2 === 0 || i >= 12 ? Math.round(40 + ramp * 15) : 0;
      d.focusMin = Math.round(70 + ramp * 50 + noise(i, 6) * 15);
      d.distractions = Math.max(0, Math.round(4 - ramp * 3 + noise(i, 7) * 2));
      d.water = Math.round(6 + ramp * 2);
      d.mood = ramp > 0.6 ? 5 : 4;
      d.heartRate = Math.round(76 - ramp * 12 + noise(i, 8) * 3);
      d.reactionMs = Math.round(320 - ramp * 55 + noise(i, 9) * 15);
      d.meals = [
        meal(date, 8.4, ["Oats with milk", "Banana"]),
        meal(date, 13.3, i % 2 ? ["Dal (tadka)", "Roti / chapati", "Mixed salad", "Curd / yogurt"] : ["Grilled chicken breast", "Steamed rice", "Mixed salad"]),
        meal(date, 17.2, ["Almonds", "Apple"]),
        meal(date, 20.1, i % 2 ? ["Chicken curry", "Roti / chapati"] : ["Rajma", "Steamed rice", "Mixed salad"]),
      ];
      d.places = [
        place(date, 9.3, "work", "College library", 210),
        ...(d.workoutMin ? [place(date, 18.2, "gym", "Gold's Gym", d.workoutMin + 10)] : []),
        place(date, 19.6, "home", "Home", 720),
      ];
    }
    d.wakeTime = +((d.bedtime + d.sleepHours) % 24).toFixed(2);
    d.sleepSource = "inferred";
    out.push(d);
  }
  return out;
}
