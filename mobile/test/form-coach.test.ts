import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { angleAt, leanFromVertical, offsetFromLine } from "../src/features/form-coach/analysis/angles.ts";
import { CueManager } from "../src/features/form-coach/analysis/cues.ts";
import { FORM_EXERCISES } from "../src/features/form-coach/analysis/exercises.ts";
import { checkPosition } from "../src/features/form-coach/analysis/positioning.ts";
import { RepCounter } from "../src/features/form-coach/analysis/reps.ts";
import { FormCoachSession } from "../src/features/form-coach/analysis/session.ts";
import { buildPayload, parseCoachSummary, ruleSummary } from "../src/features/form-coach/ai/summary.ts";
import { J, coverMap, mirrorPose, visibleWindow } from "../src/features/form-coach/pose/landmarks.ts";
import type { Lm, Pose } from "../src/features/form-coach/pose/landmarks.ts";

const near = (a: number, b: number, tol = 0.5) => assert.ok(Math.abs(a - b) <= tol, `${a} ≈ ${b}`);

/** An empty pose: every landmark unseen. */
function blank(): Lm[] {
  return Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, v: 0 }));
}

function set(p: Lm[], i: number, x: number, y: number, v = 0.95) {
  p[i] = { x, y, v };
}

/**
 * A side-on squatter in screen coordinates (square frame), knee angle `knee`°, shin vertical.
 * `scale` shrinks/grows the body, `dx` shifts it sideways, `lean` tilts the trunk forward (°).
 */
function squatPose(knee: number, o: { scale?: number; dx?: number; lean?: number; front?: boolean } = {}): Pose {
  const s = o.scale ?? 1;
  const cx = 0.5 + (o.dx ?? 0);
  const p = blank();
  const ankle = { x: cx, y: 0.5 + 0.4 * s };
  const kneeP = { x: cx, y: ankle.y - 0.2 * s };
  const r = (knee * Math.PI) / 180;
  const hip = { x: kneeP.x + 0.2 * s * Math.sin(r), y: kneeP.y + 0.2 * s * Math.cos(r) };
  const l = ((o.lean ?? 0) * Math.PI) / 180;
  const sh = { x: hip.x - 0.25 * s * Math.sin(l), y: hip.y - 0.25 * s * Math.cos(l) };
  const w = o.front ? 0.08 * s : 0;
  for (const [side, off] of [["l", -w], ["r", w]] as const) {
    const L = side === "l";
    set(p, L ? J.lAnkle : J.rAnkle, ankle.x + off, ankle.y);
    set(p, L ? J.lHeel : J.rHeel, ankle.x + off - 0.02 * s, ankle.y + 0.01 * s);
    set(p, L ? J.lFoot : J.rFoot, ankle.x + off + 0.05 * s, ankle.y + 0.02 * s);
    set(p, L ? J.lKnee : J.rKnee, kneeP.x + off, kneeP.y);
    set(p, L ? J.lHip : J.rHip, hip.x + off, hip.y);
    set(p, L ? J.lShoulder : J.rShoulder, sh.x + off * 2, sh.y);
    set(p, L ? J.lElbow : J.rElbow, sh.x + off * 2, sh.y + 0.13 * s);
    set(p, L ? J.lWrist : J.rWrist, sh.x + off * 2, sh.y + 0.25 * s);
  }
  set(p, J.nose, sh.x, sh.y - 0.08 * s);
  return p;
}

/** Front-on curler: elbow angle `elbow`°, upper arms hanging straight down. */
function curlPose(elbow: number, o: { flare?: number } = {}): Pose {
  const p = squatPose(178, { front: true });
  for (const [sh, el, wr, m] of [[J.lShoulder, J.lElbow, J.lWrist, -1], [J.rShoulder, J.rElbow, J.rWrist, 1]] as const) {
    // Upper arm hanging down, flared outward by `flare`°.
    const u = { x: Math.sin((((o.flare ?? 0) * Math.PI) / 180) * m), y: Math.cos(((o.flare ?? 0) * Math.PI) / 180) };
    const e = { x: p[sh].x + 0.13 * u.x, y: p[sh].y + 0.13 * u.y };
    set(p, el, e.x, e.y);
    // Forearm turned inward from the upper arm so the elbow angle is `elbow`°.
    const phi = (m * (180 - elbow) * Math.PI) / 180;
    const d = { x: u.x * Math.cos(phi) - u.y * Math.sin(phi), y: u.x * Math.sin(phi) + u.y * Math.cos(phi) };
    set(p, wr, e.x + 0.12 * d.x, e.y + 0.12 * d.y);
  }
  return p;
}

