/**
 * The workout summary from the AI coach: the stats sent (numbers only, never images), the reply's
 * shape, a forgiving parser for that reply, and a rule-based summary from the same stats for when
 * the AI isn't set up or fails. Pure TypeScript so it can be unit-tested.
 */
import type { SessionStats } from "../analysis/session.ts";

export interface CoachSummary {
  headline: string;
  day_summary: string;
  what_went_well: string[];
  what_to_improve: { issue: string; why_it_matters: string; fix: string }[];
  next_workout: { exercise: string; sets: number; reps: number; focus: string };
  recovery_tip: string;
  motivation: string;
}

export type SummarySource = "ai" | "rules";

/** What the AI coach is given: this workout, the user, and the last 7 days. */
export interface SummaryPayload {
  workout: {
    exercise: string;
    sets: number;
    reps: number;
    good_reps: number;
    bad_reps: number;
    form_score: number;
    mistakes: { mistake: string; count: number }[];
    avg_rep_seconds: number;
    too_fast_reps: number;
    hold_seconds?: number;
    good_form_hold_seconds?: number;
    duration_seconds: number;
    calories_estimate: number;
    /** Each exercise recognised in the workout. */
    exercises: { exercise: string; reps: number; good_reps: number; hold_seconds: number; form_score: number }[];
  };
  user: { age?: number; sex?: string; weight_kg?: number; goal?: string };
  last_7_days: { date: string; form_coach_reps: number; form_coach_sessions: number; other_tracked_reps: number }[];
}

export function buildPayload(stats: SessionStats, user: SummaryPayload["user"], last7: SummaryPayload["last_7_days"]): SummaryPayload {
  return {
    workout: {
      exercise: stats.exerciseName,
      sets: stats.sets,
      reps: stats.reps,
      good_reps: stats.goodReps,
      bad_reps: stats.badReps,
      form_score: stats.formScore,
      mistakes: stats.mistakes.slice(0, 6).map((m) => ({ mistake: m.cue, count: m.count })),
      avg_rep_seconds: stats.avgRepSec,
      too_fast_reps: stats.tooFastReps,
      ...(stats.kind === "hold" ? { hold_seconds: stats.holdSec, good_form_hold_seconds: stats.goodHoldSec } : {}),
      duration_seconds: stats.durationSec,
      calories_estimate: stats.calories,
      exercises: (stats.breakdown ?? []).map((b) => ({ exercise: b.name, reps: b.reps, good_reps: b.goodReps, hold_seconds: b.holdSec, form_score: b.formScore })),
    },
    user,
    last_7_days: last7,
  };
}

const text = (v: unknown, max = 400): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
const count = (v: unknown, max: number): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number.parseFloat(v) : NaN;
  return Number.isFinite(n) ? Math.max(0, Math.min(max, Math.round(n))) : 0;
};

/**
 * Reads the AI's reply into a CoachSummary. Accepts the parsed object or raw text (with or without
 * ```json fences); fills gaps with empty values; returns null when there is no usable summary.
 */
