/**
 * Asks the AI coach (Gemini, through the app's server, which holds the API key) for the workout
 * summary. Never throws: if the AI isn't set up or the call fails, the rule-based summary from the
 * same stats is returned instead.
 */
import { parseCoachSummary, ruleSummary } from "./summary";
import type { CoachSummary, SummaryPayload, SummarySource } from "./summary";
import type { SessionStats } from "../analysis/session";

const TIMEOUT_MS = 35000;

export async function fetchCoachSummary(
  serverUrl: string,
  stats: SessionStats,
  payload: SummaryPayload,
): Promise<{ summary: CoachSummary; source: SummarySource }> {
  const last7Reps = payload.last_7_days.reduce((n, d) => n + d.form_coach_reps, 0);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${serverUrl}/api/form-coach-summary`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const body = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${body.slice(0, 160)}`);
    const summary = parseCoachSummary(body);
    if (!summary) throw new Error("Unreadable summary");
    return { summary, source: "ai" };
  } catch (e) {
    console.log(`[form-coach] AI summary unavailable, using rules: ${e instanceof Error ? e.message : String(e)}`);
    return { summary: ruleSummary(stats, last7Reps), source: "rules" };
  } finally {
    clearTimeout(timer);
  }
}
