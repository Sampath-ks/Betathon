/**
 * Before the set: is the user placed so the camera can coach them? Returns the one most useful
 * instruction ("Move back", "I can't see your feet", ...) or ok.
 *
 * The pose is in screen coordinates (like the preview, relative to the part of the frame that is
 * on screen). Left/right are said from the user's side: with the mirrored selfie camera, stepping
 * to your right moves you right on screen; with the back camera, facing the phone, it moves you
 * left on screen.
 */
import { J, boundingBox, seen } from "../pose/landmarks.ts";
import type { Pose } from "../pose/landmarks.ts";
import type { FormExercise } from "./exercises.ts";

export type PositionCode =
  | "ok"
  | "dark"
  | "noPerson"
  | "moveBack"
  | "moveCloser"
  | "moveLeft"
  | "moveRight"
  | "raisePhone"
  | "noFeet"
  | "wholeBody"
  | "turnSideways"
  | "faceCamera";

export const POSITION_CUES: Record<PositionCode, string> = {
  ok: "Perfect, hold that spot",
  dark: "Too dark, turn on a light",
  noPerson: "Step in front of the camera",
  moveBack: "Move back",
  moveCloser: "Move closer",
  moveLeft: "Move left",
  moveRight: "Move right",
  raisePhone: "Raise the phone a bit",
  noFeet: "I can't see your feet",
  wholeBody: "Make sure your whole body is in view",
  turnSideways: "Turn sideways to the camera",
  faceCamera: "Face the camera",
};

/** Average brightness (0–255) below this is too dark for reliable tracking. */
export const DARK_BELOW = 45;

export interface PositionCheck {
  code: PositionCode;
  text: string;
}

const result = (code: PositionCode): PositionCheck => ({ code, text: POSITION_CUES[code] });

/** Before the exercise is known: the whole body, head to feet, on at least one side. */
export const WHOLE_BODY: FormExercise["needs"] = {
  both: [J.nose],
  eitherSide: [[J.lShoulder, J.lHip, J.lKnee, J.lAnkle], [J.rShoulder, J.rHip, J.rKnee, J.rAnkle]],
};

/** `ex` null: the exercise isn't known yet, so only the whole body is checked, not which way it faces. */
export function checkPosition(pose: Pose | null, ex: FormExercise | null, aspect: number, brightness: number | null, mirrored = true): PositionCheck {
  if (brightness !== null && brightness < DARK_BELOW) return result("dark");
  if (!pose) return result("noPerson");
  const box = boundingBox(pose);
  if (!box) return result("noPerson");

  const h = box.y1 - box.y0;
  const w = box.x1 - box.x0;
  const head = seen(pose, J.nose) && pose[J.nose].y > 0.02;
  const feet = [J.lAnkle, J.rAnkle].some((i) => seen(pose, i) && pose[i].y < 0.99);

  // Too close: filling the screen, or cut off at both ends.
  if (h > 0.94 || w > 0.96 || (!head && !feet)) return result("moveBack");
  if (!head) return result(h > 0.8 ? "moveBack" : "raisePhone");
  if (!feet) return result(h > 0.8 ? "moveBack" : "noFeet");

  const { both, eitherSide } = ex ? ex.needs : WHOLE_BODY;
  const allSeen = (ids: number[]) => ids.every((i) => seen(pose, i));
  if (!allSeen(both) || !(allSeen(eitherSide[0]) || allSeen(eitherSide[1]))) return result("wholeBody");

  // Too far: small on screen (lying exercises span the width instead of the height).
  if (Math.max(h, w) < 0.42) return result("moveCloser");

  const cx = (box.x0 + box.x1) / 2;
  if (cx < 0.3) return result(mirrored ? "moveRight" : "moveLeft");
  if (cx > 0.7) return result(mirrored ? "moveLeft" : "moveRight");

  const facing = ex ? facingCheck(pose, ex, aspect) : null;
  if (facing) return result(facing);
  return result("ok");
}

/**
 * Is the user turned the right way for this exercise's checks? Shoulder width compared with torso
 * length tells side-on from front-on. Null when fine or when it can't tell.
 */
export function facingCheck(pose: Pose, ex: FormExercise, aspect: number): "turnSideways" | "faceCamera" | null {
  if (!seen(pose, J.lShoulder) || !seen(pose, J.rShoulder) || !(seen(pose, J.lHip) || seen(pose, J.rHip))) return null;
  const hip = seen(pose, J.lHip) ? pose[J.lHip] : pose[J.rHip];
  const shX = (pose[J.lShoulder].x + pose[J.rShoulder].x) / 2;
  const shY = (pose[J.lShoulder].y + pose[J.rShoulder].y) / 2;
  const torso = Math.hypot((hip.x - shX) * aspect, hip.y - shY);
  if (torso < 1e-3) return null;
  const spread = Math.hypot((pose[J.lShoulder].x - pose[J.rShoulder].x) * aspect, pose[J.lShoulder].y - pose[J.rShoulder].y);
  const ratio = spread / torso;
  if (ex.view === "side" && ratio > 0.55) return "turnSideways";
  if (ex.view === "front" && ratio < 0.4) return "faceCamera";
  return null;
}
