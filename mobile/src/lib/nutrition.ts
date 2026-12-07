import type { FoodItem, Glycemic, Meal, Nutrients, Profile } from "./types";

export const NUTRIENT_KEYS: (keyof Nutrients)[] = [
  "calories", "protein", "carbs", "fat", "fiber", "sugar",
  "sodium", "iron", "calcium", "potassium", "vitA", "vitC", "vitD", "vitB12",
];

export const NUTRIENT_META: Record<keyof Nutrients, { label: string; unit: string }> = {
  calories: { label: "Calories", unit: "kcal" },
  protein: { label: "Protein", unit: "g" },
  carbs: { label: "Carbs", unit: "g" },
  fat: { label: "Fat", unit: "g" },
  fiber: { label: "Fibre", unit: "g" },
  sugar: { label: "Sugar", unit: "g" },
  sodium: { label: "Sodium", unit: "mg" },
  iron: { label: "Iron", unit: "mg" },
  calcium: { label: "Calcium", unit: "mg" },
  potassium: { label: "Potassium", unit: "mg" },
  vitA: { label: "Vitamin A", unit: "mcg" },
  vitC: { label: "Vitamin C", unit: "mg" },
  vitD: { label: "Vitamin D", unit: "mcg" },
  vitB12: { label: "Vitamin B12", unit: "mcg" },
};

export function emptyNutrients(): Nutrients {
  return {
    calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0,
    sodium: 0, iron: 0, calcium: 0, potassium: 0, vitA: 0, vitC: 0, vitD: 0, vitB12: 0,
  };
}

export function sumNutrients(items: Nutrients[]): Nutrients {
  const total = emptyNutrients();
  for (const item of items) {
    for (const k of NUTRIENT_KEYS) total[k] += Number(item[k]) || 0;
  }
  return total;
}

