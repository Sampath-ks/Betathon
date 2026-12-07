/**
 * Ties every scan into the Future forecast. Each row is something a scan measured
 * (waist, posture, face tiredness, conditions) with today's value and where the chosen
 * habits take it by the horizon. Effects are deliberately conservative and explainable.
 */
import type { FutureInputs } from "./engine";
import { hasCondition } from "./health";
import type { BodyScan, FaceScan, HealthProfile, Profile } from "./types";

export interface ModelRow {
  key: string;
  label: string;
  source: "Body scan" | "Face scan" | "Health records" | "Profile";
  now: string;
  future: string;
  /** +1 better, -1 worse, 0 about the same. */
  trend: -1 | 0 | 1;
  why: string;
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

export function modelRows(args: {
  profile: Profile;
  scan: BodyScan | null;
  face: FaceScan | null;
  health: HealthProfile | null;
  path: FutureInputs; // the habits they have now
  inputs: FutureInputs; // the habits on the sliders
  days: number;
  weightDeltaKg: number;
}): ModelRow[] {
  const { profile, scan, face, health, path, inputs, days, weightDeltaKg } = args;
  const progress = clamp(days / 90, 0, 1.5);
  const trendOf = (d: number, eps: number): -1 | 0 | 1 => (d > eps ? 1 : d < -eps ? -1 : 0);
  const rows: ModelRow[] = [];

  rows.push({
    key: "weight",
    label: "Weight",
    source: "Profile",
    now: `${profile.weightKg} kg`,
    future: `${Math.round((profile.weightKg + weightDeltaKg) * 10) / 10} kg`,
    trend: trendOf(-weightDeltaKg * (profile.weightKg / (profile.heightCm / 100) ** 2 > 22 ? 1 : -1), 0.3),
    why: "From calories in (sugar, food) against calories out (steps, workouts).",
  });

  if (scan) {
    const m = scan.metrics;
    const waistNow = m.waistHeightRatio * profile.heightCm;
    const waistFut = waistNow + weightDeltaKg; // ~1 cm of waist per kg
    rows.push({
      key: "waist",
      label: "Waist to height",
      source: "Body scan",
      now: `${Math.round(m.waistHeightRatio * 100)}%`,
      future: `${Math.round((waistFut / profile.heightCm) * 100)}%`,
      trend: trendOf(waistNow - waistFut, 0.4),
      why: "Under 50% is the healthy line. Moves about 1 cm per kg gained or lost.",
    });
    const postureFut = clamp(
      m.postureScore + ((inputs.workouts - path.workouts) * 2.5 - (inputs.screen - path.screen) * 3 + inputs.workouts * 0.8) * progress,
      20,
      99,
    );
    rows.push({
      key: "posture",
      label: "Posture",
      source: "Body scan",
      now: `${m.postureScore}`,
      future: `${Math.round(postureFut)}`,
      trend: trendOf(postureFut - m.postureScore, 1),
      why: `Head ${Math.round(m.headForwardDeg)}° forward today. Strength work pulls it back; hours looking down push it forward.`,
    });
  }

  if (face) {
    const fatigueFut = clamp(face.fatigue - (inputs.sleep - path.sleep) * 12 - (path.screen - inputs.screen) * 3, 5, 95);
    rows.push({
      key: "face",
      label: "Face tiredness",
      source: "Face scan",
      now: `${face.fatigue}`,
      future: `${Math.round(fatigueFut)}`,
      trend: trendOf(face.fatigue - fatigueFut, 2),
      why: "Dark circles and puffiness follow sleep within a week or two.",
    });
    const skinIssues = face.concerns.filter((c) => ["acne", "dullness", "oiliness"].includes(c.key));
    if (skinIssues.length) {
      const better = inputs.sugar < path.sugar || inputs.sleep > path.sleep;
      rows.push({
        key: "skin",
        label: "Skin",
        source: "Face scan",
        now: skinIssues.map((c) => c.key.replace("_", " ")).join(", "),
        future: better ? "Clearer" : inputs.sugar > path.sugar ? "More breakouts" : "Same",
        trend: better ? 1 : inputs.sugar > path.sugar ? -1 : 0,
        why: "Sugar spikes and short sleep are the two habits most tied to breakouts and dull skin.",
      });
    }
  }

  if (hasCondition(health, "diabetes_t1", "diabetes_t2", "prediabetes", "pcos")) {
    const score = (inputs.steps - path.steps) / 2000 + (path.sugar - inputs.sugar) / 15 + (inputs.workouts - path.workouts) * 0.5;
    rows.push({
      key: "sugar",
      label: "Blood sugar control",
      source: "Health records",
      now: health!.labs.find((l) => /a1c/i.test(l.name))?.value ? `HbA1c ${health!.labs.find((l) => /a1c/i.test(l.name))!.value}` : "Tracked",
      future: score > 0.5 ? "Improving" : score < -0.5 ? "Worsening" : "Steady",
      trend: score > 0.5 ? 1 : score < -0.5 ? -1 : 0,
      why: "Walking after meals and less sugar are the strongest habit levers on HbA1c.",
    });
  }
  if (hasCondition(health, "hypertension")) {
    const score = (inputs.steps - path.steps) / 3000 + (inputs.sleep - path.sleep) * 0.6 + (inputs.workouts - path.workouts) * 0.4;
    rows.push({
      key: "bp",
      label: "Blood pressure",
      source: "Health records",
      now: health!.labs.find((l) => /pressure|bp/i.test(l.name))?.value ?? "High",
      future: score > 0.5 ? "Lower" : score < -0.5 ? "Higher" : "Same",
      trend: score > 0.5 ? 1 : score < -0.5 ? -1 : 0,
      why: "Regular walking and 7+ hours of sleep each lower blood pressure by a few points.",
    });
  }
  return rows;
}
