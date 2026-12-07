/**
 * Turns a body scan + profile into a concrete plan: what to eat (every nutrient, with
 * foods that supply it), which exercises fix what the scan saw, and how long it takes.
 * Rules are simple and explainable on purpose: every line says why.
 */
import { NUTRIENT_KEYS, NUTRIENT_META, dailyTargets } from "./nutrition";
import { applyHealth } from "./health";
import type { HealthChange } from "./health";
import type { BodyMetrics, DayLog, HealthProfile, Nutrients, Profile } from "./types";

export type PlanGoal = "lose" | "recomp" | "build";

export interface NutrientLine {
  key: keyof Nutrients;
  label: string;
  amount: string;
  foods: string;
}

export interface Exercise {
  name: string;
  dose: string;
  why: string;
}

export interface Plan {
  goal: PlanGoal;
  goalTitle: string;
  why: string;
  targets: Nutrients;
  nutrients: NutrientLine[];
  meals: { time: string; what: string }[];
  workout: { days: string; blocks: Exercise[] };
  timeline: { weeks: number; target: string; nextScan: string; daysToNextScan: number };
  today: { stepsLeft: number; proteinLeft: number; hoursToBed: number; caloriesLeft: number };
  shape: BodyShapeInfo | null;
  /** What medical conditions changed in this plan, and why. */
  changes?: HealthChange[];
}

export interface BodyShapeInfo {
  name: string;
  somatotype: "Ectomorph" | "Mesomorph" | "Endomorph";
  meaning: string;
  focus: string;
}

/** Turns the scan ratios into a body shape a person can understand and act on. */
export function bodyShapeInfo(m: BodyMetrics | null, profile: Profile): BodyShapeInfo | null {
  if (!m) return null;
  const bmi = profile.weightKg / (profile.heightCm / 100) ** 2;
  const somatotype: BodyShapeInfo["somatotype"] =
    m.waistHeightRatio >= 0.53 || bmi >= 27 ? "Endomorph" : bmi < 20 ? "Ectomorph" : "Mesomorph";
  const shape = m.bodyShape.split(" (")[0];
  const SHAPES: Record<string, { meaning: string; focus: string }> = {
    Apple: { meaning: "Weight sits around the middle. This is the pattern most linked to blood sugar and heart risk, and also the one that responds fastest to walking and less sugar.", focus: "Daily walking, high protein, cut sugar and refined carbs" },
    "V-shape": { meaning: "Shoulders clearly wider than hips: an athletic frame that carries muscle well.", focus: "Keep legs in step with the upper body; don't skip squats" },
    Pear: { meaning: "Hips wider than shoulders. Lower-body fat is the least risky kind, and the shoulders can be built up.", focus: "Upper-body strength (rows, presses) and steady cardio" },
    Rectangle: { meaning: "Shoulders, waist and hips are close in width: a balanced, straight frame.", focus: "Build shoulders and back for a V-taper; keep the waist where it is" },
  };
  const info = SHAPES[shape] ?? SHAPES.Rectangle;
  return { name: shape, somatotype, ...info };
}

const FOODS: Partial<Record<keyof Nutrients, string>> = {
  protein: "eggs, paneer, dal, chicken, curd, soya chunks",
  carbs: "rice, roti, oats, poha, fruit",
  fat: "nuts, ghee in small amounts, seeds",
  fiber: "dal, rajma, chana, vegetables, guava",
  sugar: "keep under this: sweets, cold drinks, packaged juice",
  sodium: "keep under this: pickles, chips, instant noodles",
  iron: "spinach, jaggery, rajma, dates, meat",
  calcium: "milk, curd, ragi, paneer, sesame",
  potassium: "banana, coconut water, potato, beans",
  vitA: "carrot, papaya, mango, spinach",
  vitC: "amla, guava, orange, lemon",
  vitD: "15 min of morning sun, eggs, fortified milk",
  vitB12: "milk, curd, eggs, fish",
};

function goalFrom(m: BodyMetrics | null, profile: Profile): PlanGoal {
  const bmi = profile.weightKg / (profile.heightCm / 100) ** 2;
  if (m) {
    if (m.waistHeightRatio >= 0.53) return "lose";
    if (m.waistHeightRatio < 0.45 && bmi < 21) return "build";
    return "recomp";
  }
  if (bmi >= 25) return "lose";
  if (bmi < 19.5) return "build";
  return "recomp";
}

