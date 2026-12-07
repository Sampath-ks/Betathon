/**
 * Streams motion samples to a callback: from the real accelerometer + gyroscope, or in demo mode
 * from the simulated routine, played back in real time. Either way the samples go through the same
 * detector. Streams are always removed when the hook stops or the screen unmounts.
 */
import { Accelerometer, Gyroscope } from "expo-sensors";
import { useEffect, useRef, useState } from "react";
import { SAMPLE_HZ } from "./config";
import { DEMO_ROUTINE, simulateRoutine } from "./simulator";
import type { RoutineStep } from "./simulator";
import type { MotionSample } from "./types";

export type StreamSource = "sensors" | "demo";

export function useMotionStream(opts: {
  active: boolean;
  source: StreamSource;
  /** Demo mode: changes the simulated routine each time. */
  demoSeed: number;
  /** Demo mode: the routine to play (default: the four-exercise demo). */
  demoSteps?: RoutineStep[];
  onSample: (s: MotionSample) => void;
  /** Demo mode: the simulated set has finished. */
  onDemoEnd?: () => void;
}): { error: string | null } {
  const [error, setError] = useState<string | null>(null);
  const onSample = useRef(opts.onSample);
  const onDemoEnd = useRef(opts.onDemoEnd);
  onSample.current = opts.onSample;
  onDemoEnd.current = opts.onDemoEnd;
  const demoStepsRef = useRef(opts.demoSteps);
  demoStepsRef.current = opts.demoSteps;
  const { active, source, demoSeed } = opts;

  useEffect(() => {
    if (!active) return;
    let cancelled = false;

    if (source === "demo") {
      // Four exercises with pauses between them, one too-fast and one partial rep, so detection,
      // per-exercise coaching and every part of the feedback show up.
      const steps = demoStepsRef.current;
      const samples = steps
        ? simulateRoutine(steps, { seed: demoSeed, noise: 0.02, reference: false })
        : simulateRoutine(DEMO_ROUTINE, { seed: demoSeed, noise: 0.02 });
      const started = Date.now();
      let i = 0;
      const timer = setInterval(() => {
        const elapsed = Date.now() - started;
        while (i < samples.length && samples[i].t <= elapsed) {
          onSample.current({ ...samples[i], t: started + samples[i].t });
          i++;
        }
        if (i >= samples.length) {
          clearInterval(timer);
          if (!cancelled) onDemoEnd.current?.();
        }
      }, 1000 / SAMPLE_HZ);
      return () => {
        cancelled = true;
        clearInterval(timer);
      };
    }

    let gyro = { x: 0, y: 0, z: 0 };
    let clockOffset: number | null = null;
    const subs: { remove: () => void }[] = [];
    (async () => {
      const [accOk, gyroOk] = await Promise.all([Accelerometer.isAvailableAsync(), Gyroscope.isAvailableAsync()]);
      if (cancelled) return;
      if (!accOk) {
        setError("This phone has no accelerometer, so reps can't be counted. Try demo mode.");
        return;
      }
      setError(gyroOk ? null : "No gyroscope: tracking uses the accelerometer only and will be less smooth.");
      const interval = 1000 / SAMPLE_HZ;
      Accelerometer.setUpdateInterval(interval);
      if (gyroOk) {
        Gyroscope.setUpdateInterval(interval);
        subs.push(Gyroscope.addListener((g) => (gyro = g)));
      }
      subs.push(
        Accelerometer.addListener((a) => {
          // The sensor's own timestamp: samples can reach JavaScript in bursts, and the gyroscope
          // maths needs the real time between readings. Shifted onto the wall clock once.
          const sensorMs = typeof a.timestamp === "number" && a.timestamp > 0 ? a.timestamp * 1000 : null;
          if (sensorMs !== null && clockOffset === null) clockOffset = Date.now() - sensorMs;
          const t = sensorMs !== null && clockOffset !== null ? sensorMs + clockOffset : Date.now();
          onSample.current({ t, ax: a.x, ay: a.y, az: a.z, gx: gyro.x, gy: gyro.y, gz: gyro.z });
        }),
      );
    })().catch(() => setError("Couldn't start the motion sensors."));

    return () => {
      cancelled = true;
      subs.forEach((s) => s.remove());
    };
  }, [active, source, demoSeed]);

  return { error };
}
