/**
 * Where you moved, and the activities you record. GPS points stay on the phone only.
 *
 * - All-day tracking: an Android foreground service records a point every ~25 m,
 *   even with the app closed (a small notification shows while it runs).
 * - Activity recorder (Walk / Run / Ride): a Strava-style recorder that lives at module
 *   scope, so switching tabs never loses a recording. It listens to watchPositionAsync and,
 *   on Android, to a foreground-service task so it keeps recording with the screen off.
 * The background tasks are defined at module scope, so this file is imported from the
 * root layout: Android can start the JS runtime just to deliver locations.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import { Pedometer } from "expo-sensors";
import * as TaskManager from "expo-task-manager";
import { Platform } from "react-native";
import { dateKey } from "./demo";

export const TRACK_TASK = "bodyverse-track";
export const ACTIVITY_TASK = "bodyverse-activity";
const KEY = (day: string) => `bodyverse/track/${day}`;
const WALKS = "bodyverse/walks";
const WALK_POINTS = (id: string) => `bodyverse/walk/${id}`;
const DRAFT = "bodyverse/activity-draft";

/** [lat, lon, epoch ms] */
export type TrackPoint = [number, number, number];

export type ActivityType = "walk" | "run" | "ride";
export const ACTIVITY_LABEL: Record<ActivityType, string> = { walk: "Walk", run: "Run", ride: "Ride" };

/**
 * A saved activity. The name is historical: the first version only recorded walks.
 * Everything after `meters` is optional so items saved before activity types still load.
 */
export interface Walk {
  id: string;
  start: number;
  end: number;
  /** Route points. Empty in the index for new items: they live under their own key (see loadWalkPoints). */
  points: TrackPoint[];
  steps: number;
  meters: number;
  type?: ActivityType;
  movingSec?: number;
  elapsedSec?: number;
  /** Moving seconds for each completed kilometre. */
  splits?: number[];
  /** Metres climbed, or null when the phone gave no usable altitude. */
  elevGain?: number | null;
  kcal?: number;
  /** Indices into `points` where a new stretch starts (after a manual pause). */
  breaks?: number[];
  /** True when the points are stored under WALK_POINTS(id). */
  external?: boolean;
}
export type Activity = Walk;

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