export function parseCoachSummary(raw: unknown): CoachSummary | null {
  let data: unknown = raw;
  if (typeof raw === "string") {
    const s = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    const start = s.indexOf("{");
    const end = s.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    try {
      data = JSON.parse(s.slice(start, end + 1));
    } catch {
      return null;
    }
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const o = data as Record<string, unknown>;

  const headline = text(o.headline, 120);
  const day_summary = text(o.day_summary, 600);
  if (!headline && !day_summary) return null;

  const went = Array.isArray(o.what_went_well) ? o.what_went_well.map((x) => text(x, 160)).filter(Boolean).slice(0, 4) : [];
  const improve = Array.isArray(o.what_to_improve)
    ? o.what_to_improve
        .map((x) => {
          if (!x || typeof x !== "object") return null;
          const r = x as Record<string, unknown>;
          const item = { issue: text(r.issue, 120), why_it_matters: text(r.why_it_matters, 240), fix: text(r.fix, 240) };
          return item.issue && item.fix ? item : null;
        })
        .filter((x): x is CoachSummary["what_to_improve"][number] => x !== null)
        .slice(0, 3)
    : [];
  const nw = o.next_workout && typeof o.next_workout === "object" ? (o.next_workout as Record<string, unknown>) : {};

  return {
    headline: headline || "Workout reviewed",
    day_summary,
    what_went_well: went,
    what_to_improve: improve,
    next_workout: { exercise: text(nw.exercise, 60), sets: count(nw.sets, 10), reps: count(nw.reps, 100), focus: text(nw.focus, 200) },
    recovery_tip: text(o.recovery_tip, 300),
    motivation: text(o.motivation, 200),
  };
}

const WHY: Record<string, string> = {
  "Go lower": "Full depth works the muscles through their whole range and builds more strength.",
  "Curl all the way up": "The top of the curl is where the biceps work hardest.",
  "Push all the way up": "Finishing each rep trains the full range and keeps the joints moving well.",
  "Stand all the way up": "Standing tall at the top resets your posture for the next rep.",
  "Straighten your arms at the bottom": "A full stretch at the bottom makes every rep count.",
  "Bring your hands back to your shoulders": "A full range builds strength through the whole movement.",
  "Keep your back straight": "A neutral spine spreads the load safely and protects your lower back.",
  "Keep your chest up": "A tall chest keeps the weight over your feet and eases your lower back.",
  "Hips up": "Sagging hips put strain on the lower back and switch the core off.",
  "Lower your hips a little": "Piked hips take the work away from your core.",
  "Elbows at your sides": "Tucked elbows keep the work on the target muscle, not the shoulders.",
  "Don't swing, keep your body still": "Swinging uses momentum instead of muscle.",
  "Slow down": "Slower reps keep tension on the muscle and give you control.",
};

const FIX: Record<string, string> = {
  "Go lower": "Aim to sink a little deeper each rep, even if it means fewer reps.",
  "Curl all the way up": "Squeeze your hands right up to your shoulders before lowering.",
  "Push all the way up": "Straighten your arms fully at the top of every rep.",
  "Stand all the way up": "Squeeze your glutes and stand fully upright between reps.",
  "Straighten your arms at the bottom": "Let your arms hang straight for a moment between curls.",
  "Bring your hands back to your shoulders": "Lower the weights all the way to shoulder height each time.",
  "Keep your back straight": "Brace your stomach and keep your head in line with your spine.",
  "Keep your chest up": "Push your hips back and keep your chest proud as you go down.",
  "Hips up": "Squeeze your glutes and stomach to lift your hips into a straight line.",
  "Lower your hips a little": "Drop your hips until shoulders, hips and ankles line up.",
  "Elbows at your sides": "Pin your elbows to your ribs; only your forearms should move.",
  "Don't swing, keep your body still": "Use a lighter weight and keep your torso still.",
  "Slow down": "Count two seconds down and one second up.",
};

/** "6 squats", "1 push-up", "4 shoulder presses". */
function repsOf(n: number, name: string): string {
  const lower = name.toLowerCase();
  return `${n} ${n === 1 ? lower : lower.endsWith("s") ? `${lower}es` : `${lower}s`}`;
}

/** "6 squats and 4 bicep curls, plus a 30s plank". */
function whatWasDone(stats: SessionStats): string {
  const parts = (stats.breakdown ?? []).map((b) => (b.reps ? repsOf(b.reps, b.name) : `a ${b.holdSec}s ${b.name.toLowerCase()}`));
  if (parts.length === 0) return repsOf(stats.reps, stats.exerciseName);
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** A summary written from the stats by rules, used when the AI coach isn't available. */
export function ruleSummary(stats: SessionStats, last7Reps = 0): CoachSummary {
  const hold = stats.kind === "hold";
  const name = stats.exerciseName.toLowerCase();
  const done = whatWasDone(stats);
  const score = stats.formScore;
  const quality = score >= 85 ? "Great form" : score >= 65 ? "Solid work" : "A good start";
  const headline = hold ? `${quality}: a ${stats.holdSec}s ${name}` : `${quality}: ${done}`;
  const day_summary = hold
    ? `You held your ${name} for ${stats.holdSec} seconds, ${stats.goodHoldSec} of them with good form (form score ${score}).`
    : stats.reps === 0
      ? `No full reps were counted this time. Check the setup tips and try again.`
      : `You did ${done}, ${stats.goodReps} of ${stats.reps} reps with good form, for a form score of ${score}. About ${Math.max(1, Math.round(stats.calories))} kcal.`;

  const went: string[] = [];
  if (!hold && stats.goodReps > 0) went.push(`${stats.goodReps} clean rep${stats.goodReps === 1 ? "" : "s"}`);
  if (hold && stats.goodHoldSec > 0) went.push(`${stats.goodHoldSec}s with a straight body line`);
  if (!hold && stats.reps > 0 && stats.tooFastReps === 0) went.push(`Controlled tempo, about ${stats.avgRepSec}s per rep`);
  if (score >= 85) went.push("Consistent form throughout");
  if (last7Reps > 0) went.push(`${last7Reps + stats.reps} reps across the last 7 days`);
  if (!went.length) went.push("You showed up and started, which is the hardest part");

  const improve = stats.mistakes.slice(0, 3).map((m) => ({
    issue: `${m.cue} (${m.count}×)`,
    why_it_matters: WHY[m.cue] ?? "Better form makes each rep more effective.",
    fix: FIX[m.cue] ?? m.cue,
  }));

  const nextReps = hold ? Math.max(20, stats.holdSec + 10) : score >= 85 ? stats.reps + 2 : Math.max(5, stats.reps);
  return {
    headline,
    day_summary,
    what_went_well: went.slice(0, 3),
    what_to_improve: improve,
    next_workout: {
      exercise: (stats.breakdown ?? []).find((b) => b.exercise === stats.exercise)?.name ?? stats.exerciseName,
      sets: hold ? 3 : Math.max(2, Math.min(4, (stats.sets || 1) + 1)),
      reps: nextReps,
      focus: improve[0] ? improve[0].fix : hold ? "Hold a little longer with the same straight line" : "Keep the same clean form with a couple more reps",
    },
    recovery_tip: "Drink some water and stretch the muscles you worked for a minute or two.",
    motivation: score >= 85 ? "That's quality work. Keep it up!" : "Every rep teaches your body. You'll feel the difference soon.",
  };
}
