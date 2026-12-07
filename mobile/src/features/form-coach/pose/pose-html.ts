/**
 * The live camera page, run inside a WebView: the camera fills the page (the selfie camera
 * mirrored, like a mirror; the back camera as is) and MediaPipe Pose Landmarker tracks the body on the phone, in real time. Only the
 * landmark numbers are sent to the app: no images or video ever leave the page.
 *
 * Messages to the app:
 *   { type: "ready" }                     model loaded, camera running
 *   { type: "pose", w, h, lm, b, m }      w×h frame; lm = [[x, y, visibility] × 33] or null; b = brightness 0–255 or null; m = mirrored
 *   { type: "error", code, message }      code: "camera" | "model"
 * The app can call window.stopCamera() / window.startCamera() (app paused / resumed).
 *
 * The model files come from a CDN the first time (then they're cached), like the body scanner.
 * NOTE: the script avoids backticks and "${" so it can live in a TypeScript template string.
 */

export type CameraFacing = "back" | "front";

/** The page for one camera: "back" (for someone else to film, or the phone propped up) or "front". */
export function formCoachHtml(facing: CameraFacing): string {
  return FORM_COACH_HTML.replace("__FACING__", facing === "front" ? "user" : "environment").replace(
    "__MIRROR__",
    facing === "front" ? "scaleX(-1)" : "none",
  );
}

const FORM_COACH_HTML = `<!DOCTYPE html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #111; overflow: hidden; }
  video { position: fixed; inset: 0; width: 100%; height: 100%; object-fit: cover; transform: __MIRROR__; }
</style></head>
<body>
<video id="v" playsinline muted autoplay></video>
<script type="module">
import { FilesetResolver, PoseLandmarker } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/vision_bundle.mjs";

const FACING = "__FACING__";
const MIRRORED = FACING === "user";
const send = (m) => window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(m));
const video = document.getElementById("v");
const MODEL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task";
let landmarker = null;
let stream = null;
let running = false;
let lastVideoTime = -1;
let lastSent = 0;
let frames = 0;
const probe = document.createElement("canvas");
probe.width = 24; probe.height = 24;
const probeCtx = probe.getContext("2d", { willReadFrequently: true });

async function loadModel() {
  const vision = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm");
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL, delegate: delegate },
    runningMode: "VIDEO",
    numPoses: 2,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  try {
    landmarker = await PoseLandmarker.createFromOptions(vision, opts("GPU"));
  } catch (e) {
    landmarker = await PoseLandmarker.createFromOptions(vision, opts("CPU"));
  }
}

async function startCamera() {
  if (running) return;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: FACING }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
    });
  } catch (e) {
    send({ type: "error", code: "camera", message: (e && e.name ? e.name + ": " : "") + (e && e.message ? e.message : String(e)) });
    return;
  }
  video.srcObject = stream;
  await video.play().catch(() => {});
  running = true;
  lastVideoTime = -1;
  requestAnimationFrame(loop);
}

function stopCamera() {
  running = false;
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
}
window.startCamera = startCamera;
window.stopCamera = stopCamera;

// Average brightness of a tiny copy of the frame, about twice a second.
function brightness() {
  try {
    probeCtx.drawImage(video, 0, 0, 24, 24);
    const d = probeCtx.getImageData(0, 0, 24, 24).data;
    let s = 0;
    for (let i = 0; i < d.length; i += 4) s += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    return Math.round(s / (d.length / 4));
  } catch (e) {
    return null;
  }
}

// Several people in view: coach the biggest (nearest) one.
function largest(list) {
  let best = null;
  let bestArea = -1;
  for (const lm of list) {
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
    for (const p of lm) {
      if ((p.visibility || 0) < 0.5) continue;
      x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
    }
    const area = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
    if (area > bestArea) { bestArea = area; best = lm; }
  }
  return best;
}

function loop() {
  if (!running) return;
  // Only new camera frames are processed; detection is synchronous, so frames that arrive
  // while it runs are simply skipped.
  if (landmarker && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const now = performance.now();
    let res = null;
    try { res = landmarker.detectForVideo(video, now); } catch (e) { res = null; }
    frames++;
    if (now - lastSent > 45) {
      lastSent = now;
      const best = res && res.landmarks && res.landmarks.length ? largest(res.landmarks) : null;
      const lm = best ? best.map((p) => [+p.x.toFixed(4), +p.y.toFixed(4), +(p.visibility || 0).toFixed(2)]) : null;
      send({ type: "pose", w: video.videoWidth, h: video.videoHeight, lm: lm, b: frames % 15 === 1 ? brightness() : null, m: MIRRORED });
    }
  }
  requestAnimationFrame(loop);
}

(async () => {
  try {
    await loadModel();
  } catch (e) {
    send({ type: "error", code: "model", message: "Could not load the pose model: " + (e && e.message ? e.message : e) });
    return;
  }
  await startCamera();
  if (running) send({ type: "ready" });
})();
</script>
</body></html>`;
