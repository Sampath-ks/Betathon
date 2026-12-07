/** Replay timeline: a workout's sets played back to back, without the rests. Pure functions. */
import type { RepEvent, SetRecord } from "./types.ts";

export interface TimelineRep extends RepEvent {
  set: number;
  /** Position in the set. */
  index: number;
  /** When the rep is counted, in timeline ms. */
  at: number;
  /** When the rep started, in timeline ms. */
  from: number;
  flagged: boolean;
}

export interface Timeline {
  durationMs: number;
  /** Where each set starts in the timeline. */
  offsets: number[];
  reps: TimelineRep[];
}

export function buildTimeline(sets: SetRecord[]): Timeline {
  const offsets: number[] = [];
  const reps: TimelineRep[] = [];
  let cursor = 0;
  sets.forEach((s, set) => {
    offsets.push(cursor);
    s.reps.forEach((r, index) => {
      reps.push({ ...r, set, index, at: cursor + r.end, from: cursor + r.start, flagged: r.tooFast || r.partialRange });
    });
    cursor += setLength(s);
  });
  return { durationMs: cursor, offsets, reps };
}

function setLength(s: SetRecord): number {
  return Math.max(s.durationMs, ((s.values.length - 1) * 1000) / s.hz, 0);
}

/** Which set a timeline position falls in. */
export function setAt(tl: Timeline, ms: number): number {
  let i = 0;
  while (i + 1 < tl.offsets.length && tl.offsets[i + 1] <= ms) i++;
  return i;
}

/** The signal at a timeline position, interpolated between stored samples. */
export function valueAt(sets: SetRecord[], tl: Timeline, ms: number): number {
  if (!sets.length) return 0;
  const i = setAt(tl, ms);
  const s = sets[i];
  if (!s.values.length) return 0;
  const pos = (Math.max(0, ms - tl.offsets[i]) * s.hz) / 1000;
  const a = Math.min(s.values.length - 1, Math.floor(pos));
  const b = Math.min(s.values.length - 1, a + 1);
  const f = Math.min(1, pos - a);
  return s.values[a] + (s.values[b] - s.values[a]) * f;
}

/** How many reps have been counted by a timeline position. */
export function repsDone(tl: Timeline, ms: number): number {
  let n = 0;
  for (const r of tl.reps) if (r.at <= ms) n++;
  return n;
}

/** The last rep counted at or before a position, if it was counted within `windowMs`. */
export function recentRep(tl: Timeline, ms: number, windowMs: number): TimelineRep | null {
  let found: TimelineRep | null = null;
  for (const r of tl.reps) {
    if (r.at <= ms && ms - r.at <= windowMs) found = r;
  }
  return found;
}

/** The next flagged rep after a position, wrapping around to the first. Returns where to seek. */
export function nextFlagged(tl: Timeline, ms: number, leadMs = 400): number | null {
  const flagged = tl.reps.filter((r) => r.flagged);
  if (!flagged.length) return null;
  const next = flagged.find((r) => r.from - leadMs > ms + 50) ?? flagged[0];
  return Math.max(0, next.from - leadMs);
}
