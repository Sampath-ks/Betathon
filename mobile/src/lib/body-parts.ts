/**
 * What the 3D body knows about each part: what it does, facts from standard physiology
 * references, what keeps it well (movement, food, habits), what hurts it, and how the
 * user's last 7 days are treating it right now.
 */
import { dayNutrients } from "./engine";
import type { DayLog, HealthProfile, SystemKey } from "./types";

export type BodyLayer = "skin" | "muscle" | "organs" | "skeleton";
export const LAYERS: BodyLayer[] = ["skin", "muscle", "organs", "skeleton"];
export const LAYER_LABEL: Record<BodyLayer, string> = { skin: "Body", muscle: "Muscle", organs: "Organs", skeleton: "Skeleton" };

/** Last 7 days of habits, averaged. */
export interface BodyCtx {
  days: number;
  sleep: number;
  steps: number;
  workoutsWk: number;
  sugar: number;
  protein: number;
  fiber: number;
  sodium: number;
  calcium: number;
  vitD: number;
  water: number;
  screenH: number;
  lateScreenMin: number;
  lateMeals: number;
  conditions: string[];
}

export function bodyCtx(history: DayLog[], health: HealthProfile | null): BodyCtx {
  const recent = history.slice(-7);
  const n = recent.length || 1;
  const avg = (f: (d: DayLog) => number) => recent.reduce((s, d) => s + f(d), 0) / n;
  const nut = recent.map(dayNutrients);
  const navg = (k: keyof ReturnType<typeof dayNutrients>) => nut.reduce((s, x) => s + (x[k] || 0), 0) / n;
  const withMeals = recent.filter((d) => d.meals.length).length || 1;
  return {
    days: recent.length,
    sleep: avg((d) => d.sleepHours || 0),
    steps: avg((d) => d.steps),
    workoutsWk: recent.filter((d) => d.workoutMin > 0).length * (7 / n),
    sugar: navg("sugar") * (n / withMeals),
    protein: navg("protein") * (n / withMeals),
    fiber: navg("fiber") * (n / withMeals),
    sodium: navg("sodium") * (n / withMeals),
    calcium: navg("calcium") * (n / withMeals),
    vitD: navg("vitD") * (n / withMeals),
    water: avg((d) => d.water),
    screenH: avg((d) => d.screenMin / 60),
    lateScreenMin: avg((d) => d.lateScreenMin),
    lateMeals: recent.reduce((s, d) => s + d.meals.filter((m) => new Date(m.time).getHours() >= 22).length, 0),
    conditions: health?.conditions.map((c) => c.key) ?? [],
  };
}

export interface Reason { good: boolean; text: string }
export type Mood = "happy" | "okay" | "strained";

export interface BodyPart {
  id: string;
  layer: BodyLayer;
  name: string;
  /** Anatomical / other name. */
  aka?: string;
  does: string;
  facts: string[];
  move: string[];
  eat: string[];
  habits: string[];
  hurts: string[];
  /** Which "Talk to your body" voice answers for it. */
  system: SystemKey;
  check: (c: BodyCtx) => (Reason | null)[];
}

