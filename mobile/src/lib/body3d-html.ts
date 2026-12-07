/**
 * The 3D body page, run inside a WebView with three.js.
 *
 * Everything is built in code, no model files:
 * - the skin is a smooth surface polygonised from a signed-distance body (marching cubes),
 * - muscles sit on a slightly smaller copy of that surface,
 * - organs and bones are shaped from ellipsoids, tubes and capsules at their anatomical places.
 *
 * Gestures: drag to turn (360°), pinch to zoom, hold to go deeper (muscle → organs → skeleton),
 * tap or release on a part to select it. Messages to React Native: ready, layer, select, error.
 * From React Native: window.setLayer(name), window.select(id|null), window.setInfo({moods, names}).
 */
export const BODY3D_HTML = `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"/>
<style>
  html,body{margin:0;height:100%;overflow:hidden;background:transparent;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
  canvas{display:block;touch-action:none}
  #ring{position:absolute;left:0;top:0;width:86px;height:86px;margin:-43px 0 0 -43px;border-radius:50%;pointer-events:none;opacity:0;transition:opacity .12s;
    -webkit-mask:radial-gradient(circle,transparent 36px,#000 37px);mask:radial-gradient(circle,transparent 36px,#000 37px)}
  #ringLabel{position:absolute;left:0;top:0;pointer-events:none;font:600 10px sans-serif;letter-spacing:.16em;color:#1C1B19;transform:translate(-50%,-66px);
    opacity:0;white-space:nowrap;background:rgba(247,243,239,.94);border:1px solid #D9CFC4;padding:3px 7px;border-radius:3px;transition:opacity .12s}
  #tag{position:absolute;left:0;top:0;pointer-events:none;font:500 12px sans-serif;color:#1C1B19;background:rgba(247,243,239,.96);border:1px solid #D9CFC4;
    border-radius:4px;padding:4px 8px;white-space:nowrap;opacity:0;transition:opacity .2s}
  #dot{position:absolute;left:0;top:0;width:8px;height:8px;margin:-6px 0 0 -6px;border-radius:6px;background:#8E2F28;border:2px solid #F7F3EF;pointer-events:none;opacity:0;transition:opacity .2s}
</style>
<script type="importmap">{"imports":{"three":"https://unpkg.com/three@0.170.0/build/three.module.js","three/addons/":"https://unpkg.com/three@0.170.0/examples/jsm/"}}</script>
<script>
  function post(m) { if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(m)); }
  window.addEventListener('error', function (e) { post({ t: 'error', msg: String(e.message || e) }); });
</script>
</head><body><div id="ring"></div><div id="ringLabel"></div><div id="dot"></div><div id="tag"></div>
<script type="module">
let THREE, MarchingCubes;
try {
  THREE = await import('three');
  MarchingCubes = (await import('three/addons/objects/MarchingCubes.js')).MarchingCubes;
} catch (e) {
  post({ t: 'error', msg: 'three.js did not load: ' + e });
  throw e;
}

const LAYERS = ['skin', 'muscle', 'organs', 'skeleton'];
const LABEL = { skin: 'BODY', muscle: 'MUSCLE', organs: 'ORGANS', skeleton: 'SKELETON' };
const HOLD_MS = [380, 1150, 1950];
/** Generated 3D models (image-to-3D from the app's own body plates), served from the repo. */
const MODEL_BASE = 'https://raw.githubusercontent.com/Sampath-ks/Betathon/main/mobile/assets/3d/';
const GROUPS = ['skin', 'skinReal', 'muscle', 'muscleReal', 'muscleGlow', 'organs', 'skeleton'];
const real = { skin: false, muscle: false };
/** How visible each group is for the current layer. Generated models replace the built ones once loaded. */
function target(g) {
  const L = layer;
  if (g === 'skin') return L === 'skin' ? (real.skin ? 0 : 1) : L === 'muscle' ? 0.08 : 0.07;
  if (g === 'skinReal') return L === 'skin' && real.skin ? 1 : 0;
  if (g === 'muscle') return L === 'muscle' && !real.muscle ? 1 : 0;
  if (g === 'muscleReal') return L === 'muscle' && real.muscle ? 1 : 0;
  // The tap targets don't sit exactly on the generated muscles, so they are never drawn over it.
  if (g === 'muscleGlow') return 0;
  if (g === 'organs') return L === 'organs' ? 1 : 0;
  if (g === 'skeleton') return L === 'skeleton' ? 1 : L === 'organs' ? 0.14 : 0;
  return 0;
}

// ---- Renderer, camera, light ----------------------------------------------------------------
let W = innerWidth, H = innerHeight;
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(W, H);
renderer.setClearColor(0x000000, 0);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(28, W / H, 0.05, 30);
const BASE = { dist: 3.95, y: 0.9 };
const cam = { dist: BASE.dist, y: BASE.y, tDist: BASE.dist, tY: BASE.y };
function fitDist() { return W / H < 0.62 ? BASE.dist * (0.62 / (W / H)) : BASE.dist; }

scene.add(new THREE.HemisphereLight(0xfff4ea, 0x857464, 1.15));
const key = new THREE.DirectionalLight(0xffffff, 1.7); key.position.set(1.6, 2.6, 3.2); scene.add(key);
const rim = new THREE.DirectionalLight(0xffe0c8, 1.0); rim.position.set(-2.2, 1.6, -2.6); scene.add(rim);
const fill = new THREE.DirectionalLight(0xffffff, 0.35); fill.position.set(-2.4, 0.6, 2); scene.add(fill);

const body = new THREE.Group();
scene.add(body);
const groups = {}, pick = {}, layerMats = {};
GROUPS.forEach((l) => { groups[l] = new THREE.Group(); body.add(groups[l]); pick[l] = []; layerMats[l] = new Set(); });

// Soft contact shadow under the feet.
(function () {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grd.addColorStop(0, 'rgba(60,45,35,.32)'); grd.addColorStop(1, 'rgba(60,45,35,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.42), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.002; scene.add(m);
})();

// ---- Materials -----------------------------------------------------------------------------
const fiber = (function () {
  const c = document.createElement('canvas'); c.width = 256; c.height = 32;
  const g = c.getContext('2d');
  g.fillStyle = '#b4473d'; g.fillRect(0, 0, 256, 32);
  for (let x = 0; x < 256; x += 3) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(120,30,26,.55)' : 'rgba(214,120,104,.35)';
    g.fillRect(x, 0, 1 + Math.random() * 1.5, 32);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 1);
  t.colorSpace = THREE.SRGBColorSpace; return t;
})();

const mats = {};
function mat(id, layer, opts) {
  const keyName = id + '|' + layer;
  if (mats[keyName]) return mats[keyName];
  const m = new THREE.MeshPhysicalMaterial(Object.assign({ roughness: 0.55, metalness: 0 }, opts || {}));
  m.userData.base = m.emissive.clone();
  mats[keyName] = m; layerMats[layer].add(m);
  return m;
}
const MUSCLE = { color: 0xffffff, map: fiber, roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.5 };
const ORGAN = (hex) => ({ color: hex, roughness: 0.42, clearcoat: 0.45, clearcoatRoughness: 0.35 });
const BONE = { color: 0xe9e0ce, roughness: 0.78 };

// ---- Registry -------------------------------------------------------------------------------
const parts = {};
function reg(mesh, id, layer) {
  mesh.userData.id = id;
  groups[layer].add(mesh);
  pick[layer].push(mesh);
  if (id) { (parts[id] = parts[id] || { meshes: [], layer: layer }).meshes.push(mesh); }
  return mesh;
}
const V = (p) => new THREE.Vector3(p[0], p[1], p[2]);
const Y = new THREE.Vector3(0, 1, 0);
const sph = new THREE.SphereGeometry(1, 40, 28);

/** Ellipsoid; with mirror it is placed on both sides (x and the y/z rotations flip). */
function ell(id, layer, m, c, r, rot, mirror) {
  (mirror ? [1, -1] : [1]).forEach((s) => {
    const o = new THREE.Mesh(sph, m);
    o.position.set(c[0] * s, c[1], c[2]);
    o.scale.set(r[0], r[1], r[2]);
    if (rot) o.rotation.set(rot[0], rot[1] * s, rot[2] * s);
    reg(o, id, layer);
  });
}
const flip = (p, s) => [p[0] * s, p[1], p[2]];
function tube(id, layer, m, pts, r, mirror, seg) {
  (mirror ? [1, -1] : [1]).forEach((s) => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => V(flip(p, s))));
    const o = new THREE.Mesh(new THREE.TubeGeometry(curve, seg || 48, r, 12, false), m);
    reg(o, id, layer);
    [pts[0], pts[pts.length - 1]].forEach((p) => {
      const cap = new THREE.Mesh(sph, m); cap.position.copy(V(flip(p, s))); cap.scale.setScalar(r); reg(cap, id, layer);
    });
  });
}
function boneSeg(id, m, a, b, r, knob, mirror) {
  (mirror ? [1, -1] : [1]).forEach((s) => {
    const A = V(flip(a, s)), B = V(flip(b, s));
    const o = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.8, r * 0.8, A.distanceTo(B), 14), m);
    o.position.copy(A).add(B).multiplyScalar(0.5);
    o.quaternion.setFromUnitVectors(Y, B.clone().sub(A).normalize());
    reg(o, id, 'skeleton');
    [A, B].forEach((P) => { const k = new THREE.Mesh(sph, m); k.position.copy(P); k.scale.setScalar(r * (knob || 1.5)); reg(k, id, 'skeleton'); });
  });
}

// ---- Skin: signed-distance body, polygonised -----------------------------------------------
function sE(px, py, pz, cx, cy, cz, rx, ry, rz) {
  const X = (px - cx) / rx, Yy = (py - cy) / ry, Z = (pz - cz) / rz;
  const k0 = Math.sqrt(X * X + Yy * Yy + Z * Z);
  const X2 = X / rx, Y2 = Yy / ry, Z2 = Z / rz;
  const k1 = Math.sqrt(X2 * X2 + Y2 * Y2 + Z2 * Z2) || 1e-6;
  return k0 * (k0 - 1) / k1;
}
function sC(px, py, pz, ax, ay, az, bx, by, bz, r1, r2) {
  const pax = px - ax, pay = py - ay, paz = pz - az, bax = bx - ax, bay = by - ay, baz = bz - az;
  let h = (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz);
  h = h < 0 ? 0 : h > 1 ? 1 : h;
  const dx = pax - bax * h, dy = pay - bay * h, dz = paz - baz * h;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - (r1 + (r2 - r1) * h);
}
function smin(a, b, k) { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; }

function bodySdf(x, y, z) {
  const a = Math.abs(x);
  let t = sE(a, y, z, 0, 1.625, 0, 0.083, 0.112, 0.098);
  t = smin(t, sE(a, y, z, 0, 1.555, 0.025, 0.06, 0.05, 0.065), 0.03);
  t = smin(t, sC(a, y, z, 0, 1.45, -0.005, 0, 1.58, -0.005, 0.057, 0.05), 0.03);
  let tr = sE(a, y, z, 0, 1.3, 0, 0.165, 0.17, 0.105);
  tr = smin(tr, sC(a, y, z, 0, 1.47, -0.02, 0.16, 1.425, -0.01, 0.05, 0.045), 0.05);
  tr = smin(tr, sE(a, y, z, 0.07, 1.33, 0.035, 0.08, 0.06, 0.07), 0.04);
  tr = smin(tr, sE(a, y, z, 0, 1.1, 0, 0.135, 0.17, 0.095), 0.06);
  tr = smin(tr, sE(a, y, z, 0, 1.06, 0.02, 0.12, 0.12, 0.085), 0.05);
  tr = smin(tr, sE(a, y, z, 0, 0.93, -0.005, 0.16, 0.11, 0.105), 0.06);
  tr = smin(tr, sE(a, y, z, 0.075, 0.9, -0.045, 0.085, 0.09, 0.075), 0.04);
  t = smin(t, tr, 0.04);
  let arm = sE(a, y, z, 0.198, 1.4, 0, 0.06, 0.06, 0.058);
  arm = smin(arm, sC(a, y, z, 0.212, 1.39, 0, 0.255, 1.13, 0, 0.05, 0.038), 0.03);
  arm = smin(arm, sC(a, y, z, 0.255, 1.13, 0, 0.29, 0.88, 0.03, 0.04, 0.027), 0.02);
  arm = smin(arm, sE(a, y, z, 0.3, 0.8, 0.04, 0.024, 0.07, 0.045), 0.02);
  t = smin(t, arm, 0.03);
  let leg = sC(a, y, z, 0.09, 0.93, 0, 0.1, 0.52, 0.005, 0.088, 0.056);
  leg = smin(leg, sE(a, y, z, 0.1, 0.5, 0.01, 0.05, 0.05, 0.052), 0.03);
  leg = smin(leg, sC(a, y, z, 0.1, 0.49, 0, 0.1, 0.09, -0.015, 0.052, 0.032), 0.03);
  leg = smin(leg, sE(a, y, z, 0.1, 0.37, -0.025, 0.048, 0.1, 0.048), 0.04);
  leg = smin(leg, sC(a, y, z, 0.1, 0.045, -0.035, 0.11, 0.025, 0.11, 0.04, 0.028), 0.03);
  return smin(t, leg, 0.04);
}

function shell(offset, material, N) {
  const mc = new MarchingCubes(N, material, false, false, 90000);
  const S = 0.97, CY = 0.88, half = N / 2, f = mc.field;
  mc.isolation = 80;
  for (let z = 0; z < N; z++) {
    const wz = (z - half) / half * S;
    if (Math.abs(wz) > 0.27) continue;
    for (let y = 0; y < N; y++) {
      const wy = (y - half) / half * S + CY;
      if (wy < -0.03 || wy > 1.79) continue;
      for (let x = 0; x < N; x++) {
        const wx = (x - half) / half * S;
        if (Math.abs(wx) > 0.42) continue;
        const v = 80 - (bodySdf(wx, wy, wz) + offset) * 1000;
        f[x + y * N + z * N * N] = v < 0 ? 0 : v > 160 ? 160 : v;
      }
    }
  }
  mc.update();
  mc.scale.set(S, S, S);
  mc.position.set(0, CY, 0);
  return mc;
}

const skinMat = mat('skin', 'skin', { color: 0xd8c2ad, roughness: 0.62, sheen: 0.6, sheenColor: 0xffe6d4, sheenRoughness: 0.6 });
reg(shell(0, skinMat, 108), 'skin', 'skin');

// ---- Muscle layer ---------------------------------------------------------------------------
const under = mat('', 'muscle', { color: 0x7a2a25, roughness: 0.6 });
reg(shell(0.008, under, 100), null, 'muscle');
const M = (id) => mat(id, 'muscle', MUSCLE);
ell('neck', 'muscle', M('neck'), [0.03, 1.5, 0.035], [0.016, 0.062, 0.016], [-0.3, 0, -0.35], true);
ell('trapezius', 'muscle', M('trapezius'), [0.07, 1.43, -0.06], [0.09, 0.075, 0.028], [0.3, 0, 0.4], true);
ell('trapezius', 'muscle', M('trapezius'), [0.045, 1.3, -0.09], [0.055, 0.1, 0.02], [0, 0, 0], true);
ell('deltoid', 'muscle', M('deltoid'), [0.2, 1.37, 0], [0.054, 0.072, 0.056], [0, 0, 0.15], true);
ell('pectoralis', 'muscle', M('pectoralis'), [0.083, 1.335, 0.085], [0.078, 0.055, 0.03], [0, 0.35, -0.1], true);
ell('biceps', 'muscle', M('biceps'), [0.232, 1.245, 0.028], [0.032, 0.085, 0.032], [0, 0, 0.16], true);
ell('triceps', 'muscle', M('triceps'), [0.232, 1.255, -0.028], [0.036, 0.09, 0.032], [0, 0, 0.16], true);
ell('forearm', 'muscle', M('forearm'), [0.27, 1.01, 0.018], [0.036, 0.11, 0.032], [-0.1, 0, 0.13], true);
[1.205, 1.14, 1.075].forEach((yy) => ell('abs', 'muscle', M('abs'), [0.03, yy, 0.091], [0.031, 0.037, 0.013], [0, 0, 0], true));
ell('abs', 'muscle', M('abs'), [0.028, 0.985, 0.088], [0.029, 0.055, 0.012], [0, 0, 0], true);
ell('obliques', 'muscle', M('obliques'), [0.113, 1.1, 0.045], [0.04, 0.09, 0.05], [0, 0.6, 0], true);
ell('lats', 'muscle', M('lats'), [0.11, 1.24, -0.06], [0.06, 0.12, 0.03], [0, -0.5, -0.25], true);
ell('glutes', 'muscle', M('glutes'), [0.08, 0.92, -0.08], [0.075, 0.08, 0.05], [0, 0, 0], true);
ell('quadriceps', 'muscle', M('quadriceps'), [0.1, 0.71, 0.032], [0.066, 0.17, 0.055], [0, 0, -0.02], true);
ell('hamstrings', 'muscle', M('hamstrings'), [0.1, 0.7, -0.042], [0.058, 0.16, 0.05], [0, 0, 0], true);
ell('calves', 'muscle', M('calves'), [0.1, 0.37, -0.034], [0.046, 0.1, 0.045], [0, 0, 0], true);
ell('calves', 'muscle', M('calves'), [0.106, 0.32, 0.032], [0.022, 0.12, 0.02], [0, 0, 0], true);

// ---- Organs ---------------------------------------------------------------------------------
const O = (id, hex) => mat(id, 'organs', ORGAN(hex));
(function brain() {
  const g = new THREE.SphereGeometry(1, 96, 64);
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let d = 0.045 * Math.sin(v.x * 14 + Math.sin(v.y * 9) * 2) * Math.sin(v.y * 13 + v.z * 6) * Math.sin(v.z * 11);
    if (Math.abs(v.x) < 0.07 && v.y > -0.2) d -= 0.07 * (1 - Math.abs(v.x) / 0.07);
    v.multiplyScalar(1 + d); p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const o = new THREE.Mesh(g, O('brain', 0xd9a19c));
  o.position.set(0, 1.648, -0.005); o.scale.set(0.068, 0.058, 0.084);
  reg(o, 'brain', 'organs');
})();
ell('thyroid', 'organs', O('thyroid', 0xa8473f), [0.014, 1.475, 0.035], [0.012, 0.02, 0.01], null, true);
tube('lungs', 'organs', O('lungs', 0xd99a92), [[0, 1.55, 0.03], [0, 1.42, 0.02], [0, 1.36, 0.012]], 0.009);
tube('lungs', 'organs', O('lungs', 0xd99a92), [[0, 1.36, 0.012], [0.04, 1.33, 0.0]], 0.006, true);
ell('lungs', 'organs', O('lungs', 0xd99a92), [0.078, 1.3, -0.005], [0.066, 0.125, 0.078], [0, 0, 0.05], false);
ell('lungs', 'organs', O('lungs', 0xd99a92), [-0.08, 1.3, -0.005], [0.073, 0.13, 0.08], [0, 0, -0.05], false);
ell('heart', 'organs', O('heart', 0x9a2a27), [0.025, 1.255, 0.056], [0.048, 0.063, 0.045], [0, 0, 0.6], false);
ell('heart', 'organs', O('heart', 0x9a2a27), [0.004, 1.295, 0.035], [0.03, 0.028, 0.03], null, false);
tube('vessels', 'organs', O('vessels', 0xb3362e), [[0.015, 1.29, 0.04], [0.02, 1.34, 0.03], [0.004, 1.37, 0.0], [-0.008, 1.345, -0.035], [0, 1.25, -0.045], [0, 1.1, -0.05], [0, 0.96, -0.04]], 0.009, false, 80);
tube('vessels', 'organs', O('vessels', 0xb3362e), [[0, 0.96, -0.04], [0.04, 0.92, -0.03], [0.075, 0.86, -0.01], [0.09, 0.7, 0.0]], 0.006, true);
tube('vessels', 'organs', O('vessels', 0xb3362e), [[0.004, 1.37, 0.0], [0.02, 1.45, 0.02], [0.025, 1.56, 0.02]], 0.005, true);
ell('liver', 'organs', O('liver', 0x7a3027), [-0.045, 1.165, 0.025], [0.115, 0.058, 0.075], [0, 0, 0.2], false);
ell('liver', 'organs', O('liver', 0x7a3027), [-0.095, 1.14, 0.015], [0.06, 0.07, 0.065], null, false);
ell('gallbladder', 'organs', O('gallbladder', 0x5e7b47), [-0.055, 1.112, 0.075], [0.012, 0.022, 0.012], [0, 0, 0.3], false);
tube('stomach', 'organs', O('stomach', 0xc98d7e), [[0, 1.55, -0.005], [0, 1.45, -0.012], [0.006, 1.3, -0.028], [0.014, 1.22, 0.0]], 0.0065);
tube('stomach', 'organs', O('stomach', 0xc98d7e), [[0.014, 1.215, 0.005], [0.05, 1.2, 0.035], [0.085, 1.165, 0.045], [0.085, 1.115, 0.048], [0.055, 1.088, 0.052], [0.015, 1.092, 0.05], [-0.02, 1.1, 0.04]], 0.028, false, 64);
ell('stomach', 'organs', O('stomach', 0xc98d7e), [0.062, 1.19, 0.032], [0.04, 0.036, 0.036], null, false);
ell('spleen', 'organs', O('spleen', 0x6e2a35), [0.115, 1.16, -0.04], [0.025, 0.048, 0.032], [0, 0, -0.3], false);
tube('pancreas', 'organs', O('pancreas', 0xd8b07a), [[-0.03, 1.1, 0.02], [0.03, 1.115, 0.0], [0.09, 1.13, -0.02]], 0.013);
ell('kidneys', 'organs', O('kidneys', 0x8e3a3a), [0.065, 1.085, -0.065], [0.026, 0.046, 0.022], [0, 0, -0.15], false);
ell('kidneys', 'organs', O('kidneys', 0x8e3a3a), [-0.065, 1.07, -0.065], [0.026, 0.046, 0.022], [0, 0, 0.15], false);
(function smallIntestine() {
  const pts = []; let row = 0;
  for (let yy = 1.035; yy > 0.945; yy -= 0.015, row++) {
    for (let i = 0; i <= 6; i++) {
      const tx = row % 2 ? 1 - i / 6 : i / 6;
      pts.push([-0.065 + tx * 0.13, yy + Math.sin(i * 1.7 + row) * 0.004, 0.035 + 0.02 * Math.sin(i * 1.3 + row * 2)]);
    }
  }
  tube('gut', 'organs', O('gut', 0xd99c8a), pts, 0.011, false, 400);
})();
tube('gut', 'organs', O('gut', 0xc7836e), [[-0.085, 0.93, 0.03], [-0.092, 1.0, 0.035], [-0.085, 1.068, 0.042], [0, 1.062, 0.062], [0.085, 1.075, 0.042], [0.095, 1.0, 0.03], [0.09, 0.94, 0.03], [0.05, 0.91, 0.035], [0.01, 0.92, 0.03]], 0.02, false, 120);
ell('bladder', 'organs', O('bladder', 0xd7b38e), [0, 0.885, 0.045], [0.035, 0.03, 0.03], null, false);

// ---- Skeleton -------------------------------------------------------------------------------
const B = (id) => mat(id, 'skeleton', BONE);
const socket = mat('', 'skeleton', { color: 0x8a7b6c, roughness: 0.95 });
ell('skull', 'skeleton', B('skull'), [0, 1.648, -0.008], [0.074, 0.088, 0.094], null, false);
ell('skull', 'skeleton', B('skull'), [0, 1.59, 0.045], [0.056, 0.06, 0.05], null, false);
ell('skull', 'skeleton', B('skull'), [0, 1.546, 0.04], [0.05, 0.025, 0.05], null, false);
ell('skull', 'skeleton', socket, [0.027, 1.622, 0.08], [0.021, 0.018, 0.012], null, true);
ell('skull', 'skeleton', socket, [0, 1.588, 0.093], [0.009, 0.011, 0.006], null, false);
(function spine() {
  const c = new THREE.CatmullRomCurve3([[0, 1.53, -0.025], [0, 1.45, -0.035], [0, 1.33, -0.065], [0, 1.2, -0.06], [0, 1.08, -0.04], [0, 0.985, -0.05]].map(V));
  for (let i = 0; i < 24; i++) {
    const u = i / 23, p = c.getPointAt(u), tan = c.getTangentAt(u);
    const r = 0.011 + 0.009 * u;
    const v = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.014, 14), B('spine'));
    v.position.copy(p); v.quaternion.setFromUnitVectors(Y, tan); reg(v, 'spine', 'skeleton');
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.01, 0.022), B('spine'));
    sp.position.set(0, p.y - 0.004, p.z - 0.02); reg(sp, 'spine', 'skeleton');
  }
  const sac = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.08, 16), B('spine'));
  sac.position.set(0, 0.94, -0.06); sac.rotation.x = Math.PI + 0.35; reg(sac, 'spine', 'skeleton');
})();
for (let i = 0; i < 12; i++) {
  const y0 = 1.43 - i * 0.022;
  const w = 0.065 + 0.07 * Math.sin(Math.PI * Math.min(1, (i + 2) / 14));
  const pts = [[0.014, y0, -0.06], [w * 0.6, y0 - 0.004, -0.072], [w, y0 - 0.02, -0.02]];
  if (i < 7) pts.push([w * 0.88, y0 - 0.045, 0.045], [0.02, y0 - 0.07, 0.085 - i * 0.002]);
  else if (i < 10) pts.push([w * 0.85, y0 - 0.045, 0.05], [0.05 + (i - 7) * 0.012, y0 - 0.09, 0.07]);
  else pts.push([w * 0.85, y0 - 0.035, 0.01]);
  tube('ribs', 'skeleton', B('ribs'), pts, 0.0055, true, 40);
}
(function sternum() {
  const s = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.15, 0.012), B('ribs'));
  s.position.set(0, 1.335, 0.086); s.rotation.x = -0.15; reg(s, 'ribs', 'skeleton');
})();
tube('shoulder', 'skeleton', B('shoulder'), [[0.015, 1.45, 0.062], [0.08, 1.457, 0.056], [0.165, 1.466, 0.0]], 0.008, true);
ell('shoulder', 'skeleton', B('shoulder'), [0.105, 1.35, -0.085], [0.055, 0.07, 0.01], [0, 0.35, 0.1], true);
ell('pelvis', 'skeleton', B('pelvis'), [0.092, 0.99, -0.01], [0.07, 0.065, 0.018], [0, -0.7, 0.15], true);
tube('pelvis', 'skeleton', B('pelvis'), [[0.085, 0.94, 0.0], [0.07, 0.9, 0.04], [0.0, 0.885, 0.06]], 0.012, true);
ell('pelvis', 'skeleton', B('pelvis'), [0.06, 0.885, -0.02], [0.025, 0.03, 0.025], null, true);
boneSeg('armbones', B('armbones'), [0.212, 1.39, 0], [0.255, 1.13, 0], 0.012, 1.7, true);
boneSeg('armbones', B('armbones'), [0.257, 1.12, 0.008], [0.29, 0.885, 0.04], 0.008, 1.5, true);
boneSeg('armbones', B('armbones'), [0.25, 1.13, -0.01], [0.285, 0.885, 0.02], 0.007, 1.5, true);
for (let f = 0; f < 5; f++) boneSeg('armbones', B('armbones'), [0.295, 0.85, 0.02 + f * 0.009], [0.3 + (f - 2) * 0.004, 0.75 + (f === 0 ? 0.04 : 0), 0.025 + f * 0.012], 0.0035, 1.3, true);
ell('femur', 'skeleton', B('femur'), [0.075, 0.93, 0], [0.024, 0.024, 0.024], null, true);
boneSeg('femur', B('femur'), [0.075, 0.93, 0], [0.105, 0.905, 0], 0.012, 1.2, true);
boneSeg('femur', B('femur'), [0.102, 0.9, 0], [0.1, 0.52, 0.005], 0.014, 1.6, true);
ell('shin', 'skeleton', B('shin'), [0.1, 0.5, 0.05], [0.02, 0.024, 0.01], null, true);
boneSeg('shin', B('shin'), [0.098, 0.49, 0.005], [0.1, 0.085, -0.005], 0.013, 1.5, true);
boneSeg('shin', B('shin'), [0.122, 0.47, -0.012], [0.12, 0.09, -0.015], 0.006, 1.4, true);
ell('shin', 'skeleton', B('shin'), [0.1, 0.05, -0.01], [0.03, 0.025, 0.045], null, true);
for (let f = 0; f < 5; f++) boneSeg('shin', B('shin'), [0.1, 0.04, 0.025], [0.075 + f * 0.012, 0.02, 0.11 - Math.abs(f - 1) * 0.008], 0.004, 1.3, true);

// Part centres in body space (body rotation is still 0 here).
body.updateMatrixWorld(true);
const centre = {};
Object.keys(parts).forEach((id) => {
  const box = new THREE.Box3();
  parts[id].meshes.forEach((m) => box.expandByObject(m));
  centre[id] = box.getCenter(new THREE.Vector3());
});

// ---- State ----------------------------------------------------------------------------------
let layer = 'skin';
const cur = {};
let rotY = 0, vel = 0, targetRot = null, autoSpin = true, lastTouch = 0;
let selected = null, hovered = null, moods = {}, names = {};

function setLayer(l, fromUser) {
  if (!LAYERS.includes(l) || l === layer) return;
  layer = l;
  if (selected && parts[selected] && parts[selected].layer !== l) setSelected(null, true);
  if (fromUser) post({ t: 'layer', layer: l });
}
function setSelected(id, fromUser) {
  selected = id && parts[id] ? id : null;
  if (selected) {
    const c = centre[selected];
    targetRot = Math.atan2(-c.x, c.z);
    cam.tY = Math.min(1.5, Math.max(0.35, c.y));
    cam.tDist = selected === 'skin' ? fitDist() : 2.3;
    autoSpin = false;
  } else {
    targetRot = null; cam.tY = BASE.y; cam.tDist = fitDist();
  }
  if (fromUser) post({ t: 'select', id: selected });
}
window.setLayer = (l) => setLayer(l, false);
window.select = (id) => { if (id && parts[id] && parts[id].layer !== layer) setLayer(parts[id].layer, true); setSelected(id, false); };
window.setInfo = (d) => { moods = d.moods || {}; names = d.names || {}; };

// ---- Picking --------------------------------------------------------------------------------
const ray = new THREE.Raycaster();
function pickAt(x, y) {
  ray.setFromCamera(new THREE.Vector2((x / W) * 2 - 1, -(y / H) * 2 + 1), camera);
  const hit = ray.intersectObjects(pick[layer], false)[0];
  return hit ? hit.object.userData.id || null : null;
}

// ---- Gestures -------------------------------------------------------------------------------
const el = renderer.domElement, ring = document.getElementById('ring'), ringLabel = document.getElementById('ringLabel');
const tagEl = document.getElementById('tag'), dotEl = document.getElementById('dot');
const pts = new Map();
let hold = null, pinch = null, lastHover = 0;

function advance(depth) {
  if (!hold || hold.moved || pts.size !== 1 || depth <= hold.depth || hold.start + depth > 3) return;
  hold.depth = depth;
  setLayer(LAYERS[hold.start + depth], true);
  if (navigator.vibrate) navigator.vibrate(12);
}
function endHold() { if (hold) hold.timers.forEach(clearTimeout); hold = null; hovered = null; ring.style.opacity = 0; ringLabel.style.opacity = 0; }
el.addEventListener('pointerdown', (e) => {
  try { el.setPointerCapture(e.pointerId); } catch (_) { /* synthetic or already released */ }
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  autoSpin = false; lastTouch = performance.now(); targetRot = null;
  if (pts.size === 1) hold = { x: e.clientX, y: e.clientY, lx: e.clientX, t: performance.now(), moved: false, depth: 0, start: LAYERS.indexOf(layer), timers: [] };
  if (hold) hold.timers = HOLD_MS.map((ms, i) => setTimeout(() => advance(i + 1), ms));
  else {
    endHold();
    const [a, b] = [...pts.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: cam.tDist };
  }
});
el.addEventListener('pointermove', (e) => {
  if (!pts.has(e.pointerId)) return;
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  lastTouch = performance.now();
  if (pinch && pts.size === 2) {
    const [a, b] = [...pts.values()];
    cam.tDist = Math.min(4.6, Math.max(1.3, pinch.dist * pinch.d / Math.max(20, Math.hypot(a.x - b.x, a.y - b.y))));
    return;
  }
  if (!hold) return;
  if (!hold.moved && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 9) {
    hold.moved = true; ring.style.opacity = 0; ringLabel.style.opacity = 0; hovered = null;
  }
  if (hold.moved) {
    const dx = e.clientX - hold.lx;
    rotY += dx * 0.011; vel = dx * 0.011; hold.lx = e.clientX;
  }
});
function release(e, cancelled) {
  if (!pts.has(e.pointerId)) return;
  pts.delete(e.pointerId);
  if (pts.size < 2) pinch = null;
  if (!hold || cancelled) { endHold(); return; }
  const held = performance.now() - hold.t;
  if (!hold.moved) {
    const id = pickAt(hold.x, hold.y);
    if (held < HOLD_MS[0]) setSelected(id === selected ? null : id, true);
    else if (id) setSelected(id, true);
  }
  endHold();
}
el.addEventListener('pointerup', (e) => release(e, false));
el.addEventListener('pointercancel', (e) => release(e, true));

// ---- Frame ----------------------------------------------------------------------------------
const tmp = new THREE.Vector3();
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;

  // Hold: deeper the longer you press.
  if (hold && !hold.moved && pts.size === 1) {
    const t = now - hold.t;
    // Each step of holding goes one layer deeper than where the press started.
    const steps = 3 - hold.start;
    const depth = hold.depth;
    const idx = hold.start + depth;
    if (t > 160 && steps > 0) {
      const p = Math.min(1, t / HOLD_MS[steps - 1]);
      ring.style.transform = 'translate(' + hold.x + 'px,' + hold.y + 'px)';
      ring.style.background = 'conic-gradient(#8E2F28 ' + (p * 360).toFixed(1) + 'deg, rgba(28,27,25,.16) 0)';
      ring.style.opacity = 1;
      ringLabel.style.transform = 'translate(' + hold.x + 'px,' + hold.y + 'px) translate(-50%,-66px)';
      ringLabel.textContent = depth ? LABEL[LAYERS[idx]] : 'HOLD';
      ringLabel.style.opacity = 1;
    }
    if (depth > 0 && now - lastHover > 110) { hovered = pickAt(hold.x, hold.y); lastHover = now; }
    if (hold.moved) hold.timers.forEach(clearTimeout);
  }

  // Turning.
  if (!hold || hold.moved) {
    if (targetRot !== null) {
      let d = targetRot - rotY;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      rotY += d * Math.min(1, dt * 4);
      if (Math.abs(d) < 0.002) targetRot = null;
    } else if (!pts.size) {
      rotY += vel; vel *= 0.93;
      if (!autoSpin && !selected && now - lastTouch > 6000) autoSpin = true;
      if (autoSpin && Math.abs(vel) < 0.001) rotY += dt * 0.28;
    }
  }
  body.rotation.y = rotY;

  // Layers fade into each other.
  GROUPS.forEach((l) => {
    const tgt = target(l);
    if (cur[l] === undefined) cur[l] = tgt;
    cur[l] += (tgt - cur[l]) * Math.min(1, dt * 7);
    if (Math.abs(cur[l] - tgt) < 0.003) cur[l] = tgt;
    groups[l].visible = cur[l] > 0.01;
    layerMats[l].forEach((m) => {
      m.opacity = cur[l];
      const tr = cur[l] < 0.999;
      if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; }
      m.depthWrite = cur[l] > 0.5;
    });
  });

  // Highlight: chosen part glows; others show how your habits treat them.
  const pulse = 0.5 + 0.5 * Math.sin(now / 260);
  Object.keys(parts).forEach((id) => {
    const m = parts[id].meshes[0].material;
    const mood = moods[id];
    if (id === selected || id === hovered) { m.emissive.setHex(0xffd9c2); m.emissiveIntensity = 0.28 + 0.12 * pulse; }
    else if (mood === 'happy' && layer !== 'skin') { m.emissive.setHex(0x4f8a52); m.emissiveIntensity = 0.22; }
    else if (mood === 'strained' && layer !== 'skin') { m.emissive.setHex(0xd08a2a); m.emissiveIntensity = 0.12 + 0.14 * pulse; }
    else { m.emissive.setHex(0x000000); m.emissiveIntensity = 0; }
  });

  groups.muscleGlow.children.forEach((g) => {
    const on = g.userData.id === selected || g.userData.id === hovered;
    g.visible = on;
    if (on) g.material.opacity = cur.muscleGlow * (0.35 + 0.2 * pulse);
  });

  // Camera eases toward its target.
  cam.dist += (cam.tDist - cam.dist) * Math.min(1, dt * 4);
  cam.y += (cam.tY - cam.y) * Math.min(1, dt * 4);
  camera.position.set(0, cam.y + 0.05, cam.dist);
  camera.lookAt(0, cam.y, 0);

  // Name tag on the chosen part.
  if (selected && names[selected]) {
    tmp.copy(centre[selected]).applyMatrix4(body.matrixWorld).project(camera);
    const sx = (tmp.x * 0.5 + 0.5) * W, sy = (-tmp.y * 0.5 + 0.5) * H;
    dotEl.style.transform = 'translate(' + sx + 'px,' + sy + 'px)';
    tagEl.textContent = names[selected];
    const left = sx > W * 0.6;
    tagEl.style.transform = 'translate(' + sx + 'px,' + sy + 'px) translate(' + (left ? 'calc(-100% - 12px)' : '12px') + ',-50%)';
    dotEl.style.opacity = 1; tagEl.style.opacity = 1;
  } else { dotEl.style.opacity = 0; tagEl.style.opacity = 0; }

  renderer.render(scene, camera);
}
addEventListener('resize', () => {
  W = innerWidth; H = innerHeight;
  renderer.setSize(W, H); camera.aspect = W / H; camera.updateProjectionMatrix();
  if (!selected) cam.tDist = fitDist();
});
cam.dist = cam.tDist = fitDist();
requestAnimationFrame(frame);
post({ t: 'ready', parts: Object.keys(parts) });

// ---- Generated models ----------------------------------------------------------------------
function fitReal(obj) {
  const box = new THREE.Box3().setFromObject(obj), size = box.getSize(new THREE.Vector3());
  obj.scale.setScalar(1.74 / size.y);
  obj.updateMatrixWorld(true);
  box.setFromObject(obj);
  const c = box.getCenter(new THREE.Vector3());
  obj.position.set(-c.x, -box.min.y, -c.z);
}
function meshesOf(obj) { const out = []; obj.traverse((o) => { if (o.isMesh) out.push(o); }); return out; }
function useMat(m, group) {
  m.userData.base = m.emissive ? m.emissive.clone() : null;
  layerMats[group].add(m);
}
(async function loadReal() {
  try {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const loader = new GLTFLoader();
    const load = (name) => loader.loadAsync(MODEL_BASE + name);
    const skinGltf = await load('skin.glb');
    const skin = skinGltf.scene; fitReal(skin); groups.skinReal.add(skin);
    const sm = meshesOf(skin);
    sm.forEach((m) => { m.userData.id = 'skin'; useMat(m.material, 'skinReal'); });
    parts.skin.meshes = sm; pick.skin = sm; real.skin = true;
    post({ t: 'model', name: 'skin' });

    const muscleGltf = await load('muscle.glb');
    const mus = muscleGltf.scene; fitReal(mus); groups.muscleReal.add(mus);
    meshesOf(mus).forEach((m) => useMat(m.material, 'muscleReal'));
    // The built muscles stay as invisible tap targets; the chosen one glows over the model.
    Object.keys(parts).filter((id) => parts[id].layer === 'muscle').forEach((id) => {
      parts[id].meshes.forEach((src) => {
        const g = new THREE.Mesh(src.geometry, new THREE.MeshBasicMaterial({ color: 0xffc89a, transparent: true, opacity: 0, depthTest: false, depthWrite: false }));
        g.position.copy(src.position); g.quaternion.copy(src.quaternion); g.scale.copy(src.scale).multiplyScalar(1.04);
        g.userData.id = id; g.visible = false; g.renderOrder = 10;
        groups.muscleGlow.add(g);
      });
    });
    pick.muscle = pick.muscle.filter((m) => m.userData.id);
    real.muscle = true;
    post({ t: 'model', name: 'muscle' });
  } catch (e) {
    post({ t: 'log', msg: 'generated model not loaded: ' + e });
  }
})();
</script></body></html>`;
