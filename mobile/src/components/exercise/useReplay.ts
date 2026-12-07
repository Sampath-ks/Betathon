/**
 * Plays recorded sets back through the figure: drives its `progress` and `flash` values from the
 * stored signal, at 1×–4×, looping (rest replay) or once (session replay), with seeking.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSharedValue } from "react-native-reanimated";
import type { ExerciseConfig } from "@/lib/exercise/config";
import { buildTimeline, repsDone, valueAt } from "@/lib/exercise/replay";
import type { SetRecord } from "@/lib/exercise/types";
import type { FlashKind } from "./ExerciseFigure";

export function useReplay(opts: { sets: SetRecord[]; config: ExerciseConfig; speed: number; loop: boolean; autoplay: boolean }) {
  const { sets, config, speed, loop, autoplay } = opts;
  const timeline = useMemo(() => buildTimeline(sets), [sets]);
  const progress = useSharedValue(0);
  const flash = useSharedValue(0);
  const flashKind = useSharedValue<FlashKind>("good");
  const [playing, setPlaying] = useState(autoplay);
  const [posMs, setPosMs] = useState(0);
  const [lastFlag, setLastFlag] = useState<string | null>(null);
  const pos = useRef(0);
  const speedRef = useRef(speed);
  speedRef.current = speed;

  const apply = useCallback(
    (from: number, to: number) => {
      progress.value = valueAt(sets, timeline, to) / config.target;
      for (const r of timeline.reps) {
        if (r.at > from && r.at <= to) {
          flash.value = 1;
          flashKind.value = r.flagged ? "warn" : "good";
          setLastFlag(r.tooFast ? "Too fast" : r.partialRange ? "Go higher" : null);
        }
      }
    },
    [sets, timeline, config.target, progress, flash, flashKind],
  );

  useEffect(() => {
    if (!playing || timeline.durationMs <= 0) return;
    let raf = 0;
    let last = Date.now();
    let lastUi = 0;
    const tick = () => {
      const now = Date.now();
      const from = pos.current;
      let to = from + (now - last) * speedRef.current;
      last = now;
      if (to >= timeline.durationMs) {
        if (loop) {
          apply(from, timeline.durationMs);
          to = 0;
        } else {
          to = timeline.durationMs;
        }
      }
      pos.current = to;
      apply(to < from ? -1 : from, to);
      if (now - lastUi > 60 || to === timeline.durationMs) {
        lastUi = now;
        setPosMs(to);
      }
      if (!loop && to >= timeline.durationMs) {
        setPlaying(false);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, loop, timeline, apply]);

  const seek = useCallback(
    (ms: number) => {
      const to = Math.max(0, Math.min(timeline.durationMs, ms));
      pos.current = to;
      progress.value = valueAt(sets, timeline, to) / config.target;
      setPosMs(to);
      setLastFlag(null);
    },
    [timeline, sets, config.target, progress],
  );

  const play = useCallback(() => {
    if (pos.current >= timeline.durationMs) seek(0);
    setPlaying(true);
  }, [timeline.durationMs, seek]);

  return {
    timeline, progress, flash, flashKind, playing, posMs, lastFlag,
    reps: repsDone(timeline, posMs),
    play,
    pause: () => setPlaying(false),
    seek,
  };
}
