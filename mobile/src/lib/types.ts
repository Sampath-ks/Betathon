export type SystemKey = "mind" | "heart" | "energy" | "metabolism" | "muscles" | "recovery";
export const SYSTEM_KEYS: SystemKey[] = ["mind", "heart", "energy", "metabolism", "muscles", "recovery"];

export type Goal = "lose_fat" | "build_muscle" | "more_energy" | "better_sleep";
export type Sex = "male" | "female" | "other";

export interface Profile {
  name: string;
  age: number;
  heightCm: number;
  weightKg: number;
  sex: Sex;
  /** No longer asked in onboarding; kept so profiles saved earlier still load. Undefined = maintenance targets. */
  goal?: Goal;
  /** Usual sleep schedule from onboarding, clock hours (23.5 = 11:30pm, 0.5 = 12:30am). */
  bedtime?: number;
  wakeTime?: number;
}

export interface Nutrients {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sugar: number;
  sodium: number; // mg
  iron: number; // mg
  calcium: number; // mg
  potassium: number; // mg
  vitA: number; // mcg
  vitC: number; // mg
  vitD: number; // mcg
  vitB12: number; // mcg
}

export interface FoodItem extends Nutrients {
  name: string;
  portion: string;
  grams: number;
}

export type Glycemic = "spike" | "steady" | "low";

export interface Meal {
  id: string;
  time: string; // ISO
  name: string;
  items: FoodItem[];
  score: number;
  glycemic: Glycemic;
  impact: string;
  tips: string[];
  source: "photo" | "barcode" | "manual" | "order";
}

export type Source = "measured" | "inferred" | "asked";

export type PlaceKind = "gym" | "food" | "work" | "home" | "park" | "other";

export interface PlaceVisit {
  id: string;
  kind: PlaceKind;
  name: string;
  start: string; // ISO
  minutes: number;
  confirmed?: boolean;
}

export interface AppUsage {
  name: string;
  minutes: number;
  category: "social" | "video" | "work" | "games" | "other";
}

export interface DayLog {
  date: string; // YYYY-MM-DD
  steps: number;
  sleepHours: number;
  bedtime: number; // hours since 18:00 of previous day expressed as clock hour, e.g. 23.5 or 25.25 (=1:15am)
  wakeTime: number; // clock hour, e.g. 7.0
  sleepSource: Source;
  screenMin: number;
  lateScreenMin: number; // after 11pm
  apps: AppUsage[];
  workoutMin: number;
  focusMin: number;
  distractions: number;
  meals: Meal[];
  water: number; // glasses
  mood: number; // 1..5, 0 = unknown
  heartRate: number; // bpm, 0 = unknown
  reactionMs: number; // 0 = unknown
  places: PlaceVisit[];
  /** Minutes the motion sensor saw the phone being carried while moving (app open). */
  activeMin?: number;
  /** Last night, read from the phone usage log (development build only). */
  night?: NightReport;
}

/** How an app counts at night: wasting = scrolling/streaming, urgent = calls/emergency (never penalised). */
export type AppKind = "wasting" | "urgent" | "chat" | "neutral";

export interface SessionApp {
  label: string;
  pkg: string;
  minutes: number;
  kind: AppKind;
}

export interface NightSession {
  start: string; // ISO
  minutes: number;
  apps: SessionApp[];
  verdict: "urgent" | "wasting" | "awake" | "brief";
}

export interface NightReport {
  asleep: string; // ISO
  woke: string; // ISO
  asleepMin: number;
  sessions: NightSession[];
  wastedMin: number;
  urgent: boolean;
}

/** Frames pulled from a 360-degree body video, for the spin viewer. */
export interface SpinCapture {
  date: string;
  frames: string[]; // file URIs, in turn order
}

export interface SystemScore {
  score: number;
  reasons: Reason[];
}

export interface Reason {
  text: string;
  delta: number;
  habit: string; // grouping key for the habit receipt
}

export type Systems = Record<SystemKey, SystemScore>;

export interface Sprite {
  w: number;
  h: number;
  palette: string[];
  /** Row-major palette indexes, -1 = transparent. */
  pixels: number[];
  /** Row indexes of body landmarks inside the sprite. */
  anchors: { headEnd: number; shoulder: number; waist: number; hip: number };
}

export interface BodyMetrics {
  shoulderHipRatio: number;
  waistHeightRatio: number;
  symmetry: number; // 0..100
  postureScore: number; // 0..100
  headForwardDeg: number;
  shoulderTiltDeg: number;
  bodyShape: string;
  legTorsoRatio: number;
}

export interface BodyScan {
  date: string; // ISO
  metrics: BodyMetrics;
  sprite: Sprite;
  landmarks?: { x: number; y: number }[];
  photoUri?: string;
}

export interface TimelineEntry {
  id: string;
  hour: number;
  icon: string;
  title: string;
  detail: string;
  source: Source;
}

export interface PendingQuestion {
  id: string;
  kind: "sleep" | "place" | "meal";
  text: string;
  payload: Record<string, unknown>;
}

export interface Experiment {
  id: string;
  title: string;
  startDate: string;
  days: number;
  baseline: number;
}

export interface Settings {
  serverUrl: string;
  sources: Record<"steps" | "location" | "sleep" | "camera" | "ai", boolean>;
}

/** One mental-health check-in: a mood, what's behind it, and optional journal lines. */
export interface JournalEntry {
  id: string;
  at: string; // ISO time
  mood: 1 | 2 | 3 | 4 | 5;
  tags: string[];
  good?: string[]; // "three good things"
  note?: string;
}

/** Best scores for the brain games, keyed by game id. */
export type BrainScores = Record<string, { best: number; last: number; plays: number; at: string }>;

/** Conditions the plan knows how to adapt to. */
export type ConditionKey =
  | "diabetes_t1" | "diabetes_t2" | "prediabetes" | "hypertension" | "high_cholesterol" | "hypothyroid"
  | "hyperthyroid" | "pcos" | "asthma" | "heart_disease" | "kidney_disease" | "fatty_liver" | "anemia"
  | "low_vitamin_d" | "low_b12" | "arthritis" | "other";

export interface Condition {
  key: ConditionKey;
  label: string;
  evidence?: string;
  source: "document" | "manual";
}

export interface LabValue {
  name: string;
  value: string;
  unit: string;
  flag: "high" | "low" | "normal";
}

export interface MedicalDoc {
  id: string;
  date: string; // ISO
  uri?: string;
  summary: string;
}

/** Everything the user's documents (or the user) told us about their health. */
export interface HealthProfile {
  conditions: Condition[];
  labs: LabValue[];
  medications: string[];
  allergies: string[];
  restrictions: string[];
  docs: MedicalDoc[];
  updatedAt: string;
}

export type FaceConcernKey =
  | "acne" | "dark_circles" | "puffiness" | "redness" | "pigmentation" | "dullness" | "oiliness" | "dryness" | "fine_lines";

export interface FaceScan {
  date: string;
  photoUri?: string;
  skinType: "oily" | "dry" | "combination" | "normal";
  hydration: "low" | "ok" | "good";
  concerns: { key: FaceConcernKey; severity: 1 | 2 | 3; note: string }[];
  fatigue: number; // 0..100
  summary: string;
  tips: string[];
  /** What the AI linked from the face to the user's habits. */
  habits?: { habit: string; seen: string; fix: string }[];
}
