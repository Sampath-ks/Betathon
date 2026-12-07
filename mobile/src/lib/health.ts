/**
 * Adapts the scan plan to the user's medical conditions (from uploaded reports or ticked
 * by hand). Every change is explicit and says why, and anything risky defers to the doctor:
 * this narrows choices toward safer ones, it never prescribes.
 */
import type { Exercise, Plan } from "./plan";
import type { ConditionKey, HealthProfile, Profile } from "./types";

export const CONDITIONS: { key: ConditionKey; label: string }[] = [
  { key: "diabetes_t2", label: "Type 2 diabetes" },
  { key: "diabetes_t1", label: "Type 1 diabetes" },
  { key: "prediabetes", label: "Prediabetes" },
  { key: "hypertension", label: "High blood pressure" },
  { key: "high_cholesterol", label: "High cholesterol" },
  { key: "hypothyroid", label: "Hypothyroidism" },
  { key: "hyperthyroid", label: "Hyperthyroidism" },
  { key: "pcos", label: "PCOS" },
  { key: "fatty_liver", label: "Fatty liver" },
  { key: "heart_disease", label: "Heart disease" },
  { key: "kidney_disease", label: "Kidney disease" },
  { key: "asthma", label: "Asthma" },
  { key: "arthritis", label: "Joint pain / arthritis" },
  { key: "anemia", label: "Anaemia" },
  { key: "low_vitamin_d", label: "Low vitamin D" },
  { key: "low_b12", label: "Low B12" },
];

export interface HealthChange {
  condition: string;
  what: string;
}

export function hasCondition(h: HealthProfile | null | undefined, ...keys: ConditionKey[]) {
  return !!h?.conditions.some((c) => keys.includes(c.key));
}

const swapMeal = (meals: Plan["meals"], from: RegExp, to: string) => meals.map((m) => ({ ...m, what: m.what.replace(from, to) }));

