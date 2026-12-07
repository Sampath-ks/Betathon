/**
 * Asks the AI coach for notes, once per bout or session even if two screens ask at the same time
 * (the tracking screen starts a request, and the summary may open before it returns).
 */
import { activityInsight, exerciseInsight } from "@/lib/ai";
import { offlineActivityInsight, offlineExerciseInsight } from "./insights";
import type { ActivityInsight, ExerciseInsight, WorkoutSession } from "./types";

const exercises = new Map<string, Promise<ExerciseInsight>>();
const sessions = new Map<string, Promise<ActivityInsight>>();

export interface CoachOptions {
  serverUrl: string;
  /** The user's "AI" data source switch: off means built-in notes only. */
  useAi: boolean;
  profile?: { age?: number; weightKg?: number };
}

export function coachExercise(bout: WorkoutSession, o: CoachOptions): Promise<ExerciseInsight> {
  let p = exercises.get(bout.id);
  if (!p) {
    p = o.useAi ? exerciseInsight(o.serverUrl, bout, o.profile) : Promise.resolve(offlineExerciseInsight(bout));
    exercises.set(bout.id, p);
  }
  return p;
}

export function coachSession(trackId: string, bouts: WorkoutSession[], history: WorkoutSession[], o: CoachOptions): Promise<ActivityInsight> {
  let p = sessions.get(trackId);
  if (!p) {
    p = o.useAi ? activityInsight(o.serverUrl, bouts, history) : Promise.resolve(offlineActivityInsight(bouts, history));
    sessions.set(trackId, p);
  }
  return p;
}
