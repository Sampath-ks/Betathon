/**
 * On-device vision pages that run inside a WebView. Photos never leave the phone:
 * MediaPipe Pose Landmarker runs locally in WebAssembly.
 *
 * NOTE: the embedded scripts avoid backticks and "${" so they can live in a
 * TypeScript template string unchanged.
 */

export const BODY_SCANNER_HTML = `<!DOCTYPE html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;background:#F2ECE7">
<script type="module">
import { FilesetResolver, PoseLandmarker } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/vision_bundle.mjs";

const send = (msg) => window.ReactNativeWebView.postMessage(JSON.stringify(msg));
let landmarker = null;

async function init() {
  try {
    const vision = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm");
    landmarker = await PoseLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task",
        delegate: "CPU",
      },
      runningMode: "IMAGE",
      numPoses: 1,
      outputSegmentationMasks: true,
    });
    send({ type: "ready" });
  } catch (e) {
    send({ type: "error", message: "Could not load the body model: " + (e && e.message ? e.message : e) });
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("bad image"));
    img.src = src;
  });
}

function pixelsOf(img) {
  const c = document.createElement("canvas");
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const ctx = c.getContext("2d");
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, c.width, c.height).data;
}

function run(img) {
  const res = landmarker.detect(img);
  if (!res.landmarks || !res.landmarks.length) return null;
  const maskObj = res.segmentationMasks && res.segmentationMasks[0];
  const mask = maskObj ? { data: maskObj.getAsFloat32Array(), w: maskObj.width, h: maskObj.height } : null;
  if (maskObj && maskObj.close) maskObj.close();
  return { lm: res.landmarks[0], world: res.worldLandmarks[0], mask };
}

function maskAt(mask, W, H, x, y) {
  const mx = Math.min(mask.w - 1, Math.max(0, Math.round(x * mask.w / W)));
  const my = Math.min(mask.h - 1, Math.max(0, Math.round(y * mask.h / H)));
  return mask.data[my * mask.w + mx];
}

/** Width (px) of the contiguous body run that contains cx on row y. */
function runWidth(mask, W, H, y, cx) {
  if (maskAt(mask, W, H, cx, y) < 0.5) return 0;
  let l = cx, r = cx;
  while (l > 0 && maskAt(mask, W, H, l - 1, y) >= 0.5) l--;
  while (r < W - 1 && maskAt(mask, W, H, r + 1, y) >= 0.5) r++;
  return r - l + 1;
}

function bbox(mask, W, H) {
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  const step = Math.max(1, Math.round(W / 300));
  for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) {
    if (maskAt(mask, W, H, x, y) >= 0.5) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  return x1 > x0 ? { x0, y0, x1, y1 } : null;
}

const deg = (r) => r * 180 / Math.PI;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function buildSprite(img, mask, box, anchorsY) {
  const W = img.naturalWidth, H = img.naturalHeight;
  const data = pixelsOf(img);
  const GH = 128, GW = 64;
  const bw = box.x1 - box.x0, bh = box.y1 - box.y0;
  let cell = bh / 122;
  if (bw / cell > GW - 4) cell = bw / (GW - 6);
  const usedW = Math.round(bw / cell), usedH = Math.round(bh / cell);
  const offX = Math.floor((GW - usedW) / 2), offY = Math.max(1, GH - 1 - usedH);
  const colors = [];
  const cells = new Array(GW * GH).fill(null);
  for (let gy = 0; gy < usedH; gy++) for (let gx = 0; gx < usedW; gx++) {
    let r = 0, g = 0, b = 0, n = 0, hit = 0, total = 0;
    for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) {
      const x = Math.round(box.x0 + (gx + (sx + 0.5) / 3) * cell);
      const y = Math.round(box.y0 + (gy + (sy + 0.5) / 3) * cell);
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      total++;
      if (maskAt(mask, W, H, x, y) >= 0.5) {
        hit++;
        const i = (y * W + x) * 4;
        r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
      }
    }
    if (!total || hit / total < 0.45) continue;
    // Light posterize: keeps the person recognisable while still reading as a twin
    r /= n; g /= n; b /= n;
    const avg = (r + g + b) / 3;
    r = clamp(avg + (r - avg) * 1.1, 0, 255); g = clamp(avg + (g - avg) * 1.1, 0, 255); b = clamp(avg + (b - avg) * 1.1, 0, 255);
    const q = (v) => Math.round(v / 16) * 16;
    const key = [q(r), q(g), q(b)];
    cells[(gy + offY) * GW + gx + offX] = key;
    colors.push(key.join(","));
  }
  const freq = {};
  colors.forEach((c) => (freq[c] = (freq[c] || 0) + 1));
  const palette = Object.keys(freq).sort((a, b) => freq[b] - freq[a]).slice(0, 48).map((c) => c.split(",").map(Number));
  const pixels = cells.map((c) => {
    if (!c) return -1;
    let best = 0, bestD = 1e9;
    palette.forEach((p, i) => {
      const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    });
    return best;
  });
  const hex = (p) => "#" + p.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0")).join("");
  const row = (y) => clamp(Math.round((y - box.y0) / cell) + offY, 0, GH - 1);
  return {
    w: GW, h: GH, palette: palette.map(hex), pixels,
    anchors: { headEnd: row(anchorsY.neck), shoulder: row(anchorsY.shoulder), waist: row(anchorsY.waist), hip: row(anchorsY.hip) },
  };
}

window.analyze = async function (payload) {
  try {
    if (!landmarker) throw new Error("Model still loading");
    const img = await loadImage(payload.front);
    const W = img.naturalWidth, H = img.naturalHeight;
    const f = run(img);
    if (!f || !f.mask) return send({ type: "result", ok: false, reason: "No person found. Stand in the frame with good light." });
    const L = f.lm.map((p) => ({ x: p.x * W, y: p.y * H, v: p.visibility ?? 1 }));
    const need = [0, 11, 12, 23, 24, 27, 28];
    if (need.some((i) => L[i].v < 0.4)) return send({ type: "result", ok: false, reason: "Step back so your whole body, head to feet, is visible." });

    const box = bbox(f.mask, W, H);
    if (!box) return send({ type: "result", ok: false, reason: "Could not separate you from the background. Try a plain wall." });
    const heightPx = box.y1 - box.y0;
    const shY = (L[11].y + L[12].y) / 2, hipY = (L[23].y + L[24].y) / 2, ankleY = (L[27].y + L[28].y) / 2;
    const midX = (L[23].x + L[24].x + L[11].x + L[12].x) / 4;
    const waistY = hipY - (hipY - shY) * 0.22;
    const waistW = runWidth(f.mask, W, H, waistY, midX) || Math.abs(L[23].x - L[24].x) * 1.4;

    let waistDepth = waistW * 0.72;
    let headForwardDeg = null;
    if (payload.side) {
      const simg = await loadImage(payload.side);
      const s = run(simg);
      if (s && s.mask) {
        const SW = simg.naturalWidth, SH = simg.naturalHeight;
        const SL = s.lm.map((p) => ({ x: p.x * SW, y: p.y * SH, v: p.visibility ?? 1 }));
        const sbox = bbox(s.mask, SW, SH);
        if (sbox) {
          const sShY = (SL[11].y + SL[12].y) / 2, sHipY = (SL[23].y + SL[24].y) / 2;
          const sMid = (SL[23].x + SL[24].x) / 2;
          const d = runWidth(s.mask, SW, SH, sHipY - (sHipY - sShY) * 0.22, sMid);
          const scale = heightPx / (sbox.y1 - sbox.y0);
          if (d > 0) waistDepth = d * scale;
          const ear = SL[7].v > SL[8].v ? SL[7] : SL[8];
          const sh = SL[11].v > SL[12].v ? SL[11] : SL[12];
          headForwardDeg = Math.abs(deg(Math.atan2(Math.abs(ear.x - sh.x), Math.abs(sh.y - ear.y))));
        }
      }
    }
    if (headForwardDeg === null) {
      const w = f.world;
      const earZ = (w[7].z + w[8].z) / 2, shZ = (w[11].z + w[12].z) / 2;
      const earY = (w[7].y + w[8].y) / 2, shWY = (w[11].y + w[12].y) / 2;
      headForwardDeg = Math.abs(deg(Math.atan2(Math.max(0, shZ - earZ), Math.abs(shWY - earY))));
    }

    const circumference = Math.PI * (waistW / 2 + waistDepth / 2);
    const waistHeightRatio = circumference / heightPx;
    const shoulderTiltDeg = deg(Math.atan2(L[12].y - L[11].y, L[12].x - L[11].x));
    const tilt = Math.abs(Math.abs(shoulderTiltDeg) > 90 ? 180 - Math.abs(shoulderTiltDeg) : shoulderTiltDeg);
    const hipTiltRaw = deg(Math.atan2(L[24].y - L[23].y, L[24].x - L[23].x));
    const hipTilt = Math.abs(Math.abs(hipTiltRaw) > 90 ? 180 - Math.abs(hipTiltRaw) : hipTiltRaw);
    const armL = Math.hypot(L[11].x - L[15].x, L[11].y - L[15].y), armR = Math.hypot(L[12].x - L[16].x, L[12].y - L[16].y);
    const armDiff = Math.abs(armL - armR) / Math.max(armL, armR) * 100;
    const symmetry = clamp(Math.round(100 - tilt * 5 - hipTilt * 5 - armDiff * 1.2), 30, 99);
    const shoulderHipRatio = Math.hypot(L[11].x - L[12].x, L[11].y - L[12].y) / Math.max(1, Math.hypot(L[23].x - L[24].x, L[23].y - L[24].y));
    const postureScore = clamp(Math.round(100 - Math.max(0, headForwardDeg - 8) * 2.2 - tilt * 4), 25, 99);
    const legTorsoRatio = (ankleY - hipY) / Math.max(1, hipY - shY);
    let bodyShape = "Rectangle";
    if (waistHeightRatio > 0.56) bodyShape = "Apple (fuller midsection)";
    else if (shoulderHipRatio > 1.45) bodyShape = "V-shape (athletic)";
    else if (shoulderHipRatio < 1.2) bodyShape = "Pear (hips wider)";

    const sprite = buildSprite(img, f.mask, box, { neck: (L[0].y + shY) / 2 + (shY - L[0].y) * 0.25, shoulder: shY, waist: waistY, hip: hipY });
    send({
      type: "result", ok: true,
      metrics: {
        shoulderHipRatio: +shoulderHipRatio.toFixed(2), waistHeightRatio: +waistHeightRatio.toFixed(2),
        symmetry, postureScore, headForwardDeg: +headForwardDeg.toFixed(1), shoulderTiltDeg: +tilt.toFixed(1),
        bodyShape, legTorsoRatio: +legTorsoRatio.toFixed(2),
      },
      sprite,
      landmarks: f.lm.map((p) => ({ x: +p.x.toFixed(4), y: +p.y.toFixed(4) })),
    });
  } catch (e) {
    send({ type: "result", ok: false, reason: "Scan failed: " + (e && e.message ? e.message : e) });
  }
};

init();
</script></body></html>`;

