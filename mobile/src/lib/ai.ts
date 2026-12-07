import Constants from "expo-constants";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { boutPayload, offlineActivityInsight, offlineExerciseInsight, sessionPayload } from "./exercise/insights";
import type { ActivityInsight, ExerciseInsight, WorkoutSession } from "./exercise/types";
import { buildMeal } from "./nutrition";
import type { AppUsage, DayLog, FoodItem, Glycemic, Meal, SystemKey, Systems } from "./types";

/** Default server: same machine that serves the Expo bundle, port 8787. */
export function defaultServerUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv;
  const host = Constants.expoConfig?.hostUri?.split(":")[0];
  return host ? `http://${host}:8787` : "http://localhost:8787";
}

async function post<T>(serverUrl: string, path: string, body: unknown, timeoutMs = 60000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${serverUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
    return json as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function pingServer(serverUrl: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(`${serverUrl}/health`, { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Downscale a photo and return it as base64 JPEG (keeps uploads small and fast). */
export async function prepareImage(uri: string, width = 768): Promise<string> {
  const ref = await ImageManipulator.manipulate(uri).resize({ width, height: null }).renderAsync();
  const out = await ref.saveAsync({ base64: true, compress: 0.7, format: SaveFormat.JPEG });
  if (!out.base64) throw new Error("Could not encode image");
  return out.base64;
}

interface FoodResponse {
  mealName: string;
  items: FoodItem[];
  score: number;
  glycemic: Glycemic;
  impact: string;
  tips: string[];
}

export async function analyzeFood(serverUrl: string, base64: string): Promise<Meal> {
  const r = await post<FoodResponse>(serverUrl, "/api/food", { image: base64 });
  if (!r.items?.length) throw new Error("No food found in the photo");
  const meal = buildMeal(r.items, "photo", r.mealName);
  return { ...meal, score: Math.round(r.score), glycemic: r.glycemic, impact: r.impact, tips: r.tips ?? [] };
}

export interface ScreenTimeResult {
  totalMinutes: number;
  lateNightMinutes: number;
  apps: AppUsage[];
}

export function readScreenTime(serverUrl: string, base64: string): Promise<ScreenTimeResult> {
  return post<ScreenTimeResult>(serverUrl, "/api/screentime", { image: base64 });
}

export function dayStory(serverUrl: string, day: DayLog, systems: Systems) {
  const compactSystems = Object.fromEntries(Object.entries(systems).map(([k, v]) => [k, v.score]));
  const compactDay = {
    sleepHours: day.sleepHours, steps: day.steps, workoutMin: day.workoutMin, screenMin: day.screenMin,
    lateScreenMin: day.lateScreenMin, focusMin: day.focusMin, water: day.water, mood: day.mood,
    heartRate: day.heartRate, meals: day.meals.map((m) => `${m.name} (${m.glycemic}, score ${m.score})`),
  };
  return post<{ story: string; insight: string }>(serverUrl, "/api/story", { day: compactDay, systems: compactSystems }, 45000);
}

export async function askOrgan(serverUrl: string, organ: SystemKey, question: string, context: unknown): Promise<string> {
  const r = await post<{ reply: string }>(serverUrl, "/api/chat", { organ, question, context }, 45000);
  return r.reply;
}

/** The coach's notes on one exercise bout; built-in notes if the AI server can't be reached. */
export async function exerciseInsight(serverUrl: string, bout: WorkoutSession, profile?: { age?: number; weightKg?: number; goal?: string }): Promise<ExerciseInsight> {
  try {
    const r = await post<Omit<ExerciseInsight, "source">>(serverUrl, "/api/exercise-insight", boutPayload(bout, profile), 30000);
    if (!r.headline) throw new Error("Empty insight");
    return { ...r, source: "ai" };
  } catch {
    return offlineExerciseInsight(bout);
  }
}

/** The coach's notes on a whole tracking session, with today and the week. */
export async function activityInsight(serverUrl: string, bouts: WorkoutSession[], history: WorkoutSession[]): Promise<ActivityInsight> {
  try {
    const r = await post<Omit<ActivityInsight, "source" | "date">>(serverUrl, "/api/activity-insight", sessionPayload(bouts, history), 40000);
    if (!r.headline) throw new Error("Empty insight");
    return { ...r, source: "ai", date: new Date().toISOString() };
  } catch {
    return offlineActivityInsight(bouts, history);
  }
}
