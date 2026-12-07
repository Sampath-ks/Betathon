/**
 * Decides which coaching cue to give, so the user hears one clear thing at a time:
 * - only one cue on screen at once, held long enough to read;
 * - the same cue at most once every 5 s;
 * - a short gap between any two cues, so they don't pile up.
 */

export type CueKind = "fix" | "praise" | "info";

export interface Cue {
  text: string;
  kind: CueKind;
  /** When it was given (ms). */
  at: number;
}

export const SAME_CUE_GAP_MS = 5000;
export const ANY_CUE_GAP_MS = 1800;
export const CUE_SHOW_MS = 2600;

export class CueManager {
  private last: Cue | null = null;
  private readonly lastByText = new Map<string, number>();

  /** Offers a cue; returns it if it should be given now, else null. `urgent` skips the gap between cues. */
  offer(text: string, kind: CueKind, now: number, urgent = false): Cue | null {
    const prev = this.lastByText.get(text);
    if (prev !== undefined && now - prev < SAME_CUE_GAP_MS) return null;
    if (!urgent && this.last && now - this.last.at < ANY_CUE_GAP_MS) return null;
    const cue: Cue = { text, kind, at: now };
    this.last = cue;
    this.lastByText.set(text, now);
    return cue;
  }

  /** The cue to show on screen at `now`, if one is still fresh. */
  current(now: number): Cue | null {
    return this.last && now - this.last.at < CUE_SHOW_MS ? this.last : null;
  }

  reset(): void {
    this.last = null;
    this.lastByText.clear();
  }
}
