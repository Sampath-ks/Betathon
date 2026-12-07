/**
 * Auto-tracking agent: fills the day without the user typing.
 *  - Steps: the phone's own step counter (no watch needed).
 *  - Places: GPS + OpenStreetMap place types -> gym / food / work / park / home.
 *  - Workouts: a 20+ minute stay at a gym is logged as a workout.
 *  - Sleep: gap between the last phone use at night and the first in the morning.
 */
import * as Location from "expo-location";
import { Accelerometer, Pedometer } from "expo-sensors";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { clock } from "./engine";
import { useStore } from "./store";
import { syncUsage } from "./usage";
import type { PlaceKind, PlaceVisit } from "./types";

export interface DetectedPlace {
  kind: PlaceKind;
  name: string;
  lat: number;
  lon: number;
}

function distanceM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const la1 = (a.lat * Math.PI) / 180;
  const la2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const PRIORITY: PlaceKind[] = ["gym", "food", "work", "park"];

function classify(tags: Record<string, string>): PlaceKind | null {
  const leisure = tags.leisure ?? "";
  const amenity = tags.amenity ?? "";
  const name = (tags.name ?? "").toLowerCase();
  if (/fitness_centre|sports_centre/.test(leisure) || /gym|fitness|cult\.?fit|crossfit|yoga/.test(name)) return "gym";
  if (/restaurant|fast_food|cafe|food_court/.test(amenity)) return "food";
  if (/university|college|school|library/.test(amenity) || tags.office) return "work";
  if (/park|garden/.test(leisure)) return "park";
  return null;
}

/** Looks up what kind of place the user is at using OpenStreetMap (free, no key). */
export async function lookupPlace(lat: number, lon: number): Promise<{ kind: PlaceKind; name: string } | null> {
  const q = `[out:json][timeout:10];(
    nwr(around:70,${lat},${lon})[leisure~"fitness_centre|sports_centre"];
    nwr(around:70,${lat},${lon})[amenity~"restaurant|fast_food|cafe|food_court"];
    nwr(around:90,${lat},${lon})[leisure~"park|garden"];
    nwr(around:80,${lat},${lon})[amenity~"university|college|school|library"];
    nwr(around:60,${lat},${lon})[office];
  );out tags 15;`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch("https://overpass-api.de/api/interpreter", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `data=${encodeURIComponent(q)}`,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { elements?: { tags?: Record<string, string> }[] };
    const found = (json.elements ?? [])
      .map((e) => ({ kind: classify(e.tags ?? {}), name: e.tags?.name ?? "" }))
      .filter((p): p is { kind: PlaceKind; name: string } => p.kind !== null);
    found.sort((a, b) => PRIORITY.indexOf(a.kind) - PRIORITY.indexOf(b.kind));
    const best = found[0];
    if (!best) return null;
    const fallbackName = { gym: "Gym", food: "Restaurant", work: "Work / college", park: "Park", home: "Home", other: "Place" };
    return { kind: best.kind, name: best.name || fallbackName[best.kind] };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function detectPlace(home: { lat: number; lon: number } | null): Promise<DetectedPlace | null> {
  // Only check: background code must never pop a permission dialog.
  const perm = await Location.getForegroundPermissionsAsync();
  if (!perm.granted) return null;
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  const here = { lat: pos.coords.latitude, lon: pos.coords.longitude };
  if (home && distanceM(home, here) < 80) return { kind: "home", name: "Home", ...here };
  const place = await lookupPlace(here.lat, here.lon);
  return place ? { ...place, ...here } : { kind: "other", name: "Somewhere new", ...here };
}

/** Merges a detection into today's visits: extends the current stay or starts a new one. */
export function mergeVisit(visits: PlaceVisit[], p: DetectedPlace, now = new Date()): PlaceVisit[] {
  const last = visits[visits.length - 1];
  if (last && last.kind === p.kind && last.name === p.name) {
    const minutes = Math.max(last.minutes, Math.round((now.getTime() - new Date(last.start).getTime()) / 60000));
    return [...visits.slice(0, -1), { ...last, minutes }];
  }
  return [...visits, { id: `${p.kind}-${now.getTime()}`, kind: p.kind, name: p.name, start: now.toISOString(), minutes: 1 }];
}

function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Infers last night's sleep from phone inactivity. */
export function inferSleep(lastActiveIso: string | null, now = new Date()) {
  if (!lastActiveIso) return null;
  const last = new Date(lastActiveIso);
  const gapH = (now.getTime() - last.getTime()) / 3600000;
  const lastH = last.getHours() + last.getMinutes() / 60;
  const nowH = now.getHours() + now.getMinutes() / 60;
  const nightStart = lastH >= 20 || lastH < 4;
  const morning = nowH >= 4 && nowH <= 12;
  if (!nightStart || !morning || gapH < 3 || gapH > 13) return null;
  const bedtime = lastH < 12 ? lastH + 24 : lastH;
  return { bedtime: +bedtime.toFixed(2), wakeTime: +nowH.toFixed(2), hours: +gapH.toFixed(1) };
}

export type MotionLevel = "still" | "moving" | "active";

/**
 * Live motion from the accelerometer (no permission needed on Android).
 * Measures how far the acceleration swings away from gravity, smoothed over ~1s.
 */
export function useMotion(enabled = true) {
  const [level, setLevel] = useState<MotionLevel>("still");
  const [intensity, setIntensity] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let smooth = 0;
    let last = "still" as MotionLevel;
    Accelerometer.setUpdateInterval(100);
    const sub = Accelerometer.addListener(({ x, y, z }) => {
      const swing = Math.abs(Math.sqrt(x * x + y * y + z * z) - 1);
      smooth = smooth * 0.9 + swing * 0.1;
      const next: MotionLevel = smooth > 0.18 ? "active" : smooth > 0.05 ? "moving" : "still";
      setIntensity(Math.min(1, smooth / 0.3));
      if (next !== last) {
        last = next;
        setLevel(next);
      }
    });
    return () => sub.remove();
  }, [enabled]);
  return { level, intensity };
}