/** Plays a pose sequence into a session at 30 fps (frames are mirrored back so the session's mirror cancels). */
function play(session: FormCoachSession, poses: Pose[], t0: number, opts: { brightness?: number } = {}) {
  const out = [];
  let t = t0;
  for (const pose of poses) {
    out.push(session.push({ t, pose: mirrorPose(pose), frameW: 1000, frameH: 1000, brightness: opts.brightness ?? 120 }));
    t += 33;
  }
  return { views: out, t };
}

/** Holds a knee angle for `ms`, then moves smoothly between angles. */
function hold(make: (a: number) => Pose, angle: number, ms: number): Pose[] {
  return Array.from({ length: Math.round(ms / 33) }, () => make(angle));
}
function move(make: (a: number) => Pose, from: number, to: number, ms: number): Pose[] {
  const n = Math.max(2, Math.round(ms / 33));
  return Array.from({ length: n }, (_, i) => make(from + ((to - from) * (i + 1)) / n));
}
function reps(make: (a: number) => Pose, top: number, bottom: number, count: number, ms = 2000): Pose[] {
  const out: Pose[] = [];
  for (let i = 0; i < count; i++) out.push(...move(make, top, bottom, ms / 2), ...move(make, bottom, top, ms / 2), ...hold(make, top, 300));
  return out;
}

describe("form coach: angle math", () => {
  it("measures joint angles", () => {
    near(angleAt({ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }), 90);
    near(angleAt({ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 2 }), 180);
    near(angleAt({ x: 1, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 }), 45);
    assert.ok(Number.isNaN(angleAt({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 1 })));
  });
  it("corrects for a non-square frame", () => {
    // In a frame half as wide as it is tall, 0.5 across is as long as 0.25 down: a 45° diagonal.
    near(angleAt({ x: 0.5, y: 0 }, { x: 0, y: 0 }, { x: 0.5, y: 0.25 }, 0.5), 45);
  });
  it("measures lean from vertical", () => {
    near(leanFromVertical({ x: 0, y: 0 }, { x: 0, y: 1 }), 0);
    near(leanFromVertical({ x: 0, y: 0 }, { x: 1, y: 1 }), 45);
  });
  it("tells sagging hips from piked hips", () => {
    assert.ok(offsetFromLine({ x: 0, y: 0.5 }, { x: 1, y: 0.5 }, { x: 0.5, y: 0.6 }) > 0);
    assert.ok(offsetFromLine({ x: 1, y: 0.5 }, { x: 0, y: 0.5 }, { x: 0.5, y: 0.6 }) > 0);
    assert.ok(offsetFromLine({ x: 0, y: 0.5 }, { x: 1, y: 0.5 }, { x: 0.5, y: 0.4 }) < 0);
  });
});

describe("form coach: screen mapping", () => {
  it("maps a 4:3 landscape frame onto a portrait view with cover", () => {
    const map = coverMap(640, 480, 360, 720);
    const [cx, cy] = map(0.5, 0.5);
    near(cx, 180);
    near(cy, 360);
    const win = visibleWindow(640, 480, 360, 720);
    near(win.y0, 0, 1e-9);
    near(win.y1, 1, 1e-9);
    assert.ok(win.x0 > 0.3 && win.x1 < 0.7);
  });
  it("mirrors x only", () => {
    const m = mirrorPose([{ x: 0.2, y: 0.3, v: 1 }]);
    near(m[0].x, 0.8, 1e-9);
    near(m[0].y, 0.3, 1e-9);
  });
});