// ---- Shared checks --------------------------------------------------------------------------
const r = (good: boolean, text: string): Reason => ({ good, text });
const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${Math.round(n)}`);
const has = (c: BodyCtx, ...keys: string[]) => keys.some((x) => c.conditions.includes(x));

const sleepCheck = (c: BodyCtx) =>
  !c.sleep ? null : c.sleep >= 7 ? r(true, `${c.sleep.toFixed(1)} h sleep a night`) : c.sleep < 6.5 ? r(false, `only ${c.sleep.toFixed(1)} h sleep a night`) : null;
const stepsCheck = (c: BodyCtx) =>
  c.steps >= 7000 ? r(true, `${k(c.steps)} steps a day`) : c.steps < 4000 && c.days ? r(false, `${k(c.steps)} steps a day, mostly sitting`) : null;
const workoutCheck = (c: BodyCtx) =>
  c.workoutsWk >= 3 ? r(true, `${Math.round(c.workoutsWk)} workouts a week`) : c.days ? r(false, `${Math.round(c.workoutsWk)} workouts a week`) : null;
const sugarCheck = (c: BodyCtx) =>
  c.sugar > 50 ? r(false, `${Math.round(c.sugar)} g sugar a day`) : c.sugar > 0 && c.sugar <= 25 ? r(true, `sugar kept to ${Math.round(c.sugar)} g a day`) : null;
const saltCheck = (c: BodyCtx) =>
  c.sodium > 2300 ? r(false, `${k(c.sodium)} mg sodium a day (limit 2,000)`) : c.sodium > 0 && c.sodium <= 2000 ? r(true, "salt within the limit") : null;
const waterCheck = (c: BodyCtx) =>
  c.water >= 8 ? r(true, `${Math.round(c.water)} glasses of water a day`) : c.water > 0 && c.water < 5 ? r(false, `only ${Math.round(c.water)} glasses of water a day`) : null;
const fibreCheck = (c: BodyCtx) =>
  c.fiber >= 25 ? r(true, `${Math.round(c.fiber)} g fibre a day`) : c.fiber > 0 && c.fiber < 15 ? r(false, `only ${Math.round(c.fiber)} g fibre a day (aim 25-30)`) : null;
const proteinCheck = (c: BodyCtx) =>
  c.protein >= 60 ? r(true, `${Math.round(c.protein)} g protein a day`) : c.protein > 0 && c.protein < 45 ? r(false, `only ${Math.round(c.protein)} g protein a day`) : null;
const screenCheck = (c: BodyCtx) =>
  c.screenH > 5 ? r(false, `${c.screenH.toFixed(1)} h a day looking down at a screen`) : c.screenH > 0 && c.screenH <= 3 ? r(true, `screen time kept to ${c.screenH.toFixed(1)} h`) : null;
const lateScreenCheck = (c: BodyCtx) =>
  c.lateScreenMin > 30 ? r(false, `${Math.round(c.lateScreenMin)} min on screens after 11 pm`) : null;
const calciumCheck = (c: BodyCtx) =>
  c.calcium >= 900 ? r(true, `${k(c.calcium)} mg calcium a day`) : c.calcium > 0 && c.calcium < 600 ? r(false, `only ${Math.round(c.calcium)} mg calcium a day (aim 1,000)`) : null;

const STRENGTH_HABITS = ["2-3 strength sessions a week, 48 h rest between hard sessions", "7-9 h sleep, when muscle is repaired"];
const STRENGTH_HURTS = ["Long sitting", "Too little protein", "Short sleep"];
const MUSCLE_EAT = ["Protein at every meal: dal, paneer, eggs, curd, chicken, fish, soya", "1.2-1.6 g protein per kg if you train"];
const BONE_EAT = ["Calcium: milk, curd, paneer, ragi, sesame, leafy greens", "Vitamin D: 15-20 min of sunlight, eggs, fish", "Protein"];
const BONE_MOVE = ["Weight-bearing exercise: brisk walking, stairs, jogging", "Strength training", "Balance work"];
const BONE_HURTS = ["Smoking", "Heavy drinking", "Long inactivity", "Low calcium and vitamin D"];

const muscle = (p: Omit<BodyPart, "layer" | "system" | "habits" | "hurts" | "eat" | "check"> & Partial<BodyPart>): BodyPart => ({
  layer: "muscle", system: "muscles", eat: MUSCLE_EAT, habits: STRENGTH_HABITS, hurts: STRENGTH_HURTS,
  check: (c) => [workoutCheck(c), proteinCheck(c), stepsCheck(c)], ...p,
});
const bone = (p: Omit<BodyPart, "layer" | "system" | "eat" | "move" | "hurts" | "check" | "habits"> & Partial<BodyPart>): BodyPart => ({
  layer: "skeleton", system: "muscles", eat: BONE_EAT, move: BONE_MOVE, hurts: BONE_HURTS,
  habits: ["Get daylight outdoors", "Stay a healthy weight"],
  check: (c) => [calciumCheck(c), stepsCheck(c), workoutCheck(c)], ...p,
});

export const PARTS: BodyPart[] = [
  // ---- Skin ------------------------------------------------------------------------------
  {
    id: "skin", layer: "skin", name: "Skin", aka: "Integumentary system", system: "recovery",
    does: "Your largest organ. It keeps water in and germs out, controls temperature through sweat, makes vitamin D from sunlight and senses touch.",
    facts: ["About 1.8 m² and roughly 15% of body weight in an adult", "The outer layer replaces itself about every 4 weeks"],
    move: ["Regular exercise improves blood flow to the skin"],
    eat: ["Vitamin C: amla, guava, citrus", "Protein and zinc for repair", "Healthy fats: nuts, seeds, fish"],
    habits: ["7-9 h sleep", "Sunscreen SPF 30+ outdoors", "Plenty of water"],
    hurts: ["Sun without protection", "Smoking", "High sugar", "Short sleep"],
    check: (c) => [sleepCheck(c), waterCheck(c), sugarCheck(c)],
  },

  // ---- Muscles ---------------------------------------------------------------------------
  muscle({
    id: "neck", name: "Neck muscles", aka: "Sternocleidomastoid", does: "Turns and tilts your head and holds it up.",
    facts: ["Bending your head 60° to look at a phone loads the neck with about 27 kg", "Your head weighs about 5 kg"],
    move: ["Chin tucks", "Neck side stretches", "Raise your phone to eye level"],
    habits: ["A posture break every 30 min", "Screen at eye level"],
    hurts: ["Looking down at a phone for hours", "Sleeping on a high pillow"],
    check: (c) => [screenCheck(c), stepsCheck(c)],
  }),
  muscle({
    id: "trapezius", name: "Trapezius", aka: "Traps", does: "Lifts, pulls back and steadies your shoulder blades. It also holds your neck up.",
    facts: ["One of the main muscles that tightens up with stress and tech neck"],
    move: ["Shrugs", "Face pulls", "Rows", "Shoulder rolls"],
    check: (c) => [screenCheck(c), workoutCheck(c)],
  }),
  muscle({
    id: "deltoid", name: "Deltoid", aka: "Shoulder", does: "Raises your arm forward, to the side and back. It has three heads.",
    facts: ["Lets the shoulder move through the widest range of any joint"],
    move: ["Overhead press", "Lateral raises", "Push-ups"],
  }),
  muscle({
    id: "pectoralis", name: "Pectoralis major", aka: "Chest", does: "Pushes your arms forward and across your body.",
    facts: ["Fan-shaped, running from the collarbone and breastbone to the upper arm"],
    move: ["Push-ups", "Bench or floor press", "Chest dips"],
  }),
  muscle({
    id: "biceps", name: "Biceps brachii", aka: "Biceps", does: "Bends your elbow and turns your palm up.",
    facts: ["Has two heads, both starting at the shoulder blade", "BodyVerse workout tracking counts your curls"],
    move: ["Curls", "Chin-ups", "Rows"],
  }),
  muscle({
    id: "triceps", name: "Triceps brachii", aka: "Triceps", does: "Straightens your elbow.",
    facts: ["Makes up about two-thirds of your upper arm's muscle"],
    move: ["Push-ups", "Dips", "Overhead extensions"],
  }),
  muscle({
    id: "forearm", name: "Forearm muscles", aka: "Flexors and extensors", does: "Control your grip, wrist and fingers.",
    facts: ["Grip strength is linked to longer life in large population studies"],
    move: ["Dead hangs", "Farmer's carries", "Wrist curls"],
    hurts: ["Typing and scrolling for hours without breaks", "Long sitting"],
  }),
  muscle({
    id: "abs", name: "Rectus abdominis", aka: "Abs", does: "Bends your trunk forward, braces your spine and protects the organs inside.",
    facts: ["The 'six-pack' look comes from tendon bands; it shows only at low body fat"],
    move: ["Planks", "Dead bugs", "Leg raises", "Brisk walking to burn belly fat"],
    eat: ["Protein", "Less added sugar, which adds belly fat", "Fibre to stay full"],
    check: (c) => [workoutCheck(c), sugarCheck(c), stepsCheck(c)],
  }),
  muscle({
    id: "obliques", name: "Obliques", aka: "Side abs", does: "Twist and bend your trunk sideways and keep you steady.",
    facts: ["Two layers, external and internal, whose fibres cross like an X"],
    move: ["Side planks", "Russian twists", "Suitcase carries"],
  }),
  muscle({
    id: "lats", name: "Latissimus dorsi", aka: "Lats", does: "Pulls your arms down and back; the widest muscle in your back.",
    facts: ["The broadest muscle of the upper body"],
    move: ["Pull-ups", "Rows", "Lat pulldowns"],
  }),
  muscle({
    id: "glutes", name: "Gluteus maximus", aka: "Glutes", does: "Straightens your hips: standing up, climbing, running.",
    facts: ["The largest muscle in the body", "Long sitting switches them off and puts strain on the lower back"],
    move: ["Squats", "Glute bridges", "Stairs", "Lunges"],
    check: (c) => [stepsCheck(c), workoutCheck(c), screenCheck(c)],
  }),
  muscle({
    id: "quadriceps", name: "Quadriceps", aka: "Front thigh", does: "Four muscles that straighten your knee: walking, stairs, getting up from a chair.",
    facts: ["Among the strongest muscles in the body", "Strong quads protect the knees"],
    move: ["Squats", "Lunges", "Stairs", "Cycling"],
  }),
  muscle({
    id: "hamstrings", name: "Hamstrings", aka: "Back thigh", does: "Three muscles that bend your knee and extend your hip.",
    facts: ["Go tight with long sitting, pulling on the lower back"],
    move: ["Romanian deadlifts", "Glute bridges", "Hamstring stretches"],
  }),
  muscle({
    id: "calves", name: "Calves", aka: "Gastrocnemius, soleus", does: "Push you off the ground with every step.",
    facts: ["Called the 'second heart': squeezing them pumps blood from your legs back up to the heart"],
    move: ["Walking", "Calf raises", "Skipping", "Stairs"],
    habits: ["Walk a few minutes every hour", "7-9 h sleep"],
    check: (c) => [stepsCheck(c), workoutCheck(c)],
  }),

  // ---- Organs ----------------------------------------------------------------------------
  {
    id: "brain", layer: "organs", name: "Brain", system: "mind",
    does: "Runs everything: thought, memory, mood, movement, hormones and sleep.",
    facts: ["About 86 billion neurons", "About 2% of body weight but about 20% of your energy", "Clears its waste mostly during deep sleep"],
    move: ["Aerobic exercise grows the memory centre (hippocampus)", "Walking outdoors", "Dance or sport that needs coordination"],
    eat: ["Omega-3: fish, walnuts, flax", "Berries and leafy greens", "Eggs (choline)", "Steady energy instead of sugar spikes"],
    habits: ["7-9 h sleep at a regular time", "No screens 1 h before bed", "Learning new skills, brain games", "Time with people"],
    hurts: ["Short sleep", "Late-night scrolling", "Chronic stress", "Alcohol", "Sugar spikes and crashes"],
    check: (c) => [sleepCheck(c), lateScreenCheck(c), stepsCheck(c), sugarCheck(c)],
  },
  {
    id: "thyroid", layer: "organs", name: "Thyroid", system: "energy",
    does: "A butterfly-shaped gland in the neck whose hormones set how fast every cell burns energy.",
    facts: ["Weighs about 20 g", "Needs iodine to make its hormones"],
    move: ["Regular exercise supports metabolism"],
    eat: ["Iodised salt in small amounts", "Selenium: eggs, fish, sunflower seeds", "Zinc: legumes, nuts"],
    habits: ["Take thyroid medicine on an empty stomach if prescribed", "Check TSH yearly if you are tired or gaining weight"],
    hurts: ["Iodine deficiency", "Extreme diets", "Chronic stress"],
    check: (c) => [has(c, "hypothyroid", "hyperthyroid") ? r(false, "thyroid condition on your health record") : null, sleepCheck(c)],
  },
  {
    id: "lungs", layer: "organs", name: "Lungs", system: "heart",
    does: "Take in oxygen and remove carbon dioxide with every breath.",
    facts: ["About 20,000 breaths a day", "Their air sacs have a surface area of about 70 m²", "The left lung is smaller to make room for the heart"],
    move: ["Cardio that makes you breathe hard: brisk walking, running, cycling, swimming", "Deep belly breathing", "Singing"],
    eat: ["Fruit and vegetables (antioxidants)", "Omega-3 fats"],
    habits: ["Never smoke or vape", "Avoid smoky and polluted air; mask on bad AQI days", "Breathe through your nose"],
    hurts: ["Smoking and vaping", "Air pollution", "No exercise"],
    check: (c) => [has(c, "asthma") ? r(false, "asthma on your health record") : null, stepsCheck(c), workoutCheck(c)],
  },
  {
    id: "heart", layer: "organs", name: "Heart", system: "heart",
    does: "A muscular pump that pushes blood through about 100,000 km of blood vessels.",
    facts: ["Beats about 100,000 times a day", "Pumps about 7,000 litres of blood a day", "About the size of your fist, around 300 g"],
    move: ["150 min of cardio a week: brisk walking, cycling, swimming, dancing", "2 strength sessions a week", "Take the stairs"],
    eat: ["Oats, dal, beans", "Nuts and seeds", "Fish or flax (omega-3)", "Leafy greens and fruit", "Less salt: under 5 g a day"],
    habits: ["7-9 h sleep", "Don't smoke", "Manage stress: walks, breathing", "Check BP yearly"],
    hurts: ["Smoking", "Too much salt", "Sitting all day", "Short sleep", "Sugary drinks", "Chronic stress"],
    check: (c) => [has(c, "hypertension", "heart_disease", "high_cholesterol") ? r(false, "heart or BP risk on your health record") : null, stepsCheck(c), workoutCheck(c), sleepCheck(c), saltCheck(c)],
  },
  {
    id: "vessels", layer: "organs", name: "Aorta and arteries", aka: "Blood vessels", system: "heart",
    does: "The aorta carries blood from the heart to the whole body; the arteries branch from it.",
    facts: ["The aorta is about 2.5 cm wide, the largest artery", "Laid end to end, an adult's blood vessels would wrap around the Earth more than twice"],
    move: ["Cardio keeps arteries flexible", "Walking after meals"],
    eat: ["Potassium: banana, coconut water, potatoes, greens", "Less salt", "Less fried food and trans fat"],
    habits: ["Check BP and cholesterol", "Don't smoke"],
    hurts: ["High BP", "Smoking", "High LDL cholesterol", "Too much salt"],
    check: (c) => [has(c, "hypertension", "high_cholesterol") ? r(false, "BP or cholesterol on your health record") : null, saltCheck(c), stepsCheck(c)],
  },
  {
    id: "liver", layer: "organs", name: "Liver", system: "metabolism",
    does: "Cleans the blood, makes bile to digest fat, stores sugar as glycogen and breaks down alcohol and medicines.",
    facts: ["The largest internal organ, about 1.5 kg", "Can regrow from as little as a quarter of its tissue"],
    move: ["Cardio and strength both reduce liver fat", "Brisk walks"],
    eat: ["Coffee in moderation (lower liver disease risk)", "Fibre: vegetables, whole grains", "Less sugar and sweet drinks, which turn into liver fat"],
    habits: ["Little or no alcohol", "Lose weight slowly if overweight", "Don't take painkillers beyond the label dose"],
    hurts: ["Alcohol", "Sugary drinks and sweets", "Excess weight around the belly", "Too much paracetamol"],
    check: (c) => [has(c, "fatty_liver") ? r(false, "fatty liver on your health record") : null, sugarCheck(c), workoutCheck(c)],
  },
  {
    id: "gallbladder", layer: "organs", name: "Gallbladder", system: "metabolism",
    does: "Stores bile from the liver and squeezes it into the gut when you eat fat.",
    facts: ["Holds about 50 ml of bile", "You can live without it"],
    move: ["Regular activity lowers gallstone risk"],
    eat: ["Fibre", "Regular meals; skipping meals and crash diets raise gallstone risk", "Healthy fats in moderation"],
    habits: ["Lose weight gradually, not quickly"],
    hurts: ["Crash dieting", "Very fatty meals", "Skipping meals"],
    check: (c) => [fibreCheck(c)],
  },
  {
    id: "stomach", layer: "organs", name: "Stomach", system: "energy",
    does: "Churns food with acid and enzymes into a paste before it moves to the intestine.",
    facts: ["Its acid has a pH of about 1.5-3.5", "Its lining renews every few days", "Can stretch to hold over a litre"],
    move: ["A 10-minute walk after meals helps digestion"],
    eat: ["Smaller portions, eaten slowly", "Curd and other fermented foods", "Less fried and very spicy food if you get acidity"],
    habits: ["Finish dinner 2-3 h before bed", "Regular meal times"],
    hurts: ["Late, heavy dinners", "Alcohol", "Smoking", "Overusing painkillers"],
    check: (c) => [c.lateMeals > 1 ? r(false, `${c.lateMeals} meals after 10 pm this week`) : c.days ? r(true, "dinners finished early") : null, stepsCheck(c)],
  },
  {
    id: "spleen", layer: "organs", name: "Spleen", system: "recovery",
    does: "Filters the blood, removes old red blood cells and fights infection.",
    facts: ["About the size of a fist, around 150 g", "Stores a reserve of white blood cells and platelets"],
    move: ["Moderate exercise supports immunity"],
    eat: ["Iron and vitamin C for healthy blood", "A varied, colourful diet"],
    habits: ["7-9 h sleep, when immunity recharges", "Keep vaccinations up to date"],
    hurts: ["Contact sports injuries when it is enlarged", "Short sleep"],
    check: (c) => [sleepCheck(c)],
  },
  {
    id: "pancreas", layer: "organs", name: "Pancreas", system: "metabolism",
    does: "Makes insulin to control blood sugar and digestive juice to break down food.",
    facts: ["Makes about 1-1.5 litres of digestive juice a day", "Its insulin-making cells sit in about a million tiny islets"],
    move: ["A 10-15 minute walk after meals lowers the sugar spike", "Strength training improves insulin sensitivity"],
    eat: ["Fibre and whole grains", "Protein with carbs", "Less added sugar and white rice or maida"],
    habits: ["7-9 h sleep (short sleep worsens insulin resistance)", "Check fasting sugar or HbA1c yearly"],
    hurts: ["Sugary drinks", "Refined carbs", "Heavy drinking", "Inactivity"],
    check: (c) => [has(c, "diabetes_t1", "diabetes_t2", "prediabetes", "pcos") ? r(false, "blood sugar condition on your health record") : null, sugarCheck(c), stepsCheck(c), fibreCheck(c)],
  },
  {
    id: "kidneys", layer: "organs", name: "Kidneys", system: "recovery",
    does: "Filter waste from the blood into urine and balance water, salt and blood pressure.",
    facts: ["Filter about 180 litres of fluid a day", "Each has about a million filters (nephrons)", "The left kidney sits slightly higher"],
    move: ["Regular exercise helps control BP, which protects the kidneys"],
    eat: ["Water through the day", "Less salt and processed food", "Fruit and vegetables"],
    habits: ["Don't overuse painkillers like ibuprofen", "Control BP and sugar"],
    hurts: ["Dehydration", "Too much salt", "High BP and sugar", "Overusing painkillers"],
    check: (c) => [has(c, "kidney_disease", "hypertension") ? r(false, "kidney or BP issue on your health record") : null, waterCheck(c), saltCheck(c)],
  },
  {
    id: "gut", layer: "organs", name: "Intestines", aka: "Small and large intestine", system: "energy",
    does: "The small intestine absorbs nutrients; the large one absorbs water and hosts your gut bacteria.",
    facts: ["The small intestine is about 6 m long", "Home to trillions of bacteria that help digestion and immunity"],
    move: ["Daily walking keeps the gut moving"],
    eat: ["25-30 g fibre a day: fruit, vegetables, dal, millets", "Curd, buttermilk, idli and dosa (fermented)", "30 different plants a week", "Water"],
    habits: ["Regular meal times", "Manage stress (the gut-brain link)"],
    hurts: ["Low fibre", "Ultra-processed food", "Unneeded antibiotics", "Too little water"],
    check: (c) => [fibreCheck(c), waterCheck(c), stepsCheck(c)],
  },
  {
    id: "bladder", layer: "organs", name: "Bladder", system: "recovery",
    does: "Stores urine until you go.",
    facts: ["Holds about 400-600 ml"],
    move: ["Pelvic floor exercises"],
    eat: ["Water through the day", "Less caffeine late in the day"],
    habits: ["Don't hold urine for long", "Pale-yellow urine means you are well hydrated"],
    hurts: ["Dehydration", "Holding it too long"],
    check: (c) => [waterCheck(c)],
  },

  // ---- Skeleton --------------------------------------------------------------------------
  bone({
    id: "skull", name: "Skull", aka: "Cranium and face", does: "Protects the brain and shapes the face.",
    facts: ["Made of 22 bones; only the jaw moves", "Adults have 206 bones in total"],
    habits: ["Wear a helmet on two-wheelers", "Get daylight outdoors"],
  }),
  bone({
    id: "shoulder", name: "Collarbone and shoulder blade", aka: "Clavicle, scapula", does: "Connect your arms to your trunk and let the shoulder move freely.",
    facts: ["The collarbone is one of the most commonly broken bones"],
    habits: ["Rows and face pulls keep the shoulder blades back", "Avoid long hours of hunching"],
    check: (c) => [screenCheck(c), workoutCheck(c)],
  }),
  bone({
    id: "ribs", name: "Ribcage", aka: "Ribs and sternum", does: "Protects the heart and lungs and moves with every breath.",
    facts: ["12 pairs of ribs: 7 true, 3 false and 2 floating"],
  }),
  bone({
    id: "spine", name: "Spine", aka: "Vertebral column", does: "Holds you upright and protects the spinal cord.",
    facts: ["33 vertebrae: 24 movable, plus the fused sacrum and coccyx", "Discs between the vertebrae absorb shock"],
    move: ["Core work: planks, bird dogs", "Walking", "Gentle back stretches, cat-cow"],
    habits: ["Stand up every 30 min", "Screen at eye level", "Lift with your legs"],
    hurts: ["Slouching for hours", "Tech neck", "Long sitting", "Weak core"],
    check: (c) => [screenCheck(c), stepsCheck(c), workoutCheck(c)],
  }),
  bone({ id: "pelvis", name: "Pelvis", aka: "Hip bones", does: "Carries the weight of the upper body to the legs and holds the lower organs.", facts: ["Shaped differently in men and women"] }),
  bone({ id: "armbones", name: "Arm bones", aka: "Humerus, radius, ulna", does: "Levers that your arm muscles pull on.", facts: ["Resistance work like curls and push-ups builds their density"] }),
  bone({ id: "femur", name: "Femur", aka: "Thigh bone", does: "Carries your weight between hip and knee.", facts: ["The longest and strongest bone, about a quarter of your height"] }),
  bone({ id: "shin", name: "Tibia and fibula", aka: "Shin bones", does: "Carry your weight from knee to ankle.", facts: ["The tibia is the second-longest bone"] }),
];

export const PART_BY_ID: Record<string, BodyPart> = Object.fromEntries(PARTS.map((p) => [p.id, p]));

export function partStatus(part: BodyPart, c: BodyCtx): { mood: Mood; reasons: Reason[] } {
  const reasons = part.check(c).filter((x): x is Reason => !!x);
  const score = reasons.reduce((s, x) => s + (x.good ? 1 : -1), 0);
  return { mood: score > 0 ? "happy" : score < 0 ? "strained" : "okay", reasons };
}

export function allMoods(c: BodyCtx): Record<string, Mood> {
  return Object.fromEntries(PARTS.map((p) => [p.id, partStatus(p, c).mood]));
}
