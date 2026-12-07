import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ArmTracker } from "../src/lib/exercise/arms.ts";
import { simulateRoutine } from "../src/lib/exercise/simulator.ts";
import type { RoutineStep } from "../src/lib/exercise/simulator.ts";

const TEACH: RoutineStep[] = [
  { exercise: "bicepCurl", reps: 3, fastRep: -1, partialRep: -1 },
  { exercise: "armRaise", reps: 3, fastRep: -1, partialRep: -1 },
];

function run(steps: RoutineStep[], seed: number, grip = {}, profile: ConstructorParameters<typeof ArmTracker>[0] = null) {
  const tr = new ArmTracker(profile);
  let taught = false;
  for (const s of simulateRoutine(steps, { seed, noise: 0.02, grip, reference: false })) {
    if (tr.push(s).events.some((e) => e.kind === "taught")) taught = true;
  }
  return { bouts: tr.finish().map((b) => `${b.exercise}:${b.record.reps.length}`).join(" "), taught, profile: tr.learned };
}

describe("arms tracker (learned curl and raise)", () => {
  for (const grip of [{}, { rollDeg: 90 }, { turnDeg: 120, rollDeg: -60 }]) {
    it(`runs round after round: 3 curls, 3 raises, ... (grip ${JSON.stringify(grip)})`, () => {
      const c = { fastRep: -1, partialRep: -1 };
      const steps: RoutineStep[] = [...TEACH, { exercise: "bicepCurl", reps: 3, ...c }, { exercise: "armRaise", reps: 3, ...c }, { exercise: "bicepCurl", reps: 2, ...c }];
      const r = run(steps, 3, grip);
      assert.ok(r.taught);
      assert.equal(r.bouts, "bicepCurl:3 armRaise:3 bicepCurl:3 armRaise:3 bicepCurl:2");
    });
  }

  it("uses a saved profile without teaching again", () => {
    const first = run(TEACH, 5);
    assert.ok(first.profile);
    const steps: RoutineStep[] = [{ exercise: "armRaise", reps: 5 }, { exercise: "bicepCurl", reps: 5 }];
    assert.equal(run(steps, 9, {}, first.profile).bouts, "armRaise:5 bicepCurl:5");
  });
});