describe("form coach: rep counting", () => {
  const squat = FORM_EXERCISES.squat.reps!;
  const run = (c: RepCounter, angles: number[], dt = 50) => {
    const out = [];
    let t = 0;
    for (const a of angles) {
      const r = c.push(t, a);
      if (r) out.push(r);
      t += dt;
    }
    return out;
  };
  const sweep = (from: number, to: number, n = 20) => Array.from({ length: n }, (_, i) => from + ((to - from) * (i + 1)) / n);

  it("counts a full squat as a good rep", () => {
    const r = run(new RepCounter(squat), [...sweep(170, 85), ...sweep(85, 170)]);
    assert.equal(r.length, 1);
    assert.ok(r[0].reachedTarget && r[0].returned && r[0].good);
    assert.equal(r[0].extreme, 85);
  });
  it("flags a shallow rep", () => {
    const r = run(new RepCounter(squat), [...sweep(170, 125), ...sweep(125, 170)]);
    assert.equal(r.length, 1);
    assert.equal(r[0].reachedTarget, false);
    assert.equal(r[0].good, false);
  });
  it("ignores noise around the thresholds", () => {
    const jitter = Array.from({ length: 60 }, (_, i) => 150 + (i % 2 ? 6 : -6));
    assert.equal(run(new RepCounter(squat), jitter).length, 0);
  });
  it("flags a rep that turns back before standing up, then counts the next", () => {
    const r = run(new RepCounter(squat), [...sweep(170, 90), ...sweep(90, 150), ...sweep(150, 90), ...sweep(90, 170)]);
    assert.equal(r.length, 2);
    assert.equal(r[0].returned, false);
    assert.equal(r[1].returned, true);
  });
  it("flags a too-fast rep", () => {
    const r = run(new RepCounter(squat), [...sweep(170, 85, 6), ...sweep(85, 170, 6)]);
    assert.equal(r[0].tooFast, true);
  });
  it("counts shoulder presses, which open the elbow", () => {
    const r = run(new RepCounter(FORM_EXERCISES.press.reps!), [...sweep(85, 170), ...sweep(170, 85), ...sweep(85, 140), ...sweep(140, 85)]);
    assert.equal(r.length, 2);
    assert.equal(r[0].reachedTarget, true);
    assert.equal(r[1].reachedTarget, false);
  });
  it("records faults seen during the rep", () => {
    const c = new RepCounter(squat);
    run(c, sweep(170, 100));
    c.addFault("chestUp");
    const r = run(c, sweep(100, 170));
    assert.deepEqual(r[0].faults, ["chestUp"]);
    assert.equal(r[0].good, false);
  });
});

describe("form coach: positioning", () => {
  const squat = FORM_EXERCISES.squat;
  it("is ok for a well-placed side-on squatter", () => {
    assert.equal(checkPosition(squatPose(175), squat, 1, 120).code, "ok");
  });
  it("asks for light, then for a person", () => {
    assert.equal(checkPosition(squatPose(175), squat, 1, 20).code, "dark");
    assert.equal(checkPosition(null, squat, 1, 120).code, "noPerson");
  });
  it("asks to move back when too close and closer when too far", () => {
    assert.equal(checkPosition(squatPose(175, { scale: 1.25 }), squat, 1, null).code, "moveBack");
    assert.equal(checkPosition(squatPose(175, { scale: 0.45 }), squat, 1, null).code, "moveCloser");
  });
  it("asks to move left or right toward the centre", () => {
    assert.equal(checkPosition(squatPose(175, { dx: -0.32 }), squat, 1, null).code, "moveRight");
    assert.equal(checkPosition(squatPose(175, { dx: 0.32 }), squat, 1, null).code, "moveLeft");
  });
  it("says when it can't see the feet", () => {
    const p = squatPose(175);
    for (const i of [J.lAnkle, J.rAnkle, J.lHeel, J.rHeel, J.lFoot, J.rFoot]) p[i] = { ...p[i], v: 0.1 };
    assert.equal(checkPosition(p, squat, 1, null).code, "noFeet");
  });
  it("asks to raise the phone when the head is cut off", () => {
    const p = squatPose(175);
    p[J.nose] = { ...p[J.nose], v: 0.1 };
    assert.equal(checkPosition(p, squat, 1, null).code, "raisePhone");
  });
  it("checks which way the user faces", () => {
    assert.equal(checkPosition(squatPose(175, { front: true }), squat, 1, null).code, "turnSideways");
    assert.equal(checkPosition(squatPose(175), FORM_EXERCISES.curl, 1, null).code, "faceCamera");
    assert.equal(checkPosition(curlPose(170), FORM_EXERCISES.curl, 1, null).code, "ok");
  });
});

