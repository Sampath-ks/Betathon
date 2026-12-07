import type { ExerciseId, SignalKind } from "./types.ts";

export interface ExerciseConfig {
  id: ExerciseId;
  name: string;
  emoji: string;
  /** How to hold the phone, shown before the set. */
  hold: string;
  signal: SignalKind;
  /** lift only: +1 counts upward movement, -1 downward movement. */
  direction: 1 | -1;
  unit: "°" | "cm";
  /** A rep counts once the signal rises above this... */
  countAt: number;
  /** ...and then falls back below this (hysteresis). */
  resetAt: number;
  /** Full range of motion. Reps that peak below this are flagged as partial. */
  target: number;
  /** Reps shorter than this, measured from leaving the rest zone to returning to it, are flagged as too fast. */
  minRepMs: number;
  /** For calories: MET × weight (kg) × hours. */
  met: number;
  /** Which view the figure is drawn in. */
  view: "side" | "front";
  /** Shown during rest when the last set had this problem. */
  tips: { tooFast: string; partial: string; good: string };
}

/** Never count two reps closer together than this. */
export const MIN_GAP_MS = 600;
export const CALIBRATION_MS = 3000;
export const SAMPLE_HZ = 50;
/** Sets are saved at this rate. */
export const STORE_HZ = 20;

export const EXERCISES: Record<ExerciseId, ExerciseConfig> = {
  armRaise: {
    id: "armRaise", name: "Arm raises", emoji: "🙋", signal: "tilt", direction: 1, unit: "°",
    hold: "Hold the phone in one hand, arm straight down by your side, screen facing your leg.",
    countAt: 45, resetAt: 20, target: 75, minRepMs: 700, met: 3.0, view: "side",
    tips: {
      tooFast: "Lift for 1 second, lower for 2. Slower reps work the shoulder harder.",
      partial: "Raise your arm until it points straight ahead, level with your shoulder.",
      good: "Clean set. Keep your shoulders down and away from your ears.",
    },
  },
  bicepCurl: {
    id: "bicepCurl", name: "Bicep curls", emoji: "", // drawn as a dumbbell by ExerciseIcon
    signal: "tilt", direction: 1, unit: "°",
    hold: "Hold the phone like a dumbbell, arm straight down. Keep your elbow pinned to your side.",
    countAt: 60, resetAt: 25, target: 110, minRepMs: 700, met: 3.5, view: "side",
    tips: {
      tooFast: "Lower slowly: take 2 seconds on the way down.",
      partial: "Curl all the way until your hand is near your shoulder.",
      good: "Strong set. Squeeze at the top for a moment.",
    },
  },
  lateralRaise: {
    id: "lateralRaise", name: "Lateral raises", emoji: "🤸", signal: "tilt", direction: 1, unit: "°",
    hold: "Hold the phone in one hand, arm by your side. Raise it out sideways.",
    countAt: 40, resetAt: 18, target: 70, minRepMs: 700, met: 3.5, view: "front",
    tips: {
      tooFast: "Control the way down. No swinging.",
      partial: "Lift until your arm is level with your shoulder.",
      good: "Nice. Lead with your elbow, not your hand.",
    },
  },
  shoulderPress: {
    id: "shoulderPress", name: "Shoulder press", emoji: "🏋️", signal: "lift", direction: 1, unit: "cm",
    hold: "Hold the phone at shoulder height, screen facing you. Press straight up.",
    countAt: 10, resetAt: 4, target: 25, minRepMs: 750, met: 4.0, view: "side",
    tips: {
      tooFast: "Press up for 1 second, lower for 2.",
      partial: "Straighten your arm fully overhead.",
      good: "Solid. Keep your core tight so your back doesn't arch.",
    },
  },
};

export const EXERCISE_LIST: ExerciseConfig[] = Object.values(EXERCISES);