/** Runs the auto-tracking agent while the app is open. */
export function useAutoTracking() {
  const store = useStore();
  const storeRef = useRef(store);
  storeRef.current = store;

  // Steps
  useEffect(() => {
    if (!store.loaded || store.state.demo || !store.state.settings.sources.steps) return;
    let sub: { remove: () => void } | null = null;
    let cancelled = false;
    (async () => {
      try {
        if (!(await Pedometer.isAvailableAsync())) return;
        // Ask once if never asked; never nag after a denial (the Me / onboarding screens handle that).
        const perm = await Pedometer.getPermissionsAsync();
        const granted = perm.granted || (perm.status === "undetermined" && (await Pedometer.requestPermissionsAsync()).granted);
        if (!granted || cancelled) return;
        try {
          const r = await Pedometer.getStepCountAsync(startOfToday(), new Date());
          if (!cancelled) storeRef.current.updateToday((d) => ({ steps: Math.max(d.steps, r.steps) }));
        } catch {
          // Android can't query history from Expo Go; count live steps instead.
        }
        if (cancelled) return;
        const base = storeRef.current.today.steps;
        sub = Pedometer.watchStepCount((r) => {
          storeRef.current.updateToday((d) => ({ steps: Math.max(d.steps, base + r.steps) }));
        });
      } catch {
        // Pedometer unavailable on this device.
      }
    })();
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [store.loaded, store.state.demo, store.state.settings.sources.steps]);

  // Motion sensor: every 60 seconds of real movement adds one active minute.
  useEffect(() => {
    if (!store.loaded || store.state.demo || !store.state.settings.sources.steps) return;
    let smooth = 0;
    let movingTicks = 0;
    Accelerometer.setUpdateInterval(200);
    const sub = Accelerometer.addListener(({ x, y, z }) => {
      smooth = smooth * 0.9 + Math.abs(Math.sqrt(x * x + y * y + z * z) - 1) * 0.1;
      if (smooth > 0.05) movingTicks++;
      if (movingTicks >= 300) {
        movingTicks = 0;
        storeRef.current.updateToday((d) => ({ activeMin: (d.activeMin ?? 0) + 1 }));
      }
    });
    return () => sub.remove();
  }, [store.loaded, store.state.demo, store.state.settings.sources.steps]);

  // Foreground checks: sleep inference + place detection
  useEffect(() => {
    if (!store.loaded) return;

    const onActive = async () => {
      const s = storeRef.current;
      if (s.state.demo) return;
      // Phone usage log (development build): real sleep + screen time, no questions asked.
      let measured = false;
      if (s.state.profile && (s.state.settings.sources.sleep || s.state.settings.sources.ai)) {
        try {
          const u = await syncUsage(s.state.profile);
          if (u) {
            measured = true;
            s.updateToday((d) => ({
              screenMin: u.screenMin,
              apps: u.apps,
              ...(u.night && s.state.settings.sources.sleep && d.sleepSource !== "asked"
                ? { sleepHours: u.sleepHours, bedtime: u.bedtime, wakeTime: u.wakeTime, sleepSource: "measured" as const, night: u.night, lateScreenMin: u.lateScreenMin }
                : {}),
            }));
          }
        } catch {
          // Usage log unreadable; fall back to the open/close estimate below.
        }
      }
      if (!measured && s.state.settings.sources.sleep && s.today.sleepHours === 0) {
        const sleep = inferSleep(s.state.lastActive);
        if (sleep)
          s.addQuestion({
            id: `sleep-${s.todayKey}`,
            kind: "sleep",
            text: `Did you sleep ${clock(sleep.bedtime)} → ${clock(sleep.wakeTime)} (${sleep.hours}h)?`,
            payload: sleep,
          });
      }
      if (s.state.settings.sources.location) {
        try {
          const place = await detectPlace(s.state.home);
          if (!place) return;
          s.updateToday((d) => {
            const places = mergeVisit(d.places, place);
            const last = places[places.length - 1];
            const workoutMin = last.kind === "gym" && last.minutes >= 20 ? Math.max(d.workoutMin, last.minutes - 5) : d.workoutMin;
            return { places, workoutMin };
          });
          if (place.kind === "gym")
            s.addQuestion({
              id: `place-${s.todayKey}-${place.name}`,
              kind: "place",
              text: `Working out at ${place.name}?`,
              payload: { name: place.name },
            });
        } catch {
          // Location unavailable; skip silently.
        }
      }
    };

    onActive();
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") onActive();
      else if (st === "background") storeRef.current.setLastActive(new Date().toISOString());
    });
    const timer = setInterval(onActive, 10 * 60 * 1000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [store.loaded]);
}
