/**
 * Where you moved today. GPS points are stored per day on the phone only.
 *
 * - All-day tracking: an Android foreground service records a point every ~25 m,
 *   even with the app closed (a small notification shows while it runs).
 * - While the app is open the map also follows you live.
 * The background task is defined at module scope, so this file is imported from the
 * root layout: Android can start the JS runtime just to deliver locations.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { dateKey } from "./demo";

export const TRACK_TASK = "bodyverse-track";
const KEY = (day: string) => `bodyverse/track/${day}`;
const WALKS = "bodyverse/walks";

/** [lat, lon, epoch ms] */
export type TrackPoint = [number, number, number];

export interface Walk {
  id: string;
  start: number;
  end: number;
  points: TrackPoint[];
  steps: number;
  meters: number;
}

/** Drops GPS jitter: bad accuracy, and jumps faster than a sprint (driving or a glitch). */
function accept(prev: TrackPoint | undefined, p: TrackPoint, accuracy: number | null | undefined) {
  if (accuracy != null && accuracy > 40) return false;
  if (!prev) return true;
  const d = distance(prev, p);
  const dt = (p[2] - prev[2]) / 1000;
  if (d < 8) return false; // standing still
  return dt <= 0 ? false : d / dt < 7; // < 25 km/h
}

let writing = Promise.resolve();

/** Appends points to their day's track. Serialised so concurrent writes never clobber each other. */
export function appendPoints(locs: { coords: { latitude: number; longitude: number; accuracy: number | null }; timestamp: number }[]) {
  writing = writing.then(async () => {
    const byDay = new Map<string, typeof locs>();
    for (const l of locs) {
      const k = dateKey(new Date(l.timestamp));
      byDay.set(k, [...(byDay.get(k) ?? []), l]);
    }
    for (const [day, list] of byDay) {
      const pts: TrackPoint[] = JSON.parse((await AsyncStorage.getItem(KEY(day))) ?? "[]");
      for (const l of list) {
        const p: TrackPoint = [+l.coords.latitude.toFixed(6), +l.coords.longitude.toFixed(6), l.timestamp];
        if (accept(pts[pts.length - 1], p, l.coords.accuracy)) pts.push(p);
      }
      await AsyncStorage.setItem(KEY(day), JSON.stringify(pts));
    }
  }).catch(() => undefined);
  return writing;
}

TaskManager.defineTask(TRACK_TASK, async ({ data, error }) => {
  if (error || !data) return;
  const { locations } = data as { locations: Location.LocationObject[] };
  await appendPoints(locations);
});

export async function loadTrack(day: string): Promise<TrackPoint[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY(day))) ?? "[]");
  } catch {
    return [];
  }
}

export async function isTracking(): Promise<boolean> {
  try {
    return await Location.hasStartedLocationUpdatesAsync(TRACK_TASK);
  } catch {
    return false;
  }
}

/** Turns on all-day tracking. Android asks for "Allow all the time" on its settings page. */
export async function startTracking(): Promise<"on" | "denied"> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (!fg.granted) return "denied";
  const bg = await Location.requestBackgroundPermissionsAsync();
  if (!bg.granted) return "denied";
  await Location.startLocationUpdatesAsync(TRACK_TASK, {
    accuracy: Location.Accuracy.High,
    distanceInterval: 25,
    timeInterval: 30000,
    deferredUpdatesInterval: 60000,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: "BodyVerse is mapping your day",
      notificationBody: "Recording where you walk. Turn off any time in the Move tab.",
      notificationColor: "#8E2F28",
      killServiceOnDestroy: false,
    },
  });
  return "on";
}

export async function stopTracking() {
  if (await isTracking()) await Location.stopLocationUpdatesAsync(TRACK_TASK);
}

export async function loadWalks(): Promise<Walk[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(WALKS)) ?? "[]");
  } catch {
    return [];
  }
}

export async function saveWalk(w: Walk) {
  const all = await loadWalks();
  await AsyncStorage.setItem(WALKS, JSON.stringify([w, ...all].slice(0, 50)));
}

/** Haversine distance in metres. */
export function distance(a: TrackPoint, b: TrackPoint): number {
  const R = 6371000;
  const rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad;
  const dLon = (b[1] - a[1]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function pathMeters(pts: TrackPoint[]): number {
  let m = 0;
  for (let i = 1; i < pts.length; i++) {
    // A long gap means a new walk, not a straight line across town.
    if (pts[i][2] - pts[i - 1][2] > 10 * 60000) continue;
    m += distance(pts[i - 1], pts[i]);
  }
  return m;
}

/** Minutes spent actually moving (point-to-point gaps under 2 min). */
export function movingMinutes(pts: TrackPoint[]): number {
  let ms = 0;
  for (let i = 1; i < pts.length; i++) {
    const dt = pts[i][2] - pts[i - 1][2];
    if (dt < 2 * 60000) ms += dt;
  }
  return Math.round(ms / 60000);
}

/** Splits a day into separate outings wherever the phone sat still for 10+ minutes. */
export function segments(pts: TrackPoint[]): TrackPoint[][] {
  const out: TrackPoint[][] = [];
  let cur: TrackPoint[] = [];
  for (const p of pts) {
    if (cur.length && p[2] - cur[cur.length - 1][2] > 10 * 60000) {
      out.push(cur);
      cur = [];
    }
    cur.push(p);
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Walking kcal ≈ 0.5 × body weight (kg) × km. */
export function walkKcal(meters: number, weightKg: number) {
  return Math.round(0.5 * weightKg * (meters / 1000));
}
