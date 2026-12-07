/**
 * Muscle hotspots on the body plates (assets/body/skin.jpg + muscle.jpg, 900x1592).
 * x / y are fractions of the image size, measured on the generated figure.
 * Each muscle is tied to a habit BodyVerse tracks, so the reveal explains the twin.
 */
import type { DayLog } from "./types";

export const BODY_ASPECT = 1592 / 900; // height / width of the plates

export interface Muscle {
  id: string;
  name: string; // anatomical name
  role: string; // what it does, short
  habit: string; // how daily habits shape it
  x: number;
  y: number;
  /** Live line for the twin screen, built from today's tracked data. */
  live?: (d: DayLog) => string;
}

export const MUSCLES: Muscle[] = [
  {
    id: "neck", name: "Sternocleidomastoid", role: "Turns and holds the head", x: 0.465, y: 0.17,
    habit: "Looking down at a phone loads it with up to 27 kg.",
    live: (d) => (d.screenMin ? `${Math.round(d.screenMin / 60)}h of screen time today` : "No screen time logged yet"),
  },
  {
    id: "deltoid", name: "Deltoid", role: "Lifts and rotates the arm", x: 0.3, y: 0.245,
    habit: "Weakens with long sitting; rebuilt by any pushing or carrying.",
    live: (d) => (d.workoutMin ? `${d.workoutMin} min of workout today` : "No workout yet today"),
  },
  {
    id: "pec", name: "Pectoralis Major", role: "Pushing · posture", x: 0.41, y: 0.25,
    habit: "Hours of slouching shorten it and round the shoulders inward.",
    live: (d) => (d.workoutMin ? `Trained ${d.workoutMin} min today` : "Resting today"),
  },
  {
    id: "biceps", name: "Biceps Brachii", role: "Bends the elbow", x: 0.295, y: 0.315,
    habit: "Grows with protein and repeated load, shrinks without either.",
    live: (d) => `${Math.round(d.meals.reduce((s, m) => s + m.items.reduce((a, i) => a + i.protein, 0), 0))} g protein eaten today`,
  },
  {
    id: "forearm", name: "Forearm Flexors", role: "Grip · fingers", x: 0.225, y: 0.41,
    habit: "Scrolling keeps them tense for hours.",
    live: (d) => (d.screenMin ? `${d.screenMin} min holding a phone` : "Grip at rest"),
  },
  {
    id: "abs", name: "Rectus Abdominis", role: "Core · breathing · posture", x: 0.5, y: 0.335,
    habit: "Switches off when you sit for long stretches.",
    live: (d) => (d.activeMin ? `${d.activeMin} active minutes from the motion sensor` : "Mostly still so far today"),
  },
  {
    id: "oblique", name: "External Oblique", role: "Twisting · side bending", x: 0.6, y: 0.37,
    habit: "Every walk works it gently with each stride.",
    live: (d) => `${d.steps.toLocaleString()} strides' worth of rotation`,
  },
  {
    id: "quad", name: "Quadriceps", role: "Walking · stairs · standing up", x: 0.385, y: 0.6,
    habit: "Your largest muscle. Steps keep it strong and burning sugar.",
    live: (d) => `${d.steps.toLocaleString()} steps today`,
  },
  {
    id: "calf", name: "Gastrocnemius", role: "Every step starts here", x: 0.61, y: 0.78,
    habit: "Pumps blood back to the heart. Sitting all day lets it pool.",
    live: (d) => `${d.steps.toLocaleString()} pushes off the ground today`,
  },
];

/** Index of the nearest muscle to a point (fractions), or -1 if none is close. Runs on the UI thread. */
export function nearestMuscle(nx: number, ny: number, muscles: { x: number; y: number }[], maxDist = 0.075): number {
  "worklet";
  let best = -1;
  let bestD = maxDist;
  for (let i = 0; i < muscles.length; i++) {
    const dx = nx - muscles[i].x;
    const dy = (ny - muscles[i].y) * BODY_ASPECT; // compare in real proportions
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}
