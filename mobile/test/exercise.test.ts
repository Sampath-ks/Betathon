/**
 * Rep counting on simulated sensor data. Run with `npm test` (Node's built-in test runner, which
 * runs TypeScript directly).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EXERCISES, MIN_GAP_MS, STORE_HZ } from "../src/lib/exercise/config.ts";
import { RepDetector } from "../src/lib/exercise/detector.ts";
import { buildTimeline, nextFlagged, repsDone, valueAt } from "../src/lib/exercise/replay.ts";
import { sampleHistory } from "../src/lib/exercise/sampleHistory.ts";
import { simulateSet } from "../src/lib/exercise/simulator.ts";
import type { SimOptions } from "../src/lib/exercise/simulator.ts";
import { buildSession, calories, feedback, formScore, nextTarget } from "../src/lib/exercise/summary.ts";
import type { ExerciseId, MotionSample } from "../src/lib/exercise/types.ts";

const IDS = Object.keys(EXERCISES) as ExerciseId[];

function run(id: ExerciseId, opts: SimOptions = {}) {
  const sim = simulateSet(id, opts);
  const d = new RepDetector(EXERCISES[id]);
  for (const s of sim.samples) d.push(s);
  return { sim, set: d.finish(10) };
}

describe("rep detection on simulated sets", () => {
  for (const id of IDS) {
    describe(EXERCISES[id].name, () => {
      for (const seed of [7, 21, 99]) {
        it(`counts 8 reps with one too fast and one partial (seed ${seed})`, () => {
          const { set } = run(id, { seed, reps: 8, fastRep: 2, partialRep: 5 });
          assert.equal(set.reps.length, 8);
          assert.deepEqual(set.reps.map((r) => r.tooFast), [false, false, true, false, false, false, false, false]);
          assert.deepEqual(set.reps.map((r) => r.partialRange), [false, false, false, false, false, true, false, false]);
        });
      }

      it("counts clean reps with no flags", () => {
        const { set } = run(id, { reps: 5, fastRep: -1, partialRep: -1, seed: 3 });
        assert.equal(set.reps.length, 5);
        assert.equal(set.reps.filter((r) => r.tooFast || r.partialRange).length, 0);
      });

      it("counts nothing when the phone is held still", () => {
        const { set } = run(id, { reps: 0, noise: 0.03 });
        assert.equal(set.reps.length, 0);
      });

      it("counts slow reps", () => {
        const { set } = run(id, { reps: 4, fastRep: -1, partialRep: -1, tempo: 1.6 });
        assert.equal(set.reps.length, 4);
      });
    });
  }
});

describe("detector behaviour", () => {
  it("never counts two reps closer than the minimum gap", () => {
    for (const id of IDS) {
      const { set } = run(id, { seed: 5 });
      for (let i = 1; i < set.reps.length; i++) {
        assert.ok(set.reps[i].end - set.reps[i - 1].end >= MIN_GAP_MS, `${id} rep ${i}`);
      }
    }
  });

  it("ignores movement during the 3-second calibration", () => {
    const d = new RepDetector(EXERCISES.armRaise);
    const frames = [];
    for (let t = 0; t < 2900; t += 20) {
      // Swinging the phone while calibration runs.
      const th = Math.sin(t / 300) * 1.2;
      const s: MotionSample = { t, ax: 0, ay: Math.cos(th), az: Math.sin(th), gx: 0, gy: 0, gz: 0 };
      frames.push(d.push(s));
    }
    assert.ok(frames.every((f) => f.phase === "calibrating" && f.reps === 0));
  });

  it("flags a moving calibration as not steady", () => {
    const d = new RepDetector(EXERCISES.shoulderPress);
    let last;
    for (let t = 0; t <= 3100; t += 20) {
      last = d.push({ t, ax: 0, ay: 1 + 0.3 * Math.sin(t / 80), az: 0, gx: 0, gy: 0, gz: 0 });
    }
    assert.equal(last?.steady, false);
  });

  it("stores the signal downsampled", () => {
    const { set } = run("bicepCurl", { reps: 3 });
    const expected = Math.floor((set.durationMs * STORE_HZ) / 1000) + 1;
    assert.equal(set.hz, STORE_HZ);
    assert.ok(Math.abs(set.values.length - expected) <= 1);
    assert.ok(Math.max(...set.values) > EXERCISES.bicepCurl.target);
  });
});

describe("summary", () => {
  const { set: a } = run("shoulderPress", { seed: 1 });
  const { set: b } = run("shoulderPress", { seed: 2, reps: 6, fastRep: -1, partialRep: -1 });
  const session = buildSession({ exercise: "shoulderPress", sets: [a, b], startedAt: 0, endedAt: 300_000, weightKg: 70 });

  it("adds up reps and penalises flagged reps", () => {
    assert.equal(session.totalReps, 14);
    assert.equal(session.formScore, 100 - 5 - 7);
    assert.equal(formScore([b]), 100);
  });

  it("estimates calories as MET × kg × hours", () => {
    assert.equal(calories("shoulderPress", 70, 3600), 280);
    assert.equal(session.calories, Math.round(4 * 70 * (300 / 3600)));
  });

  it("gives two to four feedback lines", () => {
    const lines = feedback(session, null);
    assert.ok(lines.length >= 2 && lines.length <= 4, lines.join(" | "));
  });

  it("raises the target after a clean workout that hit every set", () => {
    const clean = buildSession({ exercise: "shoulderPress", sets: [b, b].map((s) => ({ ...s, targetReps: 6 })), startedAt: 0, endedAt: 60_000, weightKg: 70 });
    assert.equal(nextTarget(clean), 8);
  });
});

describe("replay timeline", () => {
  const { set: a } = run("armRaise", { seed: 1 });
  const { set: b } = run("armRaise", { seed: 2 });
  const tl = buildTimeline([a, b]);

  it("plays sets back to back", () => {
    assert.equal(tl.offsets[0], 0);
    assert.ok(Math.abs(tl.offsets[1] - a.durationMs) <= 1000 / a.hz);
    assert.equal(tl.reps.length, a.reps.length + b.reps.length);
    assert.equal(repsDone(tl, tl.durationMs), tl.reps.length);
    assert.equal(repsDone(tl, 0), 0);
  });

  it("interpolates the stored signal", () => {
    const peakRep = tl.reps[0];
    const mid = (peakRep.from + peakRep.at) / 2;
    assert.ok(valueAt([a, b], tl, mid) > EXERCISES.armRaise.countAt);
    assert.ok(valueAt([a, b], tl, 0) < EXERCISES.armRaise.resetAt);
  });

  it("skips to flagged reps and wraps around", () => {
    const first = nextFlagged(tl, 0);
    assert.notEqual(first, null);
    const second = nextFlagged(tl, first!);
    assert.ok(second! > first! || second === nextFlagged(tl, -1));
  });
});

describe("sample history", () => {
  it("has two weeks of sessions with reps", () => {
    const h = sampleHistory(70, new Date("2026-12-07T12:00:00"));
    assert.ok(h.length >= 10);
    assert.ok(h.every((s) => s.totalReps > 0 && s.simulated));
    const days = (new Date(h[h.length - 1].date).getTime() - new Date(h[0].date).getTime()) / 86_400_000;
    assert.ok(days >= 11 && days <= 14);
  });
});