describe("form coach: cues", () => {
  it("gives the same cue at most once per 5 s and one cue at a time", () => {
    const c = new CueManager();
    assert.ok(c.offer("Go lower", "fix", 0));
    assert.equal(c.offer("Go lower", "fix", 3000), null);
    assert.equal(c.offer("Slow down", "fix", 1000), null);
    assert.ok(c.offer("Slow down", "fix", 2000));
    assert.ok(c.offer("Go lower", "fix", 5100));
    assert.ok(c.offer("Good rep!", "praise", 5200, true));
  });
});

describe("form coach: a whole squat session", () => {
  const make = (a: number) => squatPose(a);
  const session = new FormCoachSession("squat", { weightKg: 70 });
  session.setView(1000, 1000);
  const setup = play(session, hold(make, 172, 4500), 0);
  const spoken = setup.views.flatMap((v) => v.speak);
  const good = play(session, reps(make, 172, 88, 4), setup.t);
  const shallow = play(session, reps(make, 172, 125, 2), good.t);
  const stats = session.finish(shallow.t);

  it("counts down once the user is in place, then starts", () => {
    assert.deepEqual(spoken.filter((s) => ["3", "2", "1", "Go!"].includes(s)), ["3", "2", "1", "Go!"]);
    assert.equal(setup.views.at(-1)?.phase, "active");
  });
  it("counts every rep and praises the good ones", () => {
    assert.equal(stats.reps, 6);
    assert.equal(stats.goodReps, 4);
    assert.ok(good.views.some((v) => v.speak.includes("Good rep!")));
  });
  it("cues the shallow reps and counts the mistake", () => {
    assert.ok(shallow.views.some((v) => v.speak.includes("Go lower")));
    assert.deepEqual(stats.mistakes[0], { cue: "Go lower", count: 2 });
    assert.ok(stats.formScore > 50 && stats.formScore < 100);
    assert.ok(stats.calories > 0);
    assert.equal(stats.sets, 1);
  });
  it("shows the knee angle and colours a leaning back red", () => {
    const s = new FormCoachSession("squat");
    s.setView(1000, 1000);
    const a = play(s, hold(make, 172, 4500), 0);
    const lean = (k: number) => squatPose(k, { lean: 65 });
    const r = play(s, [...move(lean, 172, 95, 900), ...hold(lean, 95, 600)], a.t);
    const last = r.views.at(-1)!;
    assert.ok(last.angle !== null && Math.abs(last.angle - 95) < 6);
    assert.ok(last.faultJoints.length > 0);
    assert.ok(r.views.some((v) => v.speak.includes("Keep your chest up")));
  });
  it("waits while the user is out of position", () => {
    const s = new FormCoachSession("squat");
    s.setView(1000, 1000);
    const r = play(s, hold((a) => squatPose(a, { scale: 1.3 }), 172, 2000), 0);
    assert.ok(r.views.every((v) => v.phase === "positioning"));
    assert.ok(r.views.some((v) => v.speak.includes("Move back")));
  });
});

describe("form coach: bicep curls", () => {
  it("counts curls and catches flared elbows", () => {
    const s = new FormCoachSession("curl");
    s.setView(1000, 1000);
    const a = play(s, hold((e) => curlPose(e), 170, 4500), 0);
    const b = play(s, reps((e) => curlPose(e), 170, 40, 3), a.t);
    const c = play(s, reps((e) => curlPose(e, { flare: 50 }), 170, 40, 1), b.t);
    const stats = s.finish(c.t);
    assert.equal(stats.reps, 4);
    assert.equal(stats.goodReps, 3);
    assert.ok(stats.mistakes.some((m) => m.cue === "Elbows at your sides"));
  });
});

