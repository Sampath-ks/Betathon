/**
 * Product recommendations matched to the body scan, face scan, goal and health records.
 * The catalogue is placeholder data: swap `fetchCatalog` for the affiliate partner's API
 * (Amazon Associates, Flipkart Affiliate, Cuelinks...) and keep `recommend` as the matcher.
 *
 * Guard rails: no prescription medicine is ever suggested. Supplements carry a "check
 * with your doctor" flag, and conditions lead to monitoring devices, not drugs.
 */
import type { IconKey } from "@/components/Icon";
import type { Plan } from "./plan";
import type { ConditionKey, FaceConcernKey, FaceScan, HealthProfile } from "./types";

export type ShopCategory = "fitness" | "supplement" | "skin" | "device" | "food";

export interface Product {
  id: string;
  name: string;
  brand: string;
  category: ShopCategory;
  priceInr: number;
  rating: number;
  /** Remote image from the partner API; null shows the placeholder tile. */
  image: string | null;
  affiliateUrl: string;
  /** Suggested only after asking a doctor (supplements, anything with a dose). */
  askDoctor?: boolean;
  tags: {
    goals?: Plan["goal"][];
    shapes?: string[];
    face?: FaceConcernKey[];
    skinTypes?: FaceScan["skinType"][];
    conditions?: ConditionKey[];
    posture?: boolean;
    sleep?: boolean;
  };
}

export interface Recommendation {
  product: Product;
  reason: string;
  score: number;
}

export const CATEGORY_META: Record<ShopCategory, { label: string; icon: IconKey }> = {
  fitness: { label: "Fitness", icon: "workout" },
  supplement: { label: "Supplements", icon: "pill" },
  skin: { label: "Skin", icon: "face" },
  device: { label: "Health devices", icon: "pulse" },
  food: { label: "Food", icon: "meal" },
};

const AFF = (id: string) => `https://example.com/go/${id}?tag=bodyverse-21`;