/** Fingertip heart rate: camera + torch, red-channel photoplethysmography. */
export const HEART_RATE_HTML = `<!DOCTYPE html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;background:#F2ECE7;overflow:hidden">
<video id="v" playsinline muted autoplay style="width:100%;height:100vh;object-fit:cover;opacity:0.85"></video>
<canvas id="c" width="40" height="40" style="display:none"></canvas>
<script>
const send = (m) => window.ReactNativeWebView.postMessage(JSON.stringify(m));
const DURATION = 22000;
const samples = [];
let start = 0;
let stream = null;

async function begin() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: 320, height: 240 }, audio: false });
    const v = document.getElementById("v");
    v.srcObject = stream;
    await v.play();
    const track = stream.getVideoTracks()[0];
    try { await track.applyConstraints({ advanced: [{ torch: true }] }); send({ type: "torch", on: true }); }
    catch (e) { send({ type: "torch", on: false }); }
    loop();
  } catch (e) {
    send({ type: "error", message: "Camera unavailable here: " + (e && e.message ? e.message : e) });
  }
}

function loop() {
  const v = document.getElementById("v");
  const c = document.getElementById("c");
  const ctx = c.getContext("2d", { willReadFrequently: true });
  const tick = () => {
    if (v.videoWidth) {
      ctx.drawImage(v, v.videoWidth / 2 - 40, v.videoHeight / 2 - 40, 80, 80, 0, 0, 40, 40);
      const d = ctx.getImageData(0, 0, 40, 40).data;
      let r = 0, g = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; }
      r /= d.length / 4; g /= d.length / 4;
      const covered = r > 90 && r > g * 1.6;
      const now = performance.now();
      if (covered) {
        if (!start) start = now;
        samples.push({ t: now, r: r });
        send({ type: "progress", p: Math.min(1, (now - start) / DURATION), covered: true, r: r });
      } else {
        send({ type: "progress", p: start ? Math.min(1, (now - start) / DURATION) : 0, covered: false });
      }
      if (start && now - start >= DURATION) return finish();
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function movingAvg(arr, w) {
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - w); j <= Math.min(arr.length - 1, i + w); j++) { s += arr[j]; n++; }
    out.push(s / n);
  }
  return out;
}

function finish() {
  if (stream) stream.getTracks().forEach((t) => t.stop());
  if (samples.length < 100) return send({ type: "error", message: "Not enough signal. Keep your finger still on the camera." });
  const fps = samples.length / ((samples[samples.length - 1].t - samples[0].t) / 1000);
  const raw = samples.map((s) => s.r);
  const trend = movingAvg(raw, Math.round(fps * 0.75));
  const detr = raw.map((v, i) => v - trend[i]);
  const smooth = movingAvg(detr, Math.max(1, Math.round(fps * 0.06)));
  const minGap = 0.33 * fps;
  const peaks = [];
  for (let i = 2; i < smooth.length - 2; i++) {
    if (smooth[i] > 0 && smooth[i] >= smooth[i - 1] && smooth[i] >= smooth[i + 1] && smooth[i] > smooth[i - 2] && smooth[i] > smooth[i + 2]) {
      if (!peaks.length || i - peaks[peaks.length - 1] >= minGap) peaks.push(i);
    }
  }
  const ibis = [];
  for (let i = 1; i < peaks.length; i++) ibis.push((samples[peaks[i]].t - samples[peaks[i - 1]].t));
  const valid = ibis.filter((x) => x > 330 && x < 1500);
  if (valid.length < 8) return send({ type: "error", message: "Pulse unclear. Press lightly and hold still." });
  const sorted = valid.slice().sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const bpm = Math.round(60000 / median);
  // RMSSD over consecutive beats (in time order), ignoring artefact jumps > 25% of the median
  let ss = 0, n = 0;
  for (let i = 1; i < valid.length; i++) {
    const diff = valid[i] - valid[i - 1];
    if (Math.abs(diff) < median * 0.25) { ss += diff * diff; n++; }
  }
  const rmssd = n ? Math.round(Math.sqrt(ss / n)) : 0;
  send({ type: "done", bpm: bpm, rmssd: rmssd, beats: valid.length + 1 });
}

begin();
</script></body></html>`;
