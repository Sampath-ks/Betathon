/** Automatic exercise recognition on simulated routines. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AutoTracker } from "../src/lib/exercise/auto.ts";
import type { AutoEvent } from "../src/lib/exercise/auto.ts";
import { DEMO_ROUTINE, simulateRoutine } from "../src/lib/exercise/simulator.ts";
import type { Grip, RoutineStep } from "../src/lib/exercise/simulator.ts";

function track(steps: RoutineStep[], seed: number, noise?: number, grip?: Grip) {
  const tr = new AutoTracker();
  const events: AutoEvent[] = [];
  for (const s of simulateRoutine(steps, { seed, noise, grip })) events.push(...tr.push(s).events);
  return { bouts: tr.finish(), events };
}

const summary = (steps: RoutineStep[]) => steps.map((s) => `${s.exercise}:${s.reps}`).join(" ");

describe("auto tracking", () => {
  const routines: [string, RoutineStep[]][] = [
    ["the demo routine", DEMO_ROUTINE],
    ["all four with pauses", [
      { exercise: "armRaise", reps: 6 }, { exercise: "bicepCurl", reps: 6 },
      { exercise: "lateralRaise", reps: 6 }, { exercise: "shoulderPress", reps: 6 },
    ]],
    ["quick switches", [
      { exercise: "shoulderPress", reps: 5, restMs: 1500 }, { exercise: "lateralRaise", reps: 5, restMs: 1500 },
      { exercise: "bicepCurl", reps: 5, restMs: 1500 },
    ]],
  ];
  for (const [name, steps] of routines) {
    for (const seed of [3, 8, 13]) {
      it(`recognises ${name} (seed ${seed})`, () => {
        const { bouts } = track(steps, seed);
        assert.equal(bouts.map((b) => `${b.exercise}:${b.record.reps.length}`).join(" "), summary(steps));
      });
    }
  }

  it("copes with noisier sensors", () => {
    const { bouts } = track(DEMO_ROUTINE, 5, 0.02);
    assert.equal(bouts.map((b) => `${b.exercise}:${b.record.reps.length}`).join(" "), summary(DEMO_ROUTINE));
  });

  for (const turnDeg of [90, -60, 180]) {
    it(`works however the phone is turned in the hand (${turnDeg}°)`, () => {
      const { bouts } = track(DEMO_ROUTINE, 4, undefined, { turnDeg });
      assert.equal(bouts.map((b) => `${b.exercise}:${b.record.reps.length}`).join(" "), summary(DEMO_ROUTINE));
    });
  }

  for (const rollDeg of [90, -90, 45]) {
    it(`learns forward from the first raise, even with the screen facing forward (roll ${rollDeg}°)`, () => {
      const { bouts } = track(DEMO_ROUTINE, 5, undefined, { rollDeg, turnDeg: 30 });
      assert.equal(bouts.map((b) => `${b.exercise}:${b.record.reps.length}`).join(" "), summary(DEMO_ROUTINE));
    });
  }

  it("tells a full curl from a shoulder-height raise by the angle", () => {
    const steps: RoutineStep[] = [
      { exercise: "armRaise", reps: 5, fastRep: -1, partialRep: -1 },
      { exercise: "bicepCurl", reps: 5, fastRep: -1, partialRep: -1 },
      { exercise: "armRaise", reps: 5, fastRep: -1, partialRep: -1 },
    ];
    const { bouts } = track(steps, 7);
    assert.equal(bouts.map((b) => `${b.exercise}:${b.record.reps.length}`).join(" "), summary(steps));
  });

  it("measures the arm angle (not under-read by the swing)", () => {
    const { bouts } = track([{ exercise: "armRaise", reps: 4, fastRep: -1, partialRep: -1 }], 3);
    // Simulated raises reach about 85–95°.
    for (const r of bouts[0].record.reps) assert.ok(r.peak > 78 && r.peak < 100, `peak ${r.peak}`);
  });

  it("keeps counting when the grip settles differently after calibration", () => {
    const { bouts } = track(DEMO_ROUTINE, 6, undefined, { shiftDeg: 22 });
    assert.equal(bouts.map((b) => `${b.exercise}:${b.record.reps.length}`).join(" "), summary(DEMO_ROUTINE));
  });

  it("finds nothing when the phone is held still", () => {
    const { bouts } = track([{ exercise: "armRaise", reps: 0 }], 2, 0.03);
    assert.equal(bouts.length, 0);
  });

  it("announces each bout and flags its form", () => {
    const { bouts, events } = track(DEMO_ROUTINE, 9);
    // Every bout but the last ends on its own after a quiet spell; finishing closes the last one.
    assert.equal(events.filter((e) => e.kind === "boutEnd").length, DEMO_ROUTINE.length - 1);
    assert.equal(bouts.length, DEMO_ROUTINE.length);
    const curls = bouts[0].record;
    assert.equal(curls.reps.filter((r) => r.tooFast).length, 1);
    const laterals = bouts[1].record;
    assert.equal(laterals.reps.filter((r) => r.partialRange).length, 1);
    // Each bout's stored signal covers its reps.
    for (const b of bouts) assert.ok(b.record.reps.every((r) => r.end <= b.record.durationMs));
  });
});