export function scaleItem(item: FoodItem, factor: number, portion: string): FoodItem {
  const scaled: FoodItem = { ...item, portion, grams: Math.round(item.grams * factor) };
  for (const k of NUTRIENT_KEYS) scaled[k] = round1(item[k] * factor);
  return scaled;
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Daily targets (adult reference intakes, adjusted by profile). */
export function dailyTargets(profile: Profile): Nutrients {
  const bmr =
    10 * profile.weightKg + 6.25 * profile.heightCm - 5 * profile.age + (profile.sex === "female" ? -161 : 5);
  const tdee = bmr * 1.4;
  const calories =
    profile.goal === "lose_fat" ? tdee - 400 : profile.goal === "build_muscle" ? tdee + 250 : tdee;
  const female = profile.sex === "female";
  return {
    calories: Math.round(calories),
    protein: Math.round(profile.weightKg * (profile.goal === "build_muscle" ? 1.6 : 1.1)),
    carbs: Math.round((calories * 0.5) / 4),
    fat: Math.round((calories * 0.28) / 9),
    fiber: 30,
    sugar: 36,
    sodium: 2000,
    iron: female ? 18 : 11,
    calcium: 1000,
    potassium: 3500,
    vitA: female ? 700 : 900,
    vitC: female ? 75 : 90,
    vitD: 15,
    vitB12: 2.4,
  };
}

export function glycemicOf(n: Nutrients): Glycemic {
  const netCarbs = n.carbs - n.fiber;
  if (n.sugar > 25 || (netCarbs > 70 && n.protein < 15)) return "spike";
  if (netCarbs < 20) return "low";
  return "steady";
}

export function mealScore(n: Nutrients): number {
  if (n.calories <= 0) return 0;
  let s = 60;
  const protPer100 = (n.protein / n.calories) * 100;
  s += Math.min(18, protPer100 * 3);
  s += Math.min(12, n.fiber * 1.5);
  s -= Math.max(0, n.sugar - 10) * 0.8;
  s -= Math.max(0, n.sodium - 800) / 60;
  s -= Math.max(0, n.calories - 900) / 40;
  s += Math.min(6, (n.vitC + n.iron * 4 + n.calcium / 50) / 10);
  return Math.max(5, Math.min(98, Math.round(s)));
}

export function impactOf(n: Nutrients, glycemic: Glycemic, when: Date): string {
  const crash = new Date(when.getTime() + 2.5 * 3600 * 1000);
  const hh = crash.getHours();
  const label = `${((hh + 11) % 12) + 1}:${String(crash.getMinutes()).padStart(2, "0")}${hh < 12 ? "am" : "pm"}`;
  if (glycemic === "spike")
    return `Fast sugar spike: expect an energy crash around ${label}. A 10-minute walk after eating softens it.`;
  if (n.calories > 900) return "Heavy meal: digestion will pull energy for ~2 hours. Keep the next meal light.";
  if (n.protein >= 25) return "Protein-rich and steady: energy should stay even for the next 3-4 hours.";
  return "Balanced load: steady energy expected for the next few hours.";
}

export function buildMeal(items: FoodItem[], source: Meal["source"], name?: string, when = new Date()): Meal {
  const totals = sumNutrients(items);
  const glycemic = glycemicOf(totals);
  return {
    id: `${when.getTime()}-${Math.random().toString(36).slice(2, 7)}`,
    time: when.toISOString(),
    name: name ?? (items.map((i) => i.name).slice(0, 2).join(" + ") || "Meal"),
    items,
    score: mealScore(totals),
    glycemic,
    impact: impactOf(totals, glycemic, when),
    tips: [],
    source,
  };
}

type Row = [string, string, number, ...number[]];
// name, portion, grams, kcal, protein, carbs, fat, fiber, sugar, sodium, iron, calcium, potassium, vitA, vitC, vitD, vitB12
const RAW: Row[] = [
  ["Chicken biryani", "1 plate", 350, 560, 26, 68, 20, 3, 4, 980, 2.4, 60, 420, 60, 4, 0.2, 0.5],
  ["Veg biryani", "1 plate", 300, 420, 10, 66, 13, 5, 5, 820, 2, 70, 380, 120, 10, 0, 0],
  ["Dal (tadka)", "1 bowl", 200, 190, 11, 26, 5, 7, 2, 450, 2.8, 40, 480, 20, 4, 0, 0],
  ["Steamed rice", "1 cup", 160, 205, 4, 45, 0.4, 0.6, 0, 2, 0.3, 16, 55, 0, 0, 0, 0],
  ["Roti / chapati", "1 piece", 40, 110, 3.5, 18, 3, 2.5, 0.4, 150, 1, 10, 80, 0, 0, 0, 0],
  ["Paneer butter masala", "1 bowl", 200, 380, 16, 14, 29, 2, 7, 760, 1, 380, 300, 280, 6, 0.2, 0.6],
  ["Chicken curry", "1 bowl", 200, 290, 27, 9, 16, 2, 3, 720, 1.8, 40, 450, 90, 5, 0.1, 0.4],
  ["Rajma", "1 bowl", 200, 230, 12, 32, 6, 9, 2, 500, 3.2, 70, 620, 15, 3, 0, 0],
  ["Chole", "1 bowl", 200, 270, 12, 36, 9, 10, 4, 560, 3.6, 80, 520, 30, 4, 0, 0],
  ["Masala dosa", "1 piece", 180, 380, 8, 52, 15, 4, 2, 620, 1.5, 40, 420, 30, 8, 0, 0.1],
  ["Idli", "2 pieces", 120, 150, 5, 30, 0.6, 1.6, 0.2, 260, 0.8, 20, 90, 0, 0, 0, 0],
  ["Sambar", "1 bowl", 200, 140, 6, 20, 4, 5, 4, 520, 1.6, 60, 380, 180, 12, 0, 0],
  ["Poha", "1 plate", 180, 270, 5, 46, 7, 2.5, 3, 420, 2.6, 20, 160, 40, 6, 0, 0],
  ["Upma", "1 plate", 200, 290, 7, 42, 10, 3, 2, 480, 1.4, 30, 150, 30, 3, 0, 0],
  ["Aloo paratha", "1 piece", 150, 330, 7, 44, 14, 4, 2, 480, 1.6, 30, 380, 10, 8, 0, 0.1],
  ["Samosa", "1 piece", 100, 260, 4, 30, 14, 2.5, 1.5, 420, 1.2, 20, 200, 20, 4, 0, 0],
  ["Pani puri", "6 pieces", 120, 220, 4, 34, 8, 3, 6, 520, 1.4, 20, 180, 10, 4, 0, 0],
  ["Boiled egg", "2 eggs", 100, 155, 13, 1, 11, 0, 1, 124, 1.2, 50, 126, 160, 0, 2, 1.1],
  ["Omelette", "2 eggs", 120, 190, 13, 2, 15, 0.3, 1, 340, 1.5, 60, 160, 200, 1, 2, 1.1],
  ["Grilled chicken breast", "150 g", 150, 248, 46, 0, 5.4, 0, 0, 110, 1.5, 22, 380, 15, 0, 0.2, 0.5],
  ["Curd / yogurt", "1 cup", 200, 120, 7, 9, 6, 0, 9, 90, 0.1, 240, 300, 50, 1, 0.1, 0.8],
  ["Banana", "1 medium", 118, 105, 1.3, 27, 0.4, 3.1, 14, 1, 0.3, 6, 422, 4, 10, 0, 0],
  ["Apple", "1 medium", 180, 95, 0.5, 25, 0.3, 4.4, 19, 2, 0.2, 11, 195, 5, 8, 0, 0],
  ["Mixed salad", "1 bowl", 150, 45, 2, 9, 0.3, 3, 5, 30, 0.8, 40, 340, 400, 30, 0, 0],
  ["Masala chai", "1 cup", 150, 105, 3, 15, 3.5, 0, 13, 50, 0.2, 110, 150, 40, 0, 0.1, 0.3],
  ["Coffee with milk", "1 cup", 200, 90, 4, 9, 4, 0, 8, 60, 0.1, 140, 280, 50, 0, 0.2, 0.4],
  ["Cola / soft drink", "1 can", 330, 140, 0, 39, 0, 0, 39, 45, 0, 0, 0, 0, 0, 0, 0],
  ["Burger", "1 piece", 220, 540, 25, 45, 28, 2.5, 9, 1040, 4, 120, 400, 40, 2, 0.2, 2],
  ["Pizza", "2 slices", 210, 570, 24, 66, 22, 4, 7, 1280, 4.6, 380, 340, 160, 4, 0.2, 0.9],
  ["French fries", "medium", 117, 365, 4, 48, 17, 4.4, 0.3, 246, 0.9, 18, 680, 0, 5, 0, 0],
  ["Maggi noodles", "1 pack", 70, 310, 7, 44, 12, 2, 2, 1090, 2.6, 20, 120, 0, 0, 0, 0],
  ["Gulab jamun", "2 pieces", 80, 300, 4, 44, 12, 0.5, 34, 60, 0.6, 60, 80, 30, 0, 0, 0.1],
  ["Oats with milk", "1 bowl", 250, 260, 11, 40, 6, 5, 12, 110, 2.2, 260, 420, 140, 1, 1.2, 1],
  ["Almonds", "handful (25 g)", 25, 145, 5.3, 5.4, 12.5, 3.1, 1.1, 0, 0.9, 67, 183, 0, 0, 0, 0],
];

export const FOOD_DB: FoodItem[] = RAW.map((r) => {
  const [name, portion, grams, ...v] = r;
  const n = emptyNutrients();
  NUTRIENT_KEYS.forEach((k, i) => (n[k] = v[i] as number));
  return { name, portion, grams, ...n };
});

/** Nutrition per serving from an Open Food Facts product response. */
export function fromOpenFoodFacts(product: Record<string, any>): FoodItem | null {
  const nm = product?.nutriments;
  if (!nm) return null;
  const servingG = Number(product.serving_quantity) || 100;
  const f = servingG / 100;
  const g = (key: string) => Number(nm[`${key}_100g`]) || 0;
  const item: FoodItem = {
    name: product.product_name || product.generic_name || "Packaged food",
    portion: product.serving_size || `${servingG} g`,
    grams: servingG,
    calories: round1((g("energy-kcal") || g("energy") / 4.184) * f),
    protein: round1(g("proteins") * f),
    carbs: round1(g("carbohydrates") * f),
    fat: round1(g("fat") * f),
    fiber: round1(g("fiber") * f),
    sugar: round1(g("sugars") * f),
    sodium: round1(g("sodium") * 1000 * f),
    iron: round1(g("iron") * 1000 * f),
    calcium: round1(g("calcium") * 1000 * f),
    potassium: round1(g("potassium") * 1000 * f),
    vitA: round1(g("vitamin-a") * 1e6 * f),
    vitC: round1(g("vitamin-c") * 1000 * f),
    vitD: round1(g("vitamin-d") * 1e6 * f),
    vitB12: round1(g("vitamin-b12") * 1e6 * f),
  };
  return item;
}
