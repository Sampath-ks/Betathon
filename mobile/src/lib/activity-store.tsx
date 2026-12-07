/**
 * Workout history for live exercise tracking. Stored under its own key, apart from the main
 * BodyVerse state, because each session carries its recorded signal.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { EXERCISES } from "./exercise/config";
import { sampleHistory } from "./exercise/sampleHistory";
import type { ActivityInsight, ExerciseInsight, WorkoutSession } from "./exercise/types";

const STORAGE_KEY = "bodyverse/activity/v1";

export interface ActivitySettings {
  /** Feed workouts from the simulated sensor stream instead of the real sensors. */
  demoSensors: boolean;
  voice: boolean;
  debug: boolean;
  restSec: number;
}

interface ActivityState {
  sessions: WorkoutSession[];
  settings: ActivitySettings;
  /** The AI coach's notes for each tracking session, by track id. */
  insights: Record<string, ActivityInsight>;
}

interface ActivityStore {
  loaded: boolean;
  sessions: WorkoutSession[];
  settings: ActivitySettings;
  /** The workout just finished, shown on the summary screen until it is saved or discarded. */
  draft: WorkoutSession | null;
  setDraft: (s: WorkoutSession | null) => void;
  saveSession: (s: WorkoutSession) => void;
  /** Saves every exercise bout of one tracking session. */
  saveSessions: (list: WorkoutSession[]) => void;
  /** All bouts of one tracking session, oldest first. Sessions from before auto-tracking are their own track. */
  getTrack: (trackId: string) => WorkoutSession[];
  insights: Record<string, ActivityInsight>;
  setInsight: (trackId: string, insight: ActivityInsight) => void;
  deleteTrack: (trackId: string) => void;
  /** Adds the coach's notes to a saved bout. */
  attachInsight: (sessionId: string, insight: ExerciseInsight) => void;
  deleteSession: (id: string) => void;
  loadSampleHistory: (weightKg: number) => void;
  clearSampleHistory: () => void;
  setSettings: (patch: Partial<ActivitySettings>) => void;
  getSession: (id: string) => WorkoutSession | undefined;
}

const initial = (): ActivityState => ({
  sessions: [],
  settings: { demoSensors: false, voice: true, debug: false, restSec: 45 },
  insights: {},
});

export const trackOf = (s: WorkoutSession): string => s.trackId ?? s.id;

const Ctx = createContext<ActivityStore | null>(null);

export function ActivityProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ActivityState>(initial);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState<WorkoutSession | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!raw) return;
        const saved = JSON.parse(raw) as Partial<ActivityState>;
        // Drop sessions of exercises that no longer exist (jumping jacks were removed).
        const sessions = (saved.sessions ?? []).filter((x) => x.exercise in EXERCISES);
        setState((s) => ({ sessions, settings: { ...s.settings, ...saved.settings }, insights: saved.insights ?? {} }));
      })
      .catch(() => undefined)
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    if (!loaded) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state)).catch(() => undefined);
    }, 400);
  }, [state, loaded]);

  const sortByDate = (list: WorkoutSession[]) => [...list].sort((a, b) => b.date.localeCompare(a.date));

  const saveSession = useCallback((s: WorkoutSession) => {
    setState((st) => ({ ...st, sessions: sortByDate([...st.sessions.filter((x) => x.id !== s.id), s]) }));
  }, []);

  const value = useMemo<ActivityStore>(
    () => ({
      loaded,
      sessions: state.sessions,
      settings: state.settings,
      draft,
      setDraft,
      saveSession,
      saveSessions: (list) =>
        setState((st) => {
          const ids = new Set(list.map((x) => x.id));
          return { ...st, sessions: sortByDate([...st.sessions.filter((x) => !ids.has(x.id)), ...list]) };
        }),
      getTrack: (trackId) => state.sessions.filter((x) => trackOf(x) === trackId).sort((a, b) => a.date.localeCompare(b.date)),
      insights: state.insights,
      setInsight: (trackId, insight) => setState((st) => ({ ...st, insights: { ...st.insights, [trackId]: insight } })),
      attachInsight: (id, insight) =>
        setState((st) => ({ ...st, sessions: st.sessions.map((x) => (x.id === id ? { ...x, insight } : x)) })),
      deleteTrack: (trackId) =>
        setState((st) => {
          const { [trackId]: _gone, ...insights } = st.insights;
          return { ...st, sessions: st.sessions.filter((x) => trackOf(x) !== trackId), insights };
        }),
      deleteSession: (id) => setState((st) => ({ ...st, sessions: st.sessions.filter((x) => x.id !== id) })),
      loadSampleHistory: (weightKg) =>
        setState((st) => ({
          ...st,
          // Replace any earlier sample sessions; keep the user's own.
          sessions: sortByDate([...st.sessions.filter((x) => !x.simulated), ...sampleHistory(weightKg)]),
        })),
      clearSampleHistory: () =>
        setState((st) => {
          const kept = st.sessions.filter((x) => !x.simulated);
          const tracks = new Set(kept.map(trackOf));
          return { ...st, sessions: kept, insights: Object.fromEntries(Object.entries(st.insights).filter(([k]) => tracks.has(k))) };
        }),
      setSettings: (patch) => setState((st) => ({ ...st, settings: { ...st.settings, ...patch } })),
      getSession: (id) => state.sessions.find((x) => x.id === id),
    }),
    [loaded, state, draft, saveSession],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useActivity(): ActivityStore {
  const v = useContext(Ctx);
  if (!v) throw new Error("useActivity must be used inside ActivityProvider");
  return v;
}