/** Returns a new plan with the conditions applied, plus a list of what changed and why. */
export function applyHealth(plan: Plan, health: HealthProfile | null | undefined, profile: Profile): Plan {
  if (!health || !health.conditions.length) return plan;
  const p: Plan = { ...plan, targets: { ...plan.targets }, meals: [...plan.meals], workout: { ...plan.workout, blocks: [...plan.workout.blocks] }, changes: [] };
  const changes = p.changes!;
  const blocks = p.workout.blocks;
  const add = (b: Exercise) => blocks.some((x) => x.name === b.name) || blocks.push(b);
  const drop = (re: RegExp) => {
    for (let i = blocks.length - 1; i >= 0; i--) if (re.test(blocks[i].name)) blocks.splice(i, 1);
  };

  const diabetic = hasCondition(health, "diabetes_t1", "diabetes_t2", "prediabetes", "pcos");
  if (diabetic) {
    const label = hasCondition(health, "diabetes_t1", "diabetes_t2") ? "Diabetes" : hasCondition(health, "pcos") ? "PCOS" : "Prediabetes";
    p.targets.sugar = Math.min(p.targets.sugar, 15);
    p.targets.fiber = Math.max(p.targets.fiber, 35);
    p.targets.carbs = Math.min(p.targets.carbs, Math.round((p.targets.calories * 0.4) / 4));
    p.meals = swapMeal(p.meals, /1 cup rice|rice/i, "millet (ragi/jowar) or brown rice");
    p.meals = swapMeal(p.meals, /banana/i, "berries or guava");
    p.meals = swapMeal(p.meals, /Fruit/i, "Low-GI fruit (guava, apple, pear)");
    add({ name: "10-minute walk after every meal", dose: "3× daily", why: `${label}: muscles soak up blood sugar straight after eating` });
    changes.push(
      { condition: label, what: `Sugar capped at 15 g and carbs at 40% of calories, spread evenly over meals` },
      { condition: label, what: "White rice and bananas swapped for millets, brown rice and low-GI fruit" },
      { condition: label, what: "A short walk after each meal flattens the glucose spike" },
    );
    if (hasCondition(health, "diabetes_t1"))
      changes.push({ condition: label, what: "Check glucose before and after workouts; keep fast sugar on hand for lows" });
  }

  if (hasCondition(health, "hypertension")) {
    p.targets.sodium = Math.min(p.targets.sodium, 1500);
    p.targets.potassium = Math.max(p.targets.potassium, 3500);
    drop(/plank/i);
    add({ name: "Brisk walk or cycling", dose: "30 min, 5×/week", why: "High BP: steady cardio lowers resting pressure" });
    changes.push(
      { condition: "High blood pressure", what: "Sodium under 1,500 mg: no pickles, papad, chips or instant noodles" },
      { condition: "High blood pressure", what: "Long breath-holding holds (planks, heavy maxes) replaced with steady cardio" },
    );
  }

  if (hasCondition(health, "high_cholesterol", "fatty_liver")) {
    p.targets.fat = Math.round((p.targets.calories * 0.25) / 9);
    p.targets.fiber = Math.max(p.targets.fiber, 35);
    p.meals = swapMeal(p.meals, /peanut butter/i, "a few walnuts");
    p.meals = swapMeal(p.meals, /ghee/gi, "mustard or olive oil");
    const label = hasCondition(health, "fatty_liver") ? "Fatty liver" : "High cholesterol";
    changes.push({ condition: label, what: "Less saturated fat (ghee, butter, fried food); oats and dal for soluble fibre" });
    if (hasCondition(health, "fatty_liver")) changes.push({ condition: label, what: "No sugary drinks or alcohol; losing 5–7% body weight reverses most fatty liver" });
  }

  if (hasCondition(health, "kidney_disease")) {
    p.targets.protein = Math.min(p.targets.protein, Math.round(profile.weightKg * 0.8));
    p.targets.sodium = Math.min(p.targets.sodium, 1500);
    p.meals = swapMeal(p.meals, /whey/i, "milk");
    changes.push({ condition: "Kidney disease", what: `Protein held at ${p.targets.protein} g (0.8 g/kg) and no protein powders; ask your nephrologist about potassium` });
  }

  if (hasCondition(health, "heart_disease")) {
    drop(/circuit|pull-ups|bench/i);
    add({ name: "Walking, then light resistance bands", dose: "Moderate effort: you can still talk", why: "Heart disease: keep intensity moderate until your cardiologist clears more" });
    changes.push({ condition: "Heart disease", what: "No high-intensity circuits or heavy lifts without your cardiologist's go-ahead" });
  }

  if (hasCondition(health, "arthritis")) {
    drop(/lunges|squats|circuit/i);
    add({ name: "Box squats to a chair", dose: "3 × 10", why: "Joint pain: partial range keeps the leg strong without loading the knee" });
    add({ name: "Cycling or swimming", dose: "20–30 min, 3×/week", why: "Low-impact cardio spares the joints" });
    changes.push({ condition: "Joint pain", what: "Jumping, deep squats and lunges replaced with low-impact moves" });
  }

  if (hasCondition(health, "asthma")) {
    add({ name: "10-minute gradual warm-up", dose: "Before every session", why: "Asthma: a slow start prevents exercise-induced tightness" });
    changes.push({ condition: "Asthma", what: "Warm up gradually and keep your inhaler with you during workouts" });
  }

  if (hasCondition(health, "hypothyroid")) {
    add({ name: "Strength training", dose: "3×/week", why: "Hypothyroid: muscle raises the resting metabolism the thyroid lowers" });
    changes.push({ condition: "Hypothyroidism", what: "Take thyroid tablets on an empty stomach, 30–60 min before breakfast and away from calcium/iron" });
  }
  if (hasCondition(health, "hyperthyroid")) {
    p.targets.calories = Math.round(p.targets.calories * 1.1);
    changes.push({ condition: "Hyperthyroidism", what: "Calories up 10% to protect muscle; avoid intense training until levels are controlled" });
  }

  if (hasCondition(health, "anemia")) {
    p.targets.iron = Math.max(p.targets.iron, 18);
    p.targets.vitC = Math.max(p.targets.vitC, 90);
    changes.push({ condition: "Anaemia", what: "Iron-rich food (spinach, rajma, jaggery, meat) with vitamin C; no tea or coffee within an hour of meals" });
  }
  if (hasCondition(health, "low_vitamin_d")) {
    changes.push({ condition: "Low vitamin D", what: "20 minutes of morning sun on arms and face; ask your doctor about a supplement dose" });
  }
  if (hasCondition(health, "low_b12")) {
    p.targets.vitB12 = Math.max(p.targets.vitB12, 2.4);
    changes.push({ condition: "Low B12", what: "Daily milk, curd or eggs; vegetarians usually need a supplement, ask your doctor" });
  }

  for (const r of health.restrictions) changes.push({ condition: "Doctor's note", what: r });
  if (health.allergies.length) changes.push({ condition: "Allergies", what: `Avoid: ${health.allergies.join(", ")}` });

  // Rebuild the nutrient lines from the adjusted targets.
  p.nutrients = plan.nutrients.map((n) => ({ ...n, amount: n.amount.replace(/[\d.]+/, String(p.targets[n.key])) }));
  return p;
}
