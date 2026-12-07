import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { defaultServerUrl } from "./ai";
import { DEMO_PROFILE, dateKey, demoHistory, emptyDay, isDemoProfile } from "./demo";
import { computeSystems } from "./engine";
import type {
  BodyScan, BrainScores, DayLog, FaceScan, HealthProfile, JournalEntry, SpinCapture, Experiment, Meal, PendingQuestion, Profile, Settings, Systems,
} from "./types";

const STORAGE_KEY = "bodyverse/state/v1";

export interface AppState {
  profile: Profile | null;
  scans: BodyScan[];
  days: Record<string, DayLog>;
  demo: boolean;
  settings: Settings;
  questions: PendingQuestion[];
  experiment: Experiment | null;
  home: { lat: number; lon: number } | null;
  lastActive: string | null;
  spin: SpinCapture | null;
  journal: JournalEntry[];
  brain: BrainScores;
  health: HealthProfile | null;
  faces: FaceScan[];
  /** The user's own times for coach slots (clock hours), shared with the AI. */
  schedule: Record<string, number>;
}

const initialState = (): AppState => ({
  profile: null,
  scans: [],
  days: {},
  demo: false,
  settings: {
    serverUrl: defaultServerUrl(),
    sources: { steps: true, location: true, sleep: true, camera: true, ai: true },
  },
  questions: [],
  experiment: null,
  home: null,
  lastActive: null,
  spin: null,
  journal: [],
  brain: {},
  health: null,
  faces: [],
  schedule: {},
});

