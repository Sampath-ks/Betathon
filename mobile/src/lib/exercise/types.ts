/** Shared types for live exercise tracking. Plain data only, so sessions can be saved as JSON. */

export type ExerciseId = "armRaise" | "bicepCurl" | "lateralRaise" | "shoulderPress";

/**
 * What the detector measures:
 * - tilt: degrees the phone has rotated away from its calibrated start position (arm movements).
 * - lift: centimetres the phone has moved up or down, from leaky double integration (shoulder press).
 */
export type SignalKind = "tilt" | "lift";

/** One raw reading: accelerometer in g, gyroscope in rad/s, time in ms. */
export interface MotionSample {
  t: number;
  ax: number;
  ay: number;
  az: number;
  gx: number;
  gy: number;
  gz: number;
}

export interface RepEvent {
  /** ms since the start of the set: when the movement left the rest zone. */
  start: number;
  /** ms since the start of the set: when the rep was counted (back in the rest zone). */
  end: number;
  /** Highest signal value reached during the rep. */
  peak: number;
  tooFast: boolean;
  partialRange: boolean;
}

/** The filtered signal of one set, downsampled for storage and replay. */
export interface SetRecord {
  /** Sample rate of `values`. */
  hz: number;
  /** Signal value for each sample, starting when the set started (after calibration). */
  values: number[];
  reps: RepEvent[];
  /** Reps the user aimed for in this set. */
  targetReps: number;
  durationMs: number;
}

export interface WorkoutSession {
  id: string;
  /** ISO time the workout started. */
  date: string;
  exercise: ExerciseId;
  sets: SetRecord[];
  /** Whole workout, including rests. */
  durationSec: number;
  totalReps: number;
  calories: number;
  formScore: number;
  /** Created by demo mode or the sample history rather than real sensors. */
  simulated?: boolean;
  /** Bouts recorded in one auto-tracking session share this id. */
  trackId?: string;
  insight?: ExerciseInsight;
}

/** What the AI coach says after one exercise bout. */
export interface ExerciseInsight {
  headline: string;
  benefits: string[];
  impact: string;
  muscles: string[];
  tip: string;
  /** "offline" when the AI server couldn't be reached and the built-in notes were used. */
  source: "ai" | "offline";
}

/** What the AI coach says after a whole tracking session, including the day and the week. */
export interface ActivityInsight {
  headline: string;
  summary: string;
  benefits: string[];
  today: string;
  week: string;
  tip: string;
  source: "ai" | "offline";
  /** ISO time it was written. */
  date: string;
}