TaskManager.defineTask(ACTIVITY_TASK, async ({ data, error }) => {
  if (error || !data) return;
  const { locations } = data as { locations: Location.LocationObject[] };
  for (const l of locations) onActivityLocation(l);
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

// ---------------------------------------------------------------------------
// Saved activities
// ---------------------------------------------------------------------------

export async function loadWalks(): Promise<Walk[]> {
  try {
    const all: Walk[] = JSON.parse((await AsyncStorage.getItem(WALKS)) ?? "[]");
    return all.sort((a, b) => b.start - a.start);
  } catch {
    return [];
  }
}

/** Saves an activity. Its route goes under its own key so the index stays small. */
export async function saveWalk(w: Walk) {
  const all = await loadWalks();
  const entry: Walk = w.points.length > 1 ? { ...w, points: [], external: true } : w;
  if (entry.external) await AsyncStorage.setItem(WALK_POINTS(w.id), JSON.stringify(w.points));
  const next = [entry, ...all.filter((x) => x.id !== w.id)].sort((a, b) => b.start - a.start);
  const kept = next.slice(0, 200);
  for (const gone of next.slice(200)) if (gone.external) await AsyncStorage.removeItem(WALK_POINTS(gone.id));
  await AsyncStorage.setItem(WALKS, JSON.stringify(kept));
}

export async function deleteWalk(id: string) {
  const all = await loadWalks();
  await AsyncStorage.setItem(WALKS, JSON.stringify(all.filter((w) => w.id !== id)));
  await AsyncStorage.removeItem(WALK_POINTS(id));
}

/** The route of a saved activity, whichever way it was stored. */
export async function loadWalkPoints(w: Walk): Promise<TrackPoint[]> {
  if (!w.external) return w.points;
  try {
    return JSON.parse((await AsyncStorage.getItem(WALK_POINTS(w.id))) ?? "[]");
  } catch {
    return [];
  }
}

/** Splits a saved route into the stretches between manual pauses. */
export function walkSegments(points: TrackPoint[], breaks?: number[]): TrackPoint[][] {
  if (!breaks?.length) return segments(points);
  const out: TrackPoint[][] = [];
  let from = 0;
  for (const b of [...breaks, points.length]) {
    if (b > from) out.push(points.slice(from, b));
    from = b;
  }
  return out;
}

export const activityType = (w: Walk): ActivityType => w.type ?? "walk";
export const activityMovingSec = (w: Walk) => w.movingSec ?? Math.max(0, (w.end - w.start) / 1000);
export const activityElapsedSec = (w: Walk) => w.elapsedSec ?? Math.max(0, (w.end - w.start) / 1000);

export function activityTitle(type: ActivityType, start: number) {
  const h = new Date(start).getHours();
  const part = h < 5 ? "Night" : h < 12 ? "Morning" : h < 17 ? "Afternoon" : h < 21 ? "Evening" : "Night";
  return `${part} ${ACTIVITY_LABEL[type].toLowerCase()}`;
}

// ---------------------------------------------------------------------------
// Geometry and energy
// ---------------------------------------------------------------------------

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

/** Compendium-style MET for an activity at a given average speed. */
export function activityMet(type: ActivityType, avgSpeedMs: number) {
  const kmh = avgSpeedMs * 3.6;
  if (type === "ride") return kmh < 16 ? 4 : kmh < 19 ? 6.8 : kmh < 22 ? 8 : kmh < 25 ? 10 : 12;
  if (type === "run") return Math.min(16, Math.max(6, kmh * 1.02));
  return kmh < 3.2 ? 2.8 : kmh < 4.8 ? 3.5 : kmh < 5.6 ? 4.3 : kmh < 6.4 ? 5 : 6.3;
}

/** kcal = MET × weight (kg) × moving hours. */
export function activityKcal(type: ActivityType, meters: number, movingSec: number, weightKg: number) {
  if (movingSec < 30) return 0;
  return Math.round(activityMet(type, meters / movingSec) * weightKg * (movingSec / 3600));
}

// ---------------------------------------------------------------------------
// Activity recorder (module scope: survives tab switches)
// ---------------------------------------------------------------------------

export type RecordingStatus = "recording" | "paused" | "autopaused" | "finished";

/** An immutable snapshot of the recording, safe to render. A new object on every change. */
export interface Recording {
  status: RecordingStatus;
  type: ActivityType;
  start: number;
  end: number | null;
  segments: TrackPoint[][];
  me: [number, number] | null;
  /** Horizontal accuracy of the latest fix, metres. */
  accuracy: number | null;
  meters: number;
  elapsedSec: number;
  movingSec: number;
  /** Current speed over the last few seconds, m/s (0 when stopped or paused). */
  speed: number;
  splits: number[];
  steps: number;
  elevGain: number | null;
}

interface Internal {
  status: RecordingStatus;
  type: ActivityType;
  start: number;
  end: number | null;
  segments: TrackPoint[][];
  me: [number, number] | null;
  accuracy: number | null;
  meters: number;
  movingMs: number;
  runningSince: number | null;
  lastMoveAt: number;
  lastTs: number;
  splits: number[];
  splitMovingMs: number;
  stepsBase: number;
  stepsLive: number;
  elevGain: number;
  elevKnown: boolean;
  elevBase: number | null;
  recent: [number, number][]; // [time ms, cumulative metres]
  rejects: number;
}

const AUTO_PAUSE_MS = 10000;
const MIN_SPEED = 0.5; // m/s
const MAX_ACCURACY = 25; // m
const MAX_SPEED: Record<ActivityType, number> = { walk: 8, run: 10, ride: 30 }; // m/s, anything faster is a jump

let rec: Internal | null = null;
let view: Recording | null = null;
const listeners = new Set<() => void>();
let watchSub: Location.LocationSubscription | null = null;
let stepSub: { remove(): void } | null = null;
let ticker: ReturnType<typeof setInterval> | null = null;
let lastDraft = 0;

const now = () => Date.now();
const movingMsAt = (r: Internal, t: number) => r.movingMs + (r.runningSince != null ? Math.max(0, t - r.runningSince) : 0);

function currentSpeed(r: Internal, t: number) {
  if (r.status !== "recording" || t - r.lastMoveAt > 6000 || r.recent.length < 2) return 0;
  const a = r.recent[0];
  const b = r.recent[r.recent.length - 1];
  const dt = (b[0] - a[0]) / 1000;
  return dt > 0 ? (b[1] - a[1]) / dt : 0;
}

function emit() {
  const r = rec;
  if (!r) {
    view = null;
  } else {
    const t = r.end ?? now();
    view = {
      status: r.status,
      type: r.type,
      start: r.start,
      end: r.end,
      segments: r.segments,
      me: r.me,
      accuracy: r.accuracy,
      meters: r.meters,
      elapsedSec: Math.max(0, (t - r.start) / 1000),
      movingSec: movingMsAt(r, t) / 1000,
      speed: currentSpeed(r, t),
      splits: r.splits,
      steps: r.stepsBase + r.stepsLive,
      elevGain: r.elevKnown ? Math.round(r.elevGain) : null,
    };
  }
  for (const l of listeners) l();
}

/** For useSyncExternalStore. */
export function subscribeRecording(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export const getRecording = () => view;

function onActivityLocation(loc: Location.LocationObject) {
  const r = rec;
  if (!r || r.status === "finished") return;
  const { latitude, longitude, accuracy, altitude, altitudeAccuracy } = loc.coords;
  r.me = [latitude, longitude];
  r.accuracy = accuracy;
  // The watcher and the background task both deliver; take each fix once.
  if (loc.timestamp <= r.lastTs) return emit();
  r.lastTs = loc.timestamp;
  if (r.status === "paused") return emit();
  if (accuracy != null && accuracy > MAX_ACCURACY) return emit();

  const p: TrackPoint = [+latitude.toFixed(6), +longitude.toFixed(6), loc.timestamp];
  let seg = r.segments[r.segments.length - 1];
  const prev = seg[seg.length - 1];
  const t = now();

  if (!prev) {
    r.segments = [...r.segments.slice(0, -1), [p]];
    return emit();
  }
  const d = distance(prev, p);
  const dt = (p[2] - prev[2]) / 1000;
  if (dt <= 0) return emit();
  const v = d / dt;
  if (v > MAX_SPEED[r.type]) {
    // A jump. If it keeps happening the earlier fix was the bad one: start a fresh stretch here.
    if (++r.rejects >= 3) {
      r.rejects = 0;
      seg = [p];
      r.segments = [...r.segments, seg];
    }
    return emit();
  }
  r.rejects = 0;
  if (d < Math.max(3, (accuracy ?? 0) * 0.3)) return emit(); // within the noise: not a move

  const moving = v >= MIN_SPEED;
  if (r.status === "autopaused") {
    if (!moving) return emit();
    r.status = "recording";
    r.runningSince = t;
    r.recent = [];
  }
  if (moving) r.lastMoveAt = t;

  // New array references so the snapshot changes identity for the map.
  seg = [...seg, p];
  r.segments = [...r.segments.slice(0, -1), seg];
  r.meters += d;
  r.recent = [...r.recent, [p[2], r.meters] as [number, number]].filter((x) => p[2] - x[0] <= 12000);

  while (r.meters >= (r.splits.length + 1) * 1000) {
    const mv = movingMsAt(r, t);
    r.splits = [...r.splits, Math.round((mv - r.splitMovingMs) / 1000)];
    r.splitMovingMs = mv;
  }

  if (altitude != null && (altitudeAccuracy == null || altitudeAccuracy <= 15)) {
    r.elevKnown = true;
    if (r.elevBase == null) r.elevBase = altitude;
    else if (altitude > r.elevBase + 3) {
      r.elevGain += altitude - r.elevBase;
      r.elevBase = altitude;
    } else if (altitude < r.elevBase - 3) r.elevBase = altitude;
  }
  emit();
}

function tick() {
  const r = rec;
  if (!r) return;
  const t = now();
  if (r.status === "recording" && t - r.lastMoveAt > AUTO_PAUSE_MS) {
    // Strava-style auto-pause: moving time stops at the last moment you moved.
    r.movingMs += r.runningSince != null ? Math.max(0, r.lastMoveAt - r.runningSince) : 0;
    r.runningSince = null;
    r.status = "autopaused";
    r.recent = [];
  }
  if (t - lastDraft > 15000) persistDraft();
  emit();
}

function persistDraft() {
  lastDraft = now();
  const r = rec;
  if (!r || r.status === "finished") return;
  AsyncStorage.setItem(DRAFT, JSON.stringify(r)).catch(() => undefined);
}

async function subscribeSteps() {
  const r = rec;
  if (!r || r.type === "ride" || stepSub) return;
  try {
    if (!(await Pedometer.isAvailableAsync())) return;
    const perm = await Pedometer.requestPermissionsAsync();
    if (!perm.granted || rec !== r || r.status === "paused" || r.status === "finished" || stepSub) return;
    stepSub = Pedometer.watchStepCount((s) => {
      if (rec !== r) return;
      r.stepsLive = s.steps;
      emit();
    });
  } catch {
    // No step counter: steps stay at 0.
  }
}

function unsubscribeSteps() {
  stepSub?.remove();
  stepSub = null;
  if (rec) {
    rec.stepsBase += rec.stepsLive;
    rec.stepsLive = 0;
  }
}

async function startSensors() {
  if (!ticker) ticker = setInterval(tick, 1000);
  if (!watchSub) {
    try {
      const sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.BestForNavigation, distanceInterval: 3, timeInterval: 1000 },
        onActivityLocation,
      );
      if (rec && rec.status !== "finished" && !watchSub) watchSub = sub;
      else sub.remove();
    } catch {
      // Location unavailable; the screen shows weak GPS.
    }
  }
  // Android: a foreground service keeps fixes coming with the screen off.
  // Started while the app is in front, it needs only "while using" permission.
  if (Platform.OS === "android") {
    try {
      if (!(await Location.hasStartedLocationUpdatesAsync(ACTIVITY_TASK))) {
        await Location.startLocationUpdatesAsync(ACTIVITY_TASK, {
          accuracy: Location.Accuracy.BestForNavigation,
          distanceInterval: 3,
          timeInterval: 1000,
          pausesUpdatesAutomatically: false,
          foregroundService: {
            notificationTitle: `Recording ${ACTIVITY_LABEL[rec?.type ?? "walk"].toLowerCase()}`,
            notificationBody: "BodyVerse is recording your activity. Finish it in the Move tab.",
            notificationColor: "#8E2F28",
            killServiceOnDestroy: true,
          },
        });
      }
    } catch {
      // Foreground service not allowed right now; the in-app watcher still records.
    }
  }
}

async function stopSensors() {
  if (ticker) clearInterval(ticker);
  ticker = null;
  watchSub?.remove();
  watchSub = null;
  unsubscribeSteps();
  try {
    if (await Location.hasStartedLocationUpdatesAsync(ACTIVITY_TASK)) await Location.stopLocationUpdatesAsync(ACTIVITY_TASK);
  } catch {
    // Already stopped.
  }
}

/** Starts recording. Returns "denied" when location permission is refused. */
export async function startRecording(type: ActivityType, seed?: [number, number] | null): Promise<"ok" | "denied"> {
  if (rec && rec.status !== "finished") return "ok";
  const perm = await Location.requestForegroundPermissionsAsync();
  if (!perm.granted) return "denied";
  const t = now();
  rec = {
    status: "recording", type, start: t, end: null, segments: [[]], me: seed ?? null, accuracy: null,
    meters: 0, movingMs: 0, runningSince: t, lastMoveAt: t, lastTs: 0, splits: [], splitMovingMs: 0,
    stepsBase: 0, stepsLive: 0, elevGain: 0, elevKnown: false, elevBase: null, recent: [], rejects: 0,
  };
  emit();
  persistDraft();
  await startSensors();
  void subscribeSteps();
  return "ok";
}

export function pauseRecording() {
  const r = rec;
  if (!r || (r.status !== "recording" && r.status !== "autopaused")) return;
  const t = now();
  if (r.status === "recording") r.movingMs += r.runningSince != null ? Math.max(0, t - r.runningSince) : 0;
  r.runningSince = null;
  r.status = "paused";
  r.recent = [];
  unsubscribeSteps();
  persistDraft();
  emit();
}

export async function resumeRecording() {
  const r = rec;
  if (!r || r.status !== "paused") return;
  const t = now();
  r.status = "recording";
  r.runningSince = t;
  r.lastMoveAt = t;
  // A manual pause starts a new stretch: no straight line across wherever you went meanwhile.
  if (r.segments[r.segments.length - 1].length) r.segments = [...r.segments, []];
  persistDraft();
  emit();
  await startSensors();
  void subscribeSteps();
}

export async function finishRecording() {
  const r = rec;
  if (!r || r.status === "finished") return;
  const t = now();
  if (r.status === "recording") r.movingMs += r.runningSince != null ? Math.max(0, Math.min(t, r.lastMoveAt + AUTO_PAUSE_MS) - r.runningSince) : 0;
  r.runningSince = null;
  r.status = "finished";
  r.end = t;
  await stopSensors();
  emit();
}

export async function discardRecording() {
  await stopSensors();
  rec = null;
  await AsyncStorage.removeItem(DRAFT).catch(() => undefined);
  emit();
}

/** Saves the finished recording as an activity and clears the recorder. */
export async function saveRecording(weightKg: number): Promise<Walk | null> {
  const v = view;
  const r = rec;
  if (!v || !r || v.status !== "finished") return null;
  const points: TrackPoint[] = [];
  const breaks: number[] = [];
  for (const s of v.segments) {
    if (!s.length) continue;
    if (points.length) breaks.push(points.length);
    points.push(...s);
  }
  const movingSec = Math.round(v.movingSec);
  const w: Walk = {
    id: String(v.start),
    start: v.start,
    end: v.end ?? now(),
    points,
    steps: v.steps,
    meters: Math.round(v.meters),
    type: v.type,
    movingSec,
    elapsedSec: Math.round(v.elapsedSec),
    splits: v.splits,
    elevGain: v.elevGain,
    kcal: activityKcal(v.type, v.meters, movingSec, weightKg),
    breaks,
  };
  await saveWalk(w);
  rec = null;
  await AsyncStorage.removeItem(DRAFT).catch(() => undefined);
  emit();
  return w;
}

/** After the app was killed mid-activity, brings the recording back, paused. */
export async function restoreRecording() {
  if (rec) return;
  try {
    const raw = await AsyncStorage.getItem(DRAFT);
    if (!raw || rec) return;
    const r: Internal = JSON.parse(raw);
    if (r.status === "recording") r.movingMs += r.runningSince != null ? Math.max(0, r.lastMoveAt - r.runningSince) : 0;
    r.runningSince = null;
    r.status = "paused";
    r.stepsBase += r.stepsLive;
    r.stepsLive = 0;
    r.recent = [];
    rec = r;
    if (!ticker) ticker = setInterval(tick, 1000);
    emit();
  } catch {
    // Corrupt draft: ignore.
  }
}