interface Store {
  loaded: boolean;
  state: AppState;
  todayKey: string;
  today: DayLog;
  history: DayLog[];
  systems: Systems | null;
  latestScan: BodyScan | null;
  setProfile: (p: Profile) => void;
  updateDay: (date: string, patch: Partial<DayLog> | ((d: DayLog) => Partial<DayLog>)) => void;
  updateToday: (patch: Partial<DayLog> | ((d: DayLog) => Partial<DayLog>)) => void;
  addMeal: (meal: Meal) => void;
  removeMeal: (id: string) => void;
  addScan: (scan: BodyScan) => void;
  setSpin: (spin: SpinCapture | null) => void;
  addJournal: (e: JournalEntry) => void;
  recordGame: (game: string, score: number) => void;
  setHealth: (h: HealthProfile | null) => void;
  addFace: (f: FaceScan) => void;
  setSlotTime: (slot: string, hour: number | null) => void;
  loadDemo: () => void;
  /** Leave demo mode: drop the fake history and start tracking the real user. */
  exitDemo: () => void;
  resetAll: () => void;
  setSettings: (patch: Partial<Settings>) => void;
  addQuestion: (q: PendingQuestion) => void;
  resolveQuestion: (id: string) => void;
  answerQuestion: (q: PendingQuestion, yes: boolean) => void;
  setExperiment: (e: Experiment | null) => void;
  setHome: (h: { lat: number; lon: number } | null) => void;
  setLastActive: (iso: string) => void;
}

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(initialState);
  const [loaded, setLoaded] = useState(false);
  const todayKey = dateKey();
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!raw) return;
        const saved = JSON.parse(raw) as Partial<AppState>;
        setState((s) => ({ ...s, ...saved, settings: { ...s.settings, ...saved.settings } }));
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

  const updateDay = useCallback<Store["updateDay"]>((date, patch) => {
    setState((s) => {
      const current = s.days[date] ?? emptyDay(date);
      const p = typeof patch === "function" ? patch(current) : patch;
      return { ...s, days: { ...s.days, [date]: { ...current, ...p } } };
    });
  }, []);

  const updateToday = useCallback<Store["updateToday"]>((patch) => updateDay(todayKey, patch), [todayKey, updateDay]);

  const actions = useMemo(
    () => ({
      setProfile: (profile: Profile) => setState((s) => ({ ...s, profile })),
      addMeal: (meal: Meal) => updateToday((d) => ({ meals: [...d.meals, meal].sort((a, b) => a.time.localeCompare(b.time)) })),
      removeMeal: (id: string) => updateToday((d) => ({ meals: d.meals.filter((m) => m.id !== id) })),
      addScan: (scan: BodyScan) => setState((s) => ({ ...s, scans: [...s.scans, scan] })),
      setSpin: (spin: SpinCapture | null) => setState((s) => ({ ...s, spin })),
      addJournal: (e: JournalEntry) => setState((s) => ({ ...s, journal: [...(s.journal ?? []), e].slice(-200) })),
      setHealth: (health: HealthProfile | null) => setState((s) => ({ ...s, health })),
      setSlotTime: (slot: string, hour: number | null) =>
        setState((s) => {
          const schedule = { ...(s.schedule ?? {}) };
          if (hour == null) delete schedule[slot];
          else schedule[slot] = hour;
          return { ...s, schedule };
        }),
      addFace: (f: FaceScan) => setState((s) => ({ ...s, faces: [...(s.faces ?? []), f].slice(-30) })),
      recordGame: (game: string, score: number) =>
        setState((s) => {
          const prev = (s.brain ?? {})[game];
          const entry = { best: Math.max(prev?.best ?? 0, score), last: score, plays: (prev?.plays ?? 0) + 1, at: new Date().toISOString() };
          return { ...s, brain: { ...(s.brain ?? {}), [game]: entry } };
        }),
      loadDemo: () =>
        setState((s) => {
          const days: Record<string, DayLog> = {};
          for (const d of demoHistory()) days[d.date] = d;
          return { ...s, demo: true, profile: s.profile ?? DEMO_PROFILE, days, questions: [] };
        }),
      exitDemo: () =>
        setState((s) => ({
          ...s,
          demo: false,
          days: {},
          questions: [],
          experiment: null,
          // The demo character isn't you: send fresh users back through onboarding.
          profile: isDemoProfile(s.profile) ? null : s.profile,
        })),
      resetAll: () => {
        AsyncStorage.removeItem(STORAGE_KEY).catch(() => undefined);
        setState(initialState());
      },
      setSettings: (patch: Partial<Settings>) => setState((s) => ({ ...s, settings: { ...s.settings, ...patch } })),
      addQuestion: (q: PendingQuestion) =>
        setState((s) => (s.questions.some((x) => x.id === q.id) ? s : { ...s, questions: [...s.questions, q] })),
      resolveQuestion: (id: string) => setState((s) => ({ ...s, questions: s.questions.filter((q) => q.id !== id) })),
      answerQuestion: (q: PendingQuestion, yes: boolean) => {
        if (q.kind === "sleep" && yes) {
          const p = q.payload as { bedtime: number; wakeTime: number; hours: number };
          updateToday({ sleepHours: p.hours, bedtime: p.bedtime, wakeTime: p.wakeTime, sleepSource: "asked" });
        }
        if (q.kind === "place") {
          const name = String(q.payload.name);
          updateToday((d) => ({
            places: yes
              ? d.places.map((p) => (p.name === name ? { ...p, confirmed: true } : p))
              : d.places.filter((p) => p.name !== name),
            workoutMin: yes ? d.workoutMin : 0,
          }));
        }
        setState((s) => ({ ...s, questions: s.questions.filter((x) => x.id !== q.id) }));
      },
      setExperiment: (experiment: Experiment | null) => setState((s) => ({ ...s, experiment })),
      setHome: (home: { lat: number; lon: number } | null) => setState((s) => ({ ...s, home })),
      setLastActive: (lastActive: string) => setState((s) => ({ ...s, lastActive })),
    }),
    [updateToday],
  );

  const today = state.days[todayKey] ?? emptyDay(todayKey);
  const history = useMemo(
    () => Object.values(state.days).sort((a, b) => a.date.localeCompare(b.date)),
    [state.days],
  );
  const latestScan = state.scans.length ? state.scans[state.scans.length - 1] : null;
  const systems = useMemo(
    () => (state.profile ? computeSystems(today, state.profile, latestScan?.metrics.postureScore) : null),
    [today, state.profile, latestScan],
  );

  const value: Store = {
    loaded, state, todayKey, today, history, systems, latestScan, updateDay, updateToday, ...actions,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const v = useContext(Ctx);
  if (!v) throw new Error("useStore must be used inside StoreProvider");
  return v;
}