const CATALOG: Product[] = [
  // fitness
  { id: "bands", name: "Resistance band set (5 levels)", brand: "Boldfit", category: "fitness", priceInr: 699, rating: 4.3, image: null, affiliateUrl: AFF("bands"), tags: { goals: ["lose", "recomp", "build"], posture: true, conditions: ["heart_disease", "arthritis"] } },
  { id: "dumbbells", name: "Adjustable dumbbells 2 × 10 kg", brand: "Kore", category: "fitness", priceInr: 2499, rating: 4.2, image: null, affiliateUrl: AFF("dumbbells"), tags: { goals: ["build", "recomp"], shapes: ["Pear", "Rectangle"] } },
  { id: "mat", name: "Yoga mat 6 mm, anti-slip", brand: "Strauss", category: "fitness", priceInr: 549, rating: 4.4, image: null, affiliateUrl: AFF("mat"), tags: { goals: ["lose", "recomp", "build"] } },
  { id: "pullup", name: "Doorway pull-up bar", brand: "Kakss", category: "fitness", priceInr: 899, rating: 4.1, image: null, affiliateUrl: AFF("pullup"), tags: { goals: ["build", "recomp"], shapes: ["Rectangle", "Pear"], posture: true } },
  { id: "shoes", name: "Cushioned walking shoes", brand: "Campus", category: "fitness", priceInr: 1799, rating: 4.2, image: null, affiliateUrl: AFF("shoes"), tags: { goals: ["lose"], shapes: ["Apple"], conditions: ["diabetes_t2", "prediabetes", "hypertension", "arthritis"] } },
  { id: "posture", name: "Posture corrector brace", brand: "Tynor", category: "fitness", priceInr: 799, rating: 3.9, image: null, affiliateUrl: AFF("posture"), tags: { posture: true } },
  { id: "rope", name: "Speed skipping rope", brand: "Boldfit", category: "fitness", priceInr: 299, rating: 4.2, image: null, affiliateUrl: AFF("rope"), tags: { goals: ["lose"] } },
  // supplements
  { id: "whey", name: "Whey protein 1 kg, unflavoured", brand: "MuscleBlaze", category: "supplement", priceInr: 1999, rating: 4.3, image: null, affiliateUrl: AFF("whey"), askDoctor: true, tags: { goals: ["build", "recomp", "lose"] } },
  { id: "vitd", name: "Vitamin D3 + K2", brand: "HealthKart", category: "supplement", priceInr: 449, rating: 4.4, image: null, affiliateUrl: AFF("vitd"), askDoctor: true, tags: { conditions: ["low_vitamin_d"] } },
  { id: "b12", name: "Methylcobalamin B12", brand: "Carbamide Forte", category: "supplement", priceInr: 399, rating: 4.3, image: null, affiliateUrl: AFF("b12"), askDoctor: true, tags: { conditions: ["low_b12"] } },
  { id: "iron", name: "Iron + vitamin C", brand: "Wellbeing Nutrition", category: "supplement", priceInr: 549, rating: 4.1, image: null, affiliateUrl: AFF("iron"), askDoctor: true, tags: { conditions: ["anemia"] } },
  { id: "omega", name: "Omega-3 fish oil", brand: "Himalayan Organics", category: "supplement", priceInr: 599, rating: 4.2, image: null, affiliateUrl: AFF("omega"), askDoctor: true, tags: { conditions: ["high_cholesterol", "heart_disease"] } },
  { id: "magnesium", name: "Magnesium glycinate", brand: "Nutrabay", category: "supplement", priceInr: 699, rating: 4.2, image: null, affiliateUrl: AFF("magnesium"), askDoctor: true, tags: { sleep: true } },
  // devices
  { id: "glucometer", name: "Glucometer with 50 strips", brand: "Accu-Chek", category: "device", priceInr: 1299, rating: 4.5, image: null, affiliateUrl: AFF("glucometer"), tags: { conditions: ["diabetes_t1", "diabetes_t2", "prediabetes", "pcos"] } },
  { id: "bpmonitor", name: "Upper-arm BP monitor", brand: "Omron", category: "device", priceInr: 2199, rating: 4.5, image: null, affiliateUrl: AFF("bpmonitor"), tags: { conditions: ["hypertension", "heart_disease", "kidney_disease"] } },
  { id: "scale", name: "Smart body-fat scale", brand: "HealthSense", category: "device", priceInr: 1499, rating: 4.1, image: null, affiliateUrl: AFF("scale"), tags: { goals: ["lose", "recomp"], shapes: ["Apple"] } },
  { id: "tape", name: "Body measuring tape", brand: "Gizga", category: "device", priceInr: 199, rating: 4.3, image: null, affiliateUrl: AFF("tape"), tags: { goals: ["lose", "recomp", "build"] } },
  { id: "oximeter", name: "Pulse oximeter", brand: "Dr Trust", category: "device", priceInr: 999, rating: 4.2, image: null, affiliateUrl: AFF("oximeter"), tags: { conditions: ["asthma", "heart_disease"] } },
  // skin
  { id: "spf", name: "Sunscreen SPF 50, gel", brand: "Re'equil", category: "skin", priceInr: 545, rating: 4.4, image: null, affiliateUrl: AFF("spf"), tags: { face: ["pigmentation", "dullness", "fine_lines", "redness"], skinTypes: ["oily", "combination", "normal", "dry"] } },
  { id: "salicylic", name: "2% salicylic acid face wash", brand: "Minimalist", category: "skin", priceInr: 299, rating: 4.2, image: null, affiliateUrl: AFF("salicylic"), tags: { face: ["acne", "oiliness"], skinTypes: ["oily", "combination"] } },
  { id: "niacinamide", name: "Niacinamide 10% serum", brand: "Minimalist", category: "skin", priceInr: 599, rating: 4.2, image: null, affiliateUrl: AFF("niacinamide"), tags: { face: ["acne", "pigmentation", "oiliness", "redness"] } },
  { id: "ceramide", name: "Ceramide moisturiser", brand: "CeraVe", category: "skin", priceInr: 1099, rating: 4.6, image: null, affiliateUrl: AFF("ceramide"), tags: { face: ["dryness", "redness", "fine_lines"], skinTypes: ["dry", "normal"] } },
  { id: "eyegel", name: "Caffeine under-eye gel", brand: "mCaffeine", category: "skin", priceInr: 449, rating: 4.0, image: null, affiliateUrl: AFF("eyegel"), tags: { face: ["dark_circles", "puffiness"] } },
  { id: "vitc", name: "Vitamin C serum", brand: "Deconstruct", category: "skin", priceInr: 699, rating: 4.1, image: null, affiliateUrl: AFF("vitc"), tags: { face: ["dullness", "pigmentation"] } },
  // food
  { id: "oats", name: "Rolled oats 1 kg", brand: "True Elements", category: "food", priceInr: 299, rating: 4.4, image: null, affiliateUrl: AFF("oats"), tags: { goals: ["lose", "build"], conditions: ["high_cholesterol", "diabetes_t2", "prediabetes"] } },
  { id: "millet", name: "Millet mix (ragi, jowar, bajra)", brand: "Slurrp Farm", category: "food", priceInr: 349, rating: 4.2, image: null, affiliateUrl: AFF("millet"), tags: { conditions: ["diabetes_t1", "diabetes_t2", "prediabetes", "pcos"] } },
  { id: "pb", name: "Peanut butter, no added sugar", brand: "Pintola", category: "food", priceInr: 399, rating: 4.4, image: null, affiliateUrl: AFF("pb"), tags: { goals: ["build"] } },
  { id: "chana", name: "Roasted chana, unsalted", brand: "Tata Sampann", category: "food", priceInr: 149, rating: 4.3, image: null, affiliateUrl: AFF("chana"), tags: { goals: ["lose", "recomp"], conditions: ["diabetes_t2", "hypertension"] } },
];