describe("form coach: AI summary", () => {
  const valid = {
    headline: "Strong squats today",
    day_summary: "6 squats, 4 clean.",
    what_went_well: ["Depth", "Tempo"],
    what_to_improve: [{ issue: "Depth", why_it_matters: "Range", fix: "Sink lower" }],
    next_workout: { exercise: "Squat", sets: 3, reps: 8, focus: "Depth" },
    recovery_tip: "Stretch",
    motivation: "Keep going",
  };
  it("parses a valid reply", () => {
    assert.deepEqual(parseCoachSummary(valid), valid);
    assert.deepEqual(parseCoachSummary(JSON.stringify(valid)), valid);
  });
  it("parses a reply wrapped in a code fence with extra text", () => {
    assert.equal(parseCoachSummary("Here you go:\n```json\n" + JSON.stringify(valid) + "\n```")?.headline, "Strong squats today");
  });
  it("rejects malformed replies", () => {
    assert.equal(parseCoachSummary("not json at all"), null);
    assert.equal(parseCoachSummary('{"headline": "cut off'), null);
    assert.equal(parseCoachSummary(null), null);
    assert.equal(parseCoachSummary([1, 2]), null);
    assert.equal(parseCoachSummary({ foo: 1 }), null);
  });
  it("fills gaps, coerces numbers, drops bad items and keeps at most 3 improvements", () => {
    const r = parseCoachSummary({
      headline: "  Nice ",
      what_went_well: ["a", 3, "", "b"],
      what_to_improve: [1, 2, 3, 4].map((i) => ({ issue: `i${i}`, fix: `f${i}` })).concat([{ issue: "no fix" } as never]),
      next_workout: { exercise: "Squat", sets: "3", reps: "12.4" },
    });
    assert.ok(r);
    assert.equal(r.headline, "Nice");
    assert.deepEqual(r.what_went_well, ["a", "b"]);
    assert.equal(r.what_to_improve.length, 3);
    assert.equal(r.what_to_improve[0].why_it_matters, "");
    assert.deepEqual(r.next_workout, { exercise: "Squat", sets: 3, reps: 12, focus: "" });
    assert.equal(r.recovery_tip, "");
  });
  it("writes a rule-based summary from the same stats", () => {
    const s = new FormCoachSession("squat");
    s.setView(1000, 1000);
    const a = play(s, hold((k) => squatPose(k), 172, 4500), 0);
    const b = play(s, reps((k) => squatPose(k), 172, 125, 3), a.t);
    const stats = s.finish(b.t);
    const r = ruleSummary(stats, 20);
    assert.match(r.headline, /3 squats/);
    assert.equal(r.what_to_improve[0].issue, "Go lower (3×)");
    assert.ok(r.what_to_improve.length <= 3);
    const p = buildPayload(stats, { age: 30, goal: "build_muscle" }, []);
    assert.equal(p.workout.reps, 3);
    assert.equal(JSON.stringify(p).includes("data:image"), false);
  });
});

describe("form coach: back camera", () => {
  it("says left/right from the user's side when the picture isn't mirrored", () => {
    const squat = FORM_EXERCISES.squat;
    // Back camera: the user faces the phone, so being on the left of the screen means they're
    // too far to their right, and they should move left.
    assert.equal(checkPosition(squatPose(175, { dx: -0.32 }), squat, 1, null, false).code, "moveLeft");
    assert.equal(checkPosition(squatPose(175, { dx: 0.32 }), squat, 1, null, false).code, "moveRight");
  });
  it("counts reps from an unmirrored picture", () => {
    const s = new FormCoachSession("squat");
    s.setView(1000, 1000);
    let t = 0;
    const feed = (poses: Pose[]) => poses.map((pose) => s.push({ t: (t += 33), pose, frameW: 1000, frameH: 1000, brightness: 120, mirrored: false }));
    feed(hold((k) => squatPose(k), 172, 4500));
    feed(reps((k) => squatPose(k), 172, 88, 3));
    assert.equal(s.finish(t).reps, 3);
  });
});

describe("form coach: low light", () => {
  it("keeps saying it's too dark between brightness readings", () => {
    const s = new FormCoachSession("squat");
    s.setView(1000, 1000);
    const a = s.push({ t: 0, pose: null, frameW: 1000, frameH: 1000, brightness: 12, mirrored: false });
    const b = s.push({ t: 50, pose: null, frameW: 1000, frameH: 1000, brightness: null, mirrored: false });
    assert.equal(a.guidance?.code, "dark");
    assert.equal(b.guidance?.code, "dark");
  });
});

