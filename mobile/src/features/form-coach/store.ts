/**
 * Form Coach history: every finished set with its stats and the coach's summary, kept on the
 * phone so a summary can be reopened later without asking the AI again.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import type { SessionStats } from "./analysis/session";
import type { CoachSummary, SummarySource } from "./ai/summary";

const KEY = "bodyverse/form-coach/v1";
const MAX = 200;

export interface FormCoachRecord {
  id: string;
  stats: SessionStats;
  /** Null until the coach has written it. */
  summary: CoachSummary | null;
  source: SummarySource | null;
}

export async function loadFormCoachHistory(): Promise<FormCoachRecord[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as FormCoachRecord[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function write(list: FormCoachRecord[]): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
}

/** Adds a record or replaces the one with the same id; newest first. */
export async function saveFormCoachRecord(r: FormCoachRecord): Promise<void> {
  const list = (await loadFormCoachHistory()).filter((x) => x.id !== r.id);
  await write([r, ...list]);
}

export async function getFormCoachRecord(id: string): Promise<FormCoachRecord | null> {
  return (await loadFormCoachHistory()).find((x) => x.id === id) ?? null;
}

export async function deleteFormCoachRecord(id: string): Promise<void> {
  await write((await loadFormCoachHistory()).filter((x) => x.id !== id));
}

/** The history, reloaded whenever the screen comes into focus. */
export function useFormCoachHistory(): FormCoachRecord[] {
  const [list, setList] = useState<FormCoachRecord[]>([]);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      loadFormCoachHistory().then((l) => live && setList(l));
      return () => {
        live = false;
      };
    }, []),
  );
  return list;
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/** Today's totals for the Activity card. */
export function todayTotals(list: FormCoachRecord[]): { sessions: number; reps: number; avgForm: number | null } {
  const today = dayKey(new Date());
  const todays = list.filter((r) => dayKey(new Date(r.stats.startedAt)) === today);
  const scored = todays.filter((r) => r.stats.reps > 0 || r.stats.holdSec > 0);
  const avgForm = scored.length ? Math.round(scored.reduce((n, r) => n + r.stats.formScore, 0) / scored.length) : null;
  return { sessions: todays.length, reps: todays.reduce((n, r) => n + r.stats.reps, 0), avgForm };
}

/** Totals for each of the last 7 days (oldest first), for the AI coach. */
export function lastSevenDays(list: FormCoachRecord[], otherReps: (d: Date) => number): { date: string; form_coach_reps: number; form_coach_sessions: number; other_tracked_reps: number }[] {
  const out = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const k = dayKey(d);
    const day = list.filter((r) => dayKey(new Date(r.stats.startedAt)) === k);
    out.push({
      date: d.toISOString().slice(0, 10),
      form_coach_reps: day.reduce((n, r) => n + r.stats.reps, 0),
      form_coach_sessions: day.length,
      other_tracked_reps: otherReps(d),
    });
  }
  return out;
}

export { dayKey as formCoachDayKey };