/** Placeholder for the partner API. Returns the built-in catalogue for now. */
export async function fetchCatalog(): Promise<Product[]> {
  return CATALOG;
}

export interface ShopContext {
  plan: Plan | null;
  face: FaceScan | null;
  health: HealthProfile | null;
  headForwardDeg?: number;
  sleepHours?: number;
}

const FACE_WORD: Record<FaceConcernKey, string> = {
  acne: "breakouts", dark_circles: "dark circles", puffiness: "puffy eyes", redness: "redness", pigmentation: "uneven tone",
  dullness: "dull skin", oiliness: "oily skin", dryness: "dry skin", fine_lines: "fine lines",
};

/** Scores every product against what the scans found and explains the top match. */
export function recommend(products: Product[], ctx: ShopContext): Recommendation[] {
  const conditions = new Map((ctx.health?.conditions ?? []).map((c) => [c.key, c.label]));
  const faceConcerns = new Map((ctx.face?.concerns ?? []).map((c) => [c.key, c.severity]));
  const goalWord = { lose: "your fat-loss goal", build: "building muscle", recomp: "your recomposition plan" };
  const allergies = (ctx.health?.allergies ?? []).map((a) => a.toLowerCase());

  const out: Recommendation[] = [];
  for (const p of products) {
    if (allergies.some((a) => p.name.toLowerCase().includes(a))) continue;
    // Kidney disease: no protein powder.
    if (p.id === "whey" && conditions.has("kidney_disease")) continue;
    let score = 0;
    let reason = "";
    const bump = (pts: number, why: string) => {
      if (pts > score) reason = why;
      score += pts;
    };
    for (const c of p.tags.conditions ?? []) if (conditions.has(c)) bump(10, `For ${conditions.get(c)!.toLowerCase()}, from your health records`);
    for (const f of p.tags.face ?? []) {
      const sev = faceConcerns.get(f);
      if (sev) bump(4 + sev * 2, `Your face scan showed ${FACE_WORD[f]}`);
    }
    if (ctx.face && p.tags.skinTypes?.includes(ctx.face.skinType) && p.category === "skin") score += 1;
    if (ctx.plan?.shape && p.tags.shapes?.includes(ctx.plan.shape.name)) bump(5, `Suits a ${ctx.plan.shape.name.toLowerCase()} frame: ${ctx.plan.shape.focus.toLowerCase()}`);
    if (ctx.plan && p.tags.goals?.includes(ctx.plan.goal)) bump(3, `Supports ${goalWord[ctx.plan.goal]}`);
    if (p.tags.posture && (ctx.headForwardDeg ?? 0) > 12) bump(6, `Your scan found your head ${Math.round(ctx.headForwardDeg!)}° forward`);
    if (p.tags.sleep && (ctx.sleepHours ?? 8) < 6.5) bump(4, `You've been sleeping ${ctx.sleepHours} h`);
    if (score > 0) out.push({ product: p, reason, score: score + p.rating / 10 });
  }
  return out.sort((a, b) => b.score - a.score);
}

export const inr = (n: number) => `₹${n.toLocaleString("en-IN")}`;