/** Side-on push-up / straight-arm plank: elbow angle `elbow`°, hands on the floor, body straight. */
function pushupPose(elbow: number): Pose {
  const p = blank();
  const wrist = { x: 0.72, y: 0.82 };
  const half = (elbow * Math.PI) / 360;
  const d = 2 * 0.12 * Math.sin(half);
  const sh = { x: 0.72, y: wrist.y - d };
  const el = { x: 0.72 - 0.12 * Math.cos(half), y: wrist.y - d / 2 };
  const ankle = { x: 0.12, y: 0.82 };
  const lerp = (k: number) => ({ x: ankle.x + (sh.x - ankle.x) * k, y: ankle.y + (sh.y - ankle.y) * k });
  const hip = lerp(0.62);
  const knee = lerp(0.32);
  for (const L of [true, false]) {
    const v = L ? 0.95 : 0.6;
    set(p, L ? J.lShoulder : J.rShoulder, sh.x, sh.y, v);
    set(p, L ? J.lElbow : J.rElbow, el.x, el.y, v);
    set(p, L ? J.lWrist : J.rWrist, wrist.x, wrist.y, v);
    set(p, L ? J.lHip : J.rHip, hip.x, hip.y, v);
    set(p, L ? J.lKnee : J.rKnee, knee.x, knee.y, v);
    set(p, L ? J.lAnkle : J.rAnkle, ankle.x, ankle.y, v);
    set(p, L ? J.lFoot : J.rFoot, ankle.x - 0.02, ankle.y + 0.03, v);
  }
  set(p, J.nose, sh.x + 0.08, sh.y - 0.02);
  return p;
}

describe("form coach: recognises the exercise by itself", () => {
  const start = (s: FormCoachSession) => play(s, hold((k) => squatPose(k), 175, 4500), 0);

  it("recognises squats, then bicep curls, and counts each", () => {
    const s = new FormCoachSession(null);
    s.setView(1000, 1000);
    const a = start(s);
    assert.equal(a.views.at(-1)?.exercise, null);
    const b = play(s, reps((k) => squatPose(k), 175, 88, 3), a.t);
    assert.equal(b.views.at(-1)?.exercise, "squat");
    assert.ok(b.views.some((v) => v.speak.some((x) => x.startsWith("Squats."))));
    const c = play(s, [...hold((e) => curlPose(e), 170, 1500), ...reps((e) => curlPose(e), 170, 40, 4)], b.t);
    assert.equal(c.views.at(-1)?.exercise, "curl");
    const stats = s.finish(c.t);
    assert.deepEqual(stats.breakdown?.map((x) => [x.exercise, x.reps]), [["squat", 3], ["curl", 4]]);
    assert.equal(stats.exerciseName, "Squat + Bicep curl");
    assert.equal(stats.reps, 7);
    assert.match(ruleSummary(stats).day_summary, /3 squats and 4 bicep curls/);
  });

  it("counts the very first rep, before the exercise is known", () => {
    const s = new FormCoachSession(null);
    s.setView(1000, 1000);
    const a = start(s);
    const b = play(s, reps((k) => squatPose(k), 175, 88, 1), a.t);
    assert.equal(s.finish(b.t).reps, 1);
  });

  it("doesn't count curls as shoulder presses", () => {
    const s = new FormCoachSession(null);
    s.setView(1000, 1000);
    const a = start(s);
    const b = play(s, reps((e) => curlPose(e), 170, 40, 3), a.t);
    const stats = s.finish(b.t);
    assert.deepEqual(stats.breakdown?.map((x) => x.exercise), ["curl"]);
    assert.equal(stats.reps, 3);
  });

  it("recognises push-ups and a plank on the floor", () => {
    const s = new FormCoachSession(null);
    s.setView(1000, 1000);
    const a = start(s);
    const b = play(s, [...hold(pushupPose, 172, 600), ...reps(pushupPose, 172, 80, 3)], a.t);
    assert.equal(b.views.at(-1)?.exercise, "pushup");
    const c = play(s, hold(pushupPose, 172, 6000), b.t);
    assert.equal(c.views.at(-1)?.exercise, "plank");
    const stats = s.finish(c.t);
    const by = Object.fromEntries((stats.breakdown ?? []).map((x) => [x.exercise, x]));
    assert.equal(by.pushup?.reps, 3);
    assert.ok((by.plank?.holdSec ?? 0) >= 3);
  });

  it("starts without knowing the exercise, from a whole-body view", () => {
    assert.equal(checkPosition(squatPose(175, { front: true }), null, 1, null).code, "ok");
  });
});