export function buildPlan(
  profile: Profile,
  metrics: BodyMetrics | null,
  today: DayLog,
  lastScanDate: string | null,
  now = new Date(),
  health?: HealthProfile | null,
): Plan {
  const goal = goalFrom(metrics, profile);
  const base = dailyTargets({ ...profile, goal: undefined });
  const calories = Math.round(goal === "lose" ? base.calories - 400 : goal === "build" ? base.calories + 300 : base.calories - 100);
  const protein = Math.round(profile.weightKg * (goal === "build" ? 1.8 : goal === "lose" ? 1.6 : 1.4));
  const fat = Math.round((calories * 0.27) / 9);
  const carbs = Math.max(80, Math.round((calories - protein * 4 - fat * 9) / 4));
  const targets: Nutrients = { ...base, calories, protein, carbs, fat, fiber: goal === "lose" ? 35 : 30, sugar: goal === "lose" ? 25 : 36 };

  const nutrients: NutrientLine[] = NUTRIENT_KEYS.map((k) => ({
    key: k,
    label: NUTRIENT_META[k].label,
    amount: `${k === "sugar" || k === "sodium" ? "under " : ""}${targets[k]} ${NUTRIENT_META[k].unit}`,
    foods: FOODS[k] ?? "",
  }));

  const whr = metrics?.waistHeightRatio;
  const goalTitle = goal === "lose" ? "Lose fat, keep muscle" : goal === "build" ? "Build muscle" : "Recomposition";
  const why =
    goal === "lose"
      ? `Your waist is ${whr ? Math.round(whr * 100) : "over 53"}% of your height. Under 50% is the healthy line, so a small calorie gap with high protein comes first.`
      : goal === "build"
        ? "You're lean with room to add muscle, so eat a little above maintenance and train for strength."
        : "Your waist-to-height is in a good range. Eat at maintenance with high protein and build strength.";

  const meals =
    goal === "lose"
      ? [
          { time: "8:00", what: "Protein breakfast: 3 eggs or paneer bhurji + 1 roti" },
          { time: "13:00", what: "Half plate vegetables, dal, 1 cup rice or 2 roti, curd" },
          { time: "17:00", what: "Fruit + roasted chana or sprouts" },
          { time: "20:00", what: "Light dinner 3 h before bed: dal/chicken + vegetables" },
        ]
      : goal === "build"
        ? [
            { time: "8:00", what: "Oats with milk, banana, peanut butter + 2 eggs" },
            { time: "13:00", what: "Rice + dal + paneer/chicken, curd" },
            { time: "17:00", what: "Milk/whey + handful of nuts (after workout)" },
            { time: "20:30", what: "Roti + sabzi + protein, glass of milk" },
          ]
        : [
            { time: "8:00", what: "Poha/upma with peanuts + 2 eggs or curd" },
            { time: "13:00", what: "Dal, sabzi, 2 roti or rice, salad" },
            { time: "17:00", what: "Fruit + nuts" },
            { time: "20:00", what: "Protein + vegetables, light carbs" },
          ];

  // Exercises chosen from what the scan measured.
  const blocks: Exercise[] = [];
  if (metrics && metrics.headForwardDeg > 12)
    blocks.push(
      { name: "Chin tucks", dose: "3 × 12, daily", why: `Head sits ${Math.round(metrics.headForwardDeg)}° forward of your shoulders` },
      { name: "Wall angels", dose: "3 × 10, daily", why: "Opens the chest and pulls shoulders back" },
    );
  if (metrics && metrics.shoulderTiltDeg > 2.5)
    blocks.push({ name: "Single-arm dumbbell row", dose: "3 × 10 each side", why: `Shoulders are tilted ${metrics.shoulderTiltDeg}°: train the low side` });
  if (goal === "lose")
    blocks.push(
      { name: "Brisk walk", dose: "8,000–10,000 steps daily", why: "Burns fat without eating into recovery" },
      { name: "Full-body circuit: squats, push-ups, lunges, plank", dose: "3 rounds, 3×/week", why: "Keeps muscle while in a calorie gap" },
    );
  else
    blocks.push(
      { name: "Squats", dose: "4 × 8–10", why: "Biggest muscle group, fastest strength gain" },
      { name: "Push-ups or bench press", dose: "4 × 8–12", why: "Chest, shoulders, triceps" },
      { name: "Rows or pull-ups", dose: "4 × 8–10", why: "Balances pushing, helps posture" },
      { name: "Plank", dose: "3 × 40 s", why: "Core that protects the lower back" },
    );

  // Time remaining: waist drops ~1 cm per kg lost, ~0.5 kg/week in a 400 kcal gap.
  let weeks = 8;
  let target = "Stronger lifts and a steady waist";
  if (goal === "lose" && whr) {
    const waistNow = whr * profile.heightCm;
    const cmToLose = Math.max(0, waistNow - 0.5 * profile.heightCm);
    weeks = Math.max(2, Math.ceil(cmToLose / 0.5));
    target = `Waist ${Math.round(waistNow)} → ${Math.round(0.5 * profile.heightCm)} cm`;
  } else if (goal === "build") {
    weeks = 12;
    target = "+1.5 kg lean mass";
  }
  const last = lastScanDate ? new Date(lastScanDate) : now;
  const next = new Date(last.getTime() + 7 * 86400000);
  const daysToNextScan = Math.max(0, Math.ceil((next.getTime() - now.getTime()) / 86400000));

  const consumedProtein = today.meals.reduce((n, m) => n + m.items.reduce((a, i) => a + i.protein, 0), 0);
  const consumedCal = today.meals.reduce((n, m) => n + m.items.reduce((a, i) => a + i.calories, 0), 0);
  const nowH = now.getHours() + now.getMinutes() / 60;
  const bed = profile.bedtime ?? 23;
  const hoursToBed = +(((bed - nowH + 24) % 24)).toFixed(1);

  const plan: Plan = {
    goal,
    goalTitle,
    why,
    targets,
    nutrients,
    meals,
    workout: { days: goal === "lose" ? "Walk daily + 3 strength days" : "4 strength days, 1 walk day", blocks },
    timeline: { weeks, target, nextScan: next.toDateString(), daysToNextScan },
    today: {
      stepsLeft: Math.max(0, (goal === "lose" ? 10000 : 8000) - today.steps),
      proteinLeft: Math.max(0, Math.round(protein - consumedProtein)),
      caloriesLeft: Math.max(0, Math.round(calories - consumedCal)),
      hoursToBed,
    },
    shape: bodyShapeInfo(metrics, profile),
  };
  const adapted = applyHealth(plan, health, profile);
  // Protein and calories left follow the adapted targets (kidney disease caps protein).
  adapted.today = {
    ...adapted.today,
    proteinLeft: Math.max(0, Math.round(adapted.targets.protein - consumedProtein)),
    caloriesLeft: Math.max(0, Math.round(adapted.targets.calories - consumedCal)),
  };
  return adapted;
}
