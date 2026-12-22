// SOFT HOURS — a small dreamcore VR horror game.
// Movement: hands-only push locomotion. Your hands stick to whatever they touch,
// and moving a stuck hand moves your body the opposite way. Let go mid-push to fling.
import * as THREE from 'three';
import { createKit, store, cleanMap, encodeMap, decodeMap, sendMap, getMap, readGameMaps, library, newBaseMap, BASES, CEILING, SPEEDS, FLOORS } from './maps.js';
import { createEditor } from './editor.js';

// ---------------------------------------------------------------- tuning
const T = {
  gravity: 9.8,
  handRadius: 0.07,
  releaseMargin: 0.03,     // how far a hand must leave a surface before it unsticks
  maxSpeed: 7.0,           // m/s cap on flings
  flingBoost: 1.15,        // extra speed when the last hand lets go
  velFrames: 6,            // frames averaged for fling velocity
  airDrag: 0.15,
  groundFriction: 7.0,
  headRadius: 0.18,
  bodyRadius: 0.22,
  bodyDrop: 0.3,           // body sphere sits this far under the head: eyes end up ~0.52 m off the ground (Darren: lower)
  snapTurn: Math.PI / 6,
  memories: 5,
  watcherGrace: 15,        // seconds before it starts moving
  watcherSpeed: 1.0,       // m/s, +watcherSpeedPer per music box found
  watcherSpeedPer: 0.3,
  catchDist: 0.9,
};

// ---------------------------------------------------------------- seeded random
let seed = Number(new URLSearchParams(location.search).get('seed')) || ((Math.random() * 1e9) | 0);
function rand() { // mulberry32
  seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (a) => a[Math.floor(rand() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------------------------------------------------------------- renderer / scene
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFoveation(1);
renderer.shadowMap.enabled = true;          // desktop only; switched off when entering VR to keep the Quest smooth
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();

const hemi = new THREE.HemisphereLight(0xfff6fc, 0xe6c8f0, 2.1);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffeef6, 0.9);
sun.position.set(-3, 10, 4);
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 80 });
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);

const rig = new THREE.Group();
scene.add(rig);
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 400);   // far enough to see the giant eye down the 200 m path
camera.position.set(0, 1.0, 0);
rig.add(camera);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------------------------------------------------------- textures
function canvasTex(size, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function tileTex(base, grout, n = 4, speckle = 0) {
  return canvasTex(256, (g, s) => {
    g.fillStyle = grout; g.fillRect(0, 0, s, s);
    const w = s / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      g.fillStyle = base; g.fillRect(i * w + 2, j * w + 2, w - 4, w - 4);
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(i * w + 4, j * w + 4, w - 8, 3);
      if (speckle && Math.random() < speckle) { g.fillStyle = 'rgba(120,90,140,0.07)'; g.fillRect(i * w + 2, j * w + 2, w - 4, w - 4); }
    }
  });
}

function makeSkyTexture(top = '#9fc9ff', mid = '#e8d2ff', horizon = '#f6dcea', low = '#ffe9f2', sun = true, sunColor = null) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, top);
  grad.addColorStop(0.38, mid);
  grad.addColorStop(0.5, horizon);
  grad.addColorStop(1, low);
  g.fillStyle = grad; g.fillRect(0, 0, 1024, 512);
  if (sunColor) { // low golden-hour sun with a wide warm glow across the horizon
    const hg = g.createLinearGradient(0, 180, 0, 300);
    hg.addColorStop(0, 'rgba(255,200,140,0)'); hg.addColorStop(0.7, 'rgba(255,196,140,0.55)'); hg.addColorStop(1, 'rgba(255,214,170,0.2)');
    g.fillStyle = hg; g.fillRect(0, 180, 1024, 120);
    const sg2 = g.createRadialGradient(431, 215, 4, 431, 215, 140);
    sg2.addColorStop(0, 'rgba(255,250,225,1)'); sg2.addColorStop(0.15, sunColor); sg2.addColorStop(1, 'rgba(255,200,150,0)');
    g.fillStyle = sg2; g.fillRect(231, 65, 400, 300);
    sun = false;
  }
  // a soft, too-large sun
  if (sun) {
  const sg = g.createRadialGradient(300, 150, 10, 300, 150, 110);
  sg.addColorStop(0, 'rgba(255,255,240,1)'); sg.addColorStop(0.45, 'rgba(255,244,220,0.9)'); sg.addColorStop(1, 'rgba(255,230,240,0)');
  g.fillStyle = sg; g.beginPath(); g.arc(300, 150, 110, 0, Math.PI * 2); g.fill();
  }
  // clouds
  for (let i = 0; i < 70; i++) {
    const x = Math.random() * 1024, y = 120 + Math.random() * 120, r = 15 + Math.random() * 40;
    for (const ox of [x - 1024, x, x + 1024]) { // wrap so the sky has no seam
      const cg = g.createRadialGradient(ox, y, 0, ox, y, r);
      cg.addColorStop(0, 'rgba(255,255,255,0.85)'); cg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = cg; g.beginPath(); g.arc(ox, y, r, 0, Math.PI * 2); g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function faceTex() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = '#fbf3f6'; g.fillRect(0, 0, s, s);
    g.fillStyle = '#1a1018';
    g.beginPath(); g.ellipse(100, 122, 11, 20, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(156, 122, 11, 20, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#1a1018'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(52, 150); g.quadraticCurveTo(128, 205, 204, 150); g.stroke();
    g.fillStyle = 'rgba(255,150,190,0.35)';
    g.beginPath(); g.arc(78, 150, 12, 0, 7); g.fill(); g.beginPath(); g.arc(178, 150, 12, 0, 7); g.fill();
  }, false);
}

function glowTex(color) {
  return canvasTex(128, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, color); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  }, false);
}

const NB = { W: 48 };
const RANCH = { halfW: 4.6, halfD: 3.0, wallH: 2.6, roofH: 1.3, over: 0.35, doorX: -1.2, garageX: 3.0 };
const R = Math.random;
function noise(g, w, h, n, dark = 0.08, light = 0.08, size = 2) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = R() < 0.5 ? `rgba(0,0,0,${R() * dark})` : `rgba(255,255,255,${R() * light})`;
    g.fillRect(R() * w, R() * h, size, size);
  }
}
function canvasTexWH(w, h, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
// painted clapboard siding: 8 boards per texture repeat (1.2 m)
function sidingTex() {
  return canvasTex(512, (g, s) => {
    const bh = s / 8;
    for (let b = 0; b < 8; b++) {
      const y = b * bh, tone = 246 + (R() * 4 | 0);
      const gr = g.createLinearGradient(0, y, 0, y + bh);
      gr.addColorStop(0, `rgb(${tone + 6},${tone + 6},${tone + 3})`);
      gr.addColorStop(0.8, `rgb(${tone - 4},${tone - 4},${tone - 8})`);
      gr.addColorStop(0.93, `rgb(${tone - 30},${tone - 30},${tone - 32})`);
      gr.addColorStop(1, `rgb(${tone - 70},${tone - 70},${tone - 66})`);
      g.fillStyle = gr; g.fillRect(0, y, s, bh);
      for (let i = 0; i < 14; i++) { // faint wood grain under the paint
        g.strokeStyle = `rgba(150,140,120,${R() * 0.05})`;
        g.beginPath(); const gy = y + 4 + R() * (bh - 12); g.moveTo(0, gy); g.lineTo(s, gy + (R() - 0.5) * 3); g.stroke();
      }
    }
    noise(g, s, s, 6000, 0.05, 0.05, 1);
  });
}
// grey architectural asphalt shingles
function shingleTex() {
  return canvasTex(512, (g, s) => {
    const rh = 64;
    g.fillStyle = '#55585e'; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += rh) {
      let x = -R() * 60;
      while (x < s) {
        const w = 40 + R() * 70, v = 118 + (R() * 34 | 0);
        g.fillStyle = `rgb(${v},${v + 2},${v + 7})`;
        g.fillRect(x + 1, y + 6, w - 2, rh - 6);
        x += w;
      }
      const sh = g.createLinearGradient(0, y, 0, y + 10);
      sh.addColorStop(0, 'rgba(20,20,24,0.75)'); sh.addColorStop(1, 'rgba(20,20,24,0)');
      g.fillStyle = sh; g.fillRect(0, y, s, 10);
    }
    noise(g, s, s, 40000, 0.35, 0.25, 1); // granules
  });
}
function stuccoTex() {
  return canvasTex(256, (g, sz) => {
    g.fillStyle = '#f3efe8'; g.fillRect(0, 0, sz, sz);
    noise(g, sz, sz, 14000, 0.07, 0.09, 2);
  });
}
function garageTex() {
  return canvasTexWH(512, 416, (g, w, h) => {
    g.fillStyle = '#f7f4ee'; g.fillRect(0, 0, w, h);
    const rows = 4, rh = h / rows;
    for (let r = 0; r < rows; r++) {
      g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, r * rh, w, 4);
      for (let c = 0; c < 8; c++) {
        const x = 10 + c * (w - 20) / 8, y = r * rh + 14, pw = (w - 20) / 8 - 10, ph = rh - 28;
        g.fillStyle = 'rgba(0,0,0,0.08)'; g.fillRect(x, y, pw, ph);
        g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(x, y, pw, 3);
      }
    }
    noise(g, w, h, 3000, 0.05, 0.05, 1);
  }, false);
}
function brickTex() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = '#b9b2a8'; g.fillRect(0, 0, s, s);
    const bh = 16, bw = 56;
    for (let r = 0; r < s / bh; r++) for (let x = (r % 2 ? -bw / 2 : 0); x < s; x += bw) {
      const v = R();
      g.fillStyle = `rgb(${140 + v * 50 | 0},${62 + v * 25 | 0},${48 + v * 18 | 0})`;
      g.fillRect(x + 2, r * bh + 2, bw - 4, bh - 3);
    }
    noise(g, s, s, 5000, 0.2, 0.08, 1);
  });
}
function concreteTex() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = '#b7b5b0'; g.fillRect(0, 0, s, s);
    noise(g, s, s, 9000, 0.12, 0.12, 2);
  });
}
// double-hung window: reflective glass, white muntins, a sheer curtain inside
function windowTex() {
  return canvasTexWH(256, 336, (g, w, h) => {
    const gl = g.createLinearGradient(0, 0, 0, h);
    gl.addColorStop(0, '#c7ced8'); gl.addColorStop(0.45, '#6b7584'); gl.addColorStop(1, '#1d222b');
    g.fillStyle = gl; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(235,232,225,0.22)';                       // curtains
    g.fillRect(10, 10, 60, h - 20); g.fillRect(w - 70, 10, 60, h - 20);
    g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 3;
    for (let x = 14; x < 70; x += 10) { g.beginPath(); g.moveTo(x, 10); g.lineTo(x + 4, h - 10); g.stroke(); g.beginPath(); g.moveTo(w - x, 10); g.lineTo(w - x - 4, h - 10); g.stroke(); }
    const rf = g.createLinearGradient(0, 0, w, h);                // reflection streak
    rf.addColorStop(0.25, 'rgba(255,255,255,0)'); rf.addColorStop(0.38, 'rgba(255,255,255,0.22)'); rf.addColorStop(0.5, 'rgba(255,255,255,0)');
    g.fillStyle = rf; g.fillRect(0, 0, w, h);
    g.fillStyle = '#f4f4f1';                                       // sash + muntins
    g.fillRect(0, 0, w, 10); g.fillRect(0, h - 10, w, 10); g.fillRect(0, 0, 10, h); g.fillRect(w - 10, 0, 10, h);
    g.fillRect(0, h / 2 - 8, w, 16);
    for (const y of [h / 4, (3 * h) / 4]) g.fillRect(0, y - 3, w, 6);
    for (const x of [w / 3, (2 * w) / 3]) g.fillRect(x - 3, 0, 6, h);
  }, false);
}
// six-panel front door with a brass knob
function doorTex() {
  return canvasTexWH(256, 544, (g, w, h) => {
    g.fillStyle = '#56657a'; g.fillRect(0, 0, w, h);
    const panel = (x, y, pw, ph) => {
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, y, pw, ph);
      g.fillStyle = '#5d6d83'; g.fillRect(x + 6, y + 6, pw - 12, ph - 12);
      g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x, y, pw, 4); g.fillRect(x, y, 4, ph);
    };
    for (const x of [30, 140]) { panel(x, 30, 86, 110); panel(x, 170, 86, 150); panel(x, 350, 86, 160); }
    g.fillStyle = '#c9a55a'; g.beginPath(); g.arc(214, 300, 11, 0, 7); g.fill();
    g.fillStyle = '#e6c97f'; g.beginPath(); g.arc(211, 297, 4, 0, 7); g.fill();
    g.fillStyle = '#b8954f'; g.beginPath(); g.arc(214, 258, 8, 0, 7); g.fill();
    noise(g, w, h, 4000, 0.08, 0.05, 1);
  }, false);
}
function shutterTex() {
  return canvasTexWH(128, 384, (g, w, h) => {
    g.fillStyle = '#3d4855'; g.fillRect(0, 0, w, h);
    for (let y = 16; y < h - 16; y += 12) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(12, y, w - 24, 3); g.fillStyle = 'rgba(255,255,255,0.1)'; g.fillRect(12, y + 3, w - 24, 2); }
    g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 4; g.strokeRect(8, 8, w - 16, h - 16);
  }, false);
}
function picketTex() {
  return canvasTex(256, (g, s) => {
    g.clearRect(0, 0, s, s);
    for (let x = 6; x < s; x += 32) {
      const gr = g.createLinearGradient(x, 0, x + 18, 0);
      gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#d9d8d3');
      g.fillStyle = gr;
      g.fillRect(x, 40, 18, s - 40);
      g.beginPath(); g.moveTo(x, 40); g.lineTo(x + 9, 16); g.lineTo(x + 18, 40); g.fill();
    }
    g.fillStyle = '#e9e8e3'; g.fillRect(0, 90, s, 14); g.fillRect(0, 200, s, 14);
  });
}
function neighbourhoodGroundTex() {
  const W = NB.W, px = 2048, k = px / W;
  const P = (v) => (v + W / 2) * k;
  return canvasTex(px, (g) => {
    g.fillStyle = '#5c9c38'; g.fillRect(0, 0, px, px);            // lawn
    for (let z = -W / 2; z < W / 2; z += 1.2) {                     // mowing stripes
      g.fillStyle = Math.round(z / 1.2) % 2 ? 'rgba(255,255,230,0.06)' : 'rgba(0,30,0,0.05)';
      g.fillRect(0, P(z), px, 1.2 * k);
    }
    for (let i = 0; i < 160000; i++) {                               // blades
      const v = R();
      g.fillStyle = v < 0.5 ? `rgba(40,90,20,${0.12 + v * 0.25})` : `rgba(170,215,110,${(v - 0.5) * 0.35})`;
      g.fillRect(R() * px, R() * px, 2, 3);
    }
    // sidewalks with expansion joints
    g.fillStyle = '#ddd5c6';
    g.fillRect(0, P(-4.2), px, 1.6 * k); g.fillRect(0, P(2.6), px, 1.6 * k);
    g.fillRect(P(-4.2), 0, 1.6 * k, px); g.fillRect(P(2.6), 0, 1.6 * k, px);
    g.fillStyle = 'rgba(90,88,82,0.5)';
    for (let x = 0; x < px; x += 1.5 * k) { g.fillRect(x, P(-4.2), 2, 1.6 * k); g.fillRect(x, P(2.6), 2, 1.6 * k); g.fillRect(P(-4.2), x, 1.6 * k, 2); g.fillRect(P(2.6), x, 1.6 * k, 2); }
    // asphalt
    g.fillStyle = '#a9a7a1';                                         // curbs
    for (const e of [-2.75, 2.6]) { g.fillRect(0, P(e), px, 0.15 * k); g.fillRect(P(e), 0, 0.15 * k, px); }
    g.fillStyle = '#86868a';
    g.fillRect(0, P(-2.6), px, 5.2 * k); g.fillRect(P(-2.6), 0, 5.2 * k, px);
    // speckle (clipped roughly to roads by drawing only in road bands)
    for (let i = 0; i < 160000; i++) {
      const along = R() * px, across = P(-2.6) + R() * 5.2 * k;
      const c = R() < 0.5 ? `rgba(0,0,0,${R() * 0.12})` : `rgba(255,255,255,${R() * 0.08})`;
      g.fillStyle = c;
      if (R() < 0.5) g.fillRect(along, across, 1, 1); else g.fillRect(across, along, 1, 1);
    }
    g.strokeStyle = 'rgba(40,40,42,0.25)'; g.lineWidth = 1;              // cracks
    for (let i = 0; i < 25; i++) {
      let x = R() * px, y = P(-2.4) + R() * 4.8 * k;
      g.beginPath(); g.moveTo(x, y);
      for (let j = 0; j < 6; j++) { x += (R() - 0.3) * 40; y += (R() - 0.5) * 30; g.lineTo(x, y); }
      g.stroke();
    }
    // front walks and driveways (front row is rotated 180°, so local x flips)
    for (const hx of [9, 19, -19, -9]) for (const side of [1, -1]) {
      const flip = side > 0 ? -1 : 1;
      const z0 = side > 0 ? 4.2 : -9.0, len = 4.8;
      const dx = hx + flip * RANCH.garageX, wx = hx + flip * RANCH.doorX;
      g.fillStyle = '#d6cfbf'; g.fillRect(P(dx - 1.5), P(z0), 3.0 * k, len * k);
      g.fillStyle = 'rgba(80,70,60,0.12)'; g.fillRect(P(dx - 0.9), P(z0), 0.5 * k, len * k); g.fillRect(P(dx + 0.4), P(z0), 0.5 * k, len * k);
      g.fillStyle = '#ddd5c6'; g.fillRect(P(wx - 0.5), P(z0), 1.0 * k, len * k);
      g.fillStyle = 'rgba(90,88,82,0.4)';
      for (let z = z0; z < z0 + len; z += 1.2) { g.fillRect(P(wx - 0.5), P(z), 1.0 * k, 2); g.fillRect(P(dx - 1.5), P(z), 3.0 * k, 2); }
    }
  });
}

function eyeTex() {
  // a pale, grainy almond eye with a huge black pupil
  return canvasTex(256, (g, s) => {
    g.clearRect(0, 0, s, s);
    g.save();
    g.beginPath();
    g.moveTo(14, 128); g.quadraticCurveTo(128, 34, 242, 128); g.quadraticCurveTo(128, 214, 14, 128);
    g.closePath(); g.clip();
    const sc = g.createRadialGradient(128, 128, 20, 128, 128, 130);
    sc.addColorStop(0, '#e9e9e9'); sc.addColorStop(0.7, '#a9a9a9'); sc.addColorStop(1, '#2a2a2a');
    g.fillStyle = sc; g.fillRect(0, 0, s, s);
    g.fillStyle = '#050505'; g.beginPath(); g.arc(128, 126, 52, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.beginPath(); g.arc(112, 110, 5, 0, 7); g.fill();
    g.beginPath(); g.arc(141, 110, 3.5, 0, 7); g.fill();
    for (let i = 0; i < 3500; i++) {                               // film grain
      g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${Math.random() * 0.12})`;
      g.fillRect(Math.random() * s, Math.random() * s, 2, 2);
    }
    g.restore();
  }, false);
}

// photo-style textures shipped in assets/ (colour + normal map pairs)
const texLoader = new THREE.TextureLoader();
function photo(name, srgb = true) {
  const t = texLoader.load('./assets/' + name);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const PHOTO = {};
['grass', 'asphalt', 'concrete', 'stucco', 'shingles', 'brick', 'culvert_wall', 'culvert_floor', 'tunnel_wall'].forEach((n) => {
  PHOTO[n] = photo(n + '.jpg');
  if (n !== 'grass') PHOTO[n + '_n'] = photo(n + '_n.jpg', false);
});
const photoMat = (n, extra = {}) => new THREE.MeshLambertMaterial({ map: PHOTO[n], normalMap: PHOTO[n + '_n'] || null, ...extra });
// flat ground strip with UVs scaled so the texture repeats every `tile` metres
function stripGeo(w, d, tile, y = 0) {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / tile, uv.getY(i) * d / tile);
  g.translate(0, y, 0);
  return g;
}

const TEX = {
  floor: tileTex('#ffe3ef', '#f1c6da', 4),
  wall: tileTex('#f7fbff', '#cfe3f5', 4, 0.04),
  wallBlue: tileTex('#cfeaff', '#a9d2f0', 4),
  lilac: tileTex('#e6d6ff', '#c9b2ee', 2),
  mint: tileTex('#d4f7e8', '#a9e3cb', 2),
  water: canvasTex(256, (g, s) => {
    g.fillStyle = '#8fdcff'; g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 3;
    for (let i = 0; i < 26; i++) {
      const x = Math.random() * s, y = Math.random() * s;
      g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + 20, y - 10, x + 40, y + 10, x + 60, y); g.stroke();
    }
  }),
  siding: sidingTex(),
  shingle: shingleTex(),
  picket: picketTex(),
  brick: brickTex(),
  concrete: concreteTex(),
  window: windowTex(),
  door: doorTex(),
  shutter: shutterTex(),
  stucco: stuccoTex(),
  garage: garageTex(),
  goldenSky: makeSkyTexture('#5f6fb8', '#a99bcb', '#f1c79e', '#f6d9b8', true, '#ffd9a0'),
  pinkSky: makeSkyTexture(),
  greySky: makeSkyTexture('#c9ced8', '#dfe2e8', '#e9ebef', '#eef0f2', false),
};
TEX.picket.repeat.set(4, 1);


// ---------------------------------------------------------------- level building helpers
const colliders = [];   // THREE.Box3[] for the current level
const TILE = 0.6;       // metres per texture tile repeat
const MAT = {};
function mat(name) {
  if (!MAT[name]) MAT[name] = new THREE.MeshLambertMaterial({ map: TEX[name] });
  return MAT[name];
}
let buildRoot = scene;  // where addBox puts meshes while a level is being built

// Box with world-scaled UVs so tiles stay square on every face.
function boxGeo(w, h, d, tile = TILE) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // px nx py ny pz nz
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k;
    uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
  }
  return geo;
}

// x,z = centre; y0 = bottom; returns mesh
function addBox(x, y0, z, w, h, d, material, collide = true) {
  const m = new THREE.Mesh(boxGeo(w, h, d), typeof material === 'string' ? mat(material) : material);
  m.position.set(x, y0 + h / 2, z);
  buildRoot.add(m);
  if (collide) colliders.push(new THREE.Box3().setFromCenterAndSize(m.position, new THREE.Vector3(w, h, d)));
  return m;
}

function makeMemory(pos) {
  const g = new THREE.Group();
  g.position.copy(pos);
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.16), new THREE.MeshBasicMaterial({ color: 0xfff1a8 }));
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 0.18), new THREE.MeshBasicMaterial({ color: 0xffb8d9 }));
  lid.position.y = 0.095;
  const key = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.012, 6, 12), new THREE.MeshBasicMaterial({ color: 0xc9a8ff }));
  key.position.x = 0.14; key.rotation.y = Math.PI / 2;
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,240,170,0.9)'), depthWrite: false, fog: true }));
  halo.scale.set(1.1, 1.1, 1);
  g.add(box, lid, key, halo);
  buildRoot.add(g);
  return { group: g, key, base: pos.clone(), taken: false };
}

const clouds = [];
function buildClouds(root, color = 'rgba(255,255,255,0.95)') {
  clouds.length = 0;
  const tex = glowTex(color);
  for (let i = 0; i < 26; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true, opacity: 0.85 }));
    const r = 4 + rand() * 6;
    s.scale.set(r * 1.8, r, 1);
    s.position.set((rand() - 0.5) * 50, 9 + rand() * 8, (rand() - 0.5) * 50);
    s.userData.v = 0.2 + rand() * 0.4;
    root.add(s); clouds.push(s);
  }
}

// ================================================================ LEVEL 1: the neighbourhood
// One 48 m tile of street is built 3x3 times around you. When you cross a tile edge,
// you and every one-of-a-kind object get shifted back by one tile, so the street never ends.

// House parts in house-local space (front faces +z). [geometry, material, local matrices, tintedPerHouse]
// Low single-storey ranch house: living space on the left, attached garage on the right, one hip roof.
const HOUSE_COLORS = [0xf4a9b8, 0xf2b59c, 0xbfe38f, 0xf6e192, 0x93d6cf, 0xcdb8ec, 0xf8caa2, 0xb6e9c6, 0xa9c8f2];

function hipRoof(a, b, h, r) {
  // rectangle (±a, ±b) at y=0, ridge from (-r,h,0) to (r,h,0)
  const P = { fl: [-a, 0, b], fr: [a, 0, b], bl: [-a, 0, -b], br: [a, 0, -b], rl: [-r, h, 0], rr: [r, h, 0] };
  const tris = [
    ['fl', 'fr', 'rr'], ['fl', 'rr', 'rl'],      // front slope
    ['br', 'bl', 'rl'], ['br', 'rl', 'rr'],      // back slope
    ['bl', 'fl', 'rl'], ['fr', 'br', 'rr'],      // hips
    ['fl', 'bl', 'br'], ['fl', 'br', 'fr'],      // soffit underneath
  ];
  const pos = [], uv = [];
  for (const t of tris) {
    const [A, B, C] = t.map((k) => P[k]);
    const n = new THREE.Vector3().crossVectors(new THREE.Vector3(...B).sub(new THREE.Vector3(...A)), new THREE.Vector3(...C).sub(new THREE.Vector3(...A)));
    for (const p of [A, B, C]) {
      pos.push(...p);
      // project along the slope so shingle rows run along the eaves
      if (Math.abs(n.x) > Math.abs(n.z)) uv.push(p[2] / 2.0, (a - Math.abs(p[0])) * 1.6 / 2.0);
      else uv.push(p[0] / 2.0, (b - Math.abs(p[2])) * 1.6 / 2.0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

function houseParts() {
  const m4 = (x, y, z, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ')), new THREE.Vector3(sx, sy, sz));
  const lam = (o) => new THREE.MeshLambertMaterial(o);
  const { halfW, halfD, wallH, roofH, over, doorX, garageX } = RANCH;
  const stucco = photoMat('stucco');                                 // tinted per house
  const trim = lam({ color: 0xfbf8f2 });
  const roofMat = photoMat('shingles', { color: 0xc9a993, side: THREE.DoubleSide });
  const brick = photoMat('brick');
  const concrete = photoMat('concrete');
  const glass = new THREE.MeshBasicMaterial({ map: TEX.window });
  const door = lam({ map: TEX.door });
  const garage = lam({ map: TEX.garage });
  const bush = lam({ map: PHOTO.grass, color: 0x7fa86a });          // grass photo reads as dense leaves
  const leaf = lam({ map: PHOTO.grass, color: 0x93b77a });

  const a = halfW + over, b = halfD + over;
  const roof = hipRoof(a, b, roofH, a - b);
  roof.translate(0, wallH, 0);

  // windows: [x, z, rotation, width, height, centreY]
  const F = halfD, S = halfW;
  const wins = [
    [-3.2, F, 0, 1.9, 1.2, 1.45], [0.45, F, 0, 0.9, 1.0, 1.6],
    [-2.6, -F, Math.PI, 1.2, 1.1, 1.5], [1.4, -F, Math.PI, 1.2, 1.1, 1.5],
    [-S, 0, -Math.PI / 2, 1.1, 1.1, 1.5],
  ];
  const place = (cx, cz, ry, lx, ly, lz, sx = 1, sy = 1) => {
    const v = new THREE.Vector3(lx, 0, lz).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry);
    return m4(cx + v.x, ly, cz + v.z, ry, sx, sy, 1);
  };
  const casing = [], glassM = [], sill = [];
  for (const [x, z, r, w, h, y] of wins) {
    casing.push(place(x, z, r, 0, y, 0.03, w + 0.2, h + 0.2));
    glassM.push(place(x, z, r, 0, y, 0.065, w, h));
    sill.push(place(x, z, r, 0, y - h / 2 - 0.08, 0.08, w + 0.35, 1));
  }

  return [
    [boxGeo(halfW * 2 + 0.1, 0.25, halfD * 2 + 0.1, 1.5), concrete, [m4(0, 0.125, 0)]],                 // slab edge
    [boxGeo(halfW * 2, wallH - 0.25, halfD * 2, 1.5), stucco, [m4(0, 0.25 + (wallH - 0.25) / 2, 0)], true], // walls
    [roof, roofMat, [m4(0, 0, 0)]],
    [new THREE.BoxGeometry(a * 2, 0.18, 0.05), trim, [m4(0, wallH - 0.05, b), m4(0, wallH - 0.05, -b)]],  // fascia
    [new THREE.BoxGeometry(0.05, 0.18, b * 2), trim, [m4(a, wallH - 0.05, 0), m4(-a, wallH - 0.05, 0)]],
    [new THREE.BoxGeometry(1, 1, 0.06), trim, casing],
    [new THREE.BoxGeometry(1, 1, 0.02), glass, glassM],
    [new THREE.BoxGeometry(1, 0.06, 0.14), trim, sill],
    [new THREE.BoxGeometry(1.15, 2.25, 0.05), trim, [m4(doorX, 1.28, halfD + 0.02)]],                     // door casing
    [new THREE.BoxGeometry(0.95, 2.05, 0.06), door, [m4(doorX, 1.27, halfD + 0.04)]],
    [new THREE.BoxGeometry(2.8, 2.25, 0.05), trim, [m4(garageX, 1.12, halfD + 0.02)]],                    // garage
    [new THREE.BoxGeometry(2.6, 2.1, 0.06), garage, [m4(garageX, 1.05, halfD + 0.045)]],
    [new THREE.BoxGeometry(0.14, 0.24, 0.14), lam({ color: 0x3a3430 }), [m4(doorX + 0.75, 2.0, halfD + 0.1)]], // lantern
    [boxGeo(1.6, 0.3, 1.1, 1.5), concrete, [m4(doorX, 0.15, halfD + 0.55)]],
    [stripGeo(3.0, 4.8, 1.5, 0.012), concrete, [m4(garageX, 0, 5.4)]],                                   // driveway
    [stripGeo(1.0, 3.7, 1.5, 0.012), concrete, [m4(doorX, 0, 5.95)]],                                     // front walk                               // stoop
    [boxGeo(0.7, 1.9, 0.7, 1.4), brick, [m4(-2.6, wallH + 0.75, -0.9)]],                                   // chimney
    [new THREE.SphereGeometry(0.5, 12, 8), bush, [
      m4(-3.9, 0.35, halfD + 0.45, 0, 1.1, 0.75, 0.8), m4(-2.6, 0.35, halfD + 0.45, 0, 1.2, 0.8, 0.8),
      m4(0.3, 0.33, halfD + 0.45, 0, 1.0, 0.7, 0.8), m4(-4.3, 0.33, -halfD - 0.45, 0, 1.1, 0.75, 0.8)]],
    [new THREE.CylinderGeometry(0.12, 0.18, 2.6, 7), lam({ color: 0x5e4a3a }), [m4(-3.6, 1.3, 6.4), m4(-2.5, 1.3, -8)]],   // trees
    [new THREE.SphereGeometry(1.0, 14, 10), leaf, [
      m4(-3.6, 3.0, 6.4, 0, 1.4, 1.3, 1.4), m4(-3.0, 3.6, 6.1, 1, 0.9, 0.9, 0.9),
      m4(-2.5, 3.2, -8, 0, 1.7, 1.5, 1.7), m4(-1.8, 3.9, -7.6, 1, 1.1, 1.0, 1.1)]],
    [new THREE.BoxGeometry(0.1, 1.0, 0.1), lam({ color: 0x3b2f27 }), [m4(1.2, 0.5, 7.5)]],                 // mailbox
    [new THREE.BoxGeometry(0.26, 0.24, 0.46), lam({ color: 0x8a8f96 }), [m4(1.2, 1.1, 7.5)]],
    [picketFence(), lam({ map: TEX.picket, alphaTest: 0.5, side: THREE.DoubleSide }),
      [m4(0, 0, -11.8, 0, 10, 1, 1), m4(5, 0, -7.9, Math.PI / 2, 7.8, 1, 1), m4(-5, 0, -7.9, Math.PI / 2, 7.8, 1, 1)]],
  ];
}
function picketFence() {
  const fence = new THREE.PlaneGeometry(1, 1.1);
  fence.translate(0, 0.55, 0);
  return fence;
}
// collision boxes in house-local space: [cx, y0, cz, w, h, d]
const HOUSE_BOXES = [
  [0, 0, 0, 9.2, 2.6, 6],
  [0, 2.6, 0, 8.56, 0.43, 5.36], [0, 3.03, 0, 6.54, 0.43, 3.34], [0, 3.46, 0, 4.54, 0.44, 1.34],
  [-2.6, 2.6, -0.9, 0.7, 2.0, 0.7],
  [-1.2, 0, 3.55, 1.6, 0.3, 1.1],
  [1.2, 0, 7.5, 0.26, 1.22, 0.46],
  [-3.6, 0, 6.4, 0.3, 2.0, 0.3], [-3.6, 2.0, 6.4, 2.6, 2.4, 2.6],
  [-2.5, 0, -8, 0.36, 2.0, 0.36], [-2.5, 2.0, -8, 3.0, 2.6, 3.0],
  [0, 0, -11.8, 10, 1.1, 0.1], [5, 0, -7.9, 0.1, 1.1, 7.8], [-5, 0, -7.9, 0.1, 1.1, 7.8],
];

function buildNeighbourhood() {
  const root = new THREE.Group();
  buildRoot = root;
  const W = NB.W;
  const L = { name: 'neighbourhood', root, monster: stalker, uniques: [], uniqueBoxes: [], memories: [] };

  // ground: photo grass everywhere, then asphalt roads, concrete sidewalks and curbs per tile
  const ground = new THREE.Mesh(stripGeo(W * 5, W * 5, 3.0), photoMat('grass', { color: 0xc8e0a8 }));
  ground.receiveShadow = true;
  root.add(ground);
  {
    const H = W / 2, piece = H - 2.6;
    const asphalt = photoMat('asphalt');
    const concreteMat = photoMat('concrete');
    const curbMat = photoMat('concrete', { color: 0xf2efe8 });
    const parts = [
      // [geometry, material, per-tile offsets [x, z, rotY]]
      [stripGeo(W, 1.6, 1.5, 0.01), concreteMat, [[0, 3.4, 0], [0, -3.4, 0]]],
      [stripGeo(H - 4.2, 1.6, 1.5, 0.01), concreteMat, [[3.4, (H + 4.2) / 2, 0, 1], [-3.4, (H + 4.2) / 2, 0, 1], [3.4, -(H + 4.2) / 2, 0, 1], [-3.4, -(H + 4.2) / 2, 0, 1]]],
      [stripGeo(W, 5.2, 4.0, 0.02), asphalt, [[0, 0, 0]]],
      [stripGeo(piece, 5.2, 4.0, 0.02), asphalt, [[0, (H + 2.6) / 2, Math.PI / 2], [0, -(H + 2.6) / 2, Math.PI / 2]]],
      [boxGeo(piece, 0.1, 0.14, 1.5), curbMat, [[(H + 2.6) / 2, 2.67, 0], [-(H + 2.6) / 2, 2.67, 0], [(H + 2.6) / 2, -2.67, 0], [-(H + 2.6) / 2, -2.67, 0],
                                                [2.67, (H + 2.6) / 2, Math.PI / 2], [-2.67, (H + 2.6) / 2, Math.PI / 2], [2.67, -(H + 2.6) / 2, Math.PI / 2], [-2.67, -(H + 2.6) / 2, Math.PI / 2]]],
    ];
    const m = new THREE.Matrix4();
    for (const [geo, material, spots] of parts) {
      const im = new THREE.InstancedMesh(geo, material, spots.length * 9);
      let n = 0;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [x, z, ry, swap] of spots) {
        // sidewalk pieces along z are built along x and turned 90°
        const rot = swap ? Math.PI / 2 : ry;
        m.makeRotationY(rot).setPosition(x + i * W, geo === parts[4][0] ? 0.05 : 0, z + j * W);
        im.setMatrixAt(n++, m);
      }
      im.computeBoundingSphere(); im.receiveShadow = true;
      root.add(im);
    }
  }
  colliders.push(new THREE.Box3(new THREE.Vector3(-500, -1, -500), new THREE.Vector3(500, 0, 500)));

  // house placements in one tile: two rows facing the street at z = 0
  const base = [];
  for (const x of [9, 19, -19, -9]) { base.push([x, 12, Math.PI]); base.push([x, -12, 0]); }
  const houses = [];
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    for (const [x, z, r] of base) {
      houses.push(new THREE.Matrix4().compose(new THREE.Vector3(x + i * W, 0, z + j * W),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, r, 0)), new THREE.Vector3(1, 1, 1)));
    }
  }
  const tmpM = new THREE.Matrix4();
  const tint = houses.map(() => new THREE.Color(pick(HOUSE_COLORS)));
  for (const [geo, material, locals, tinted] of houseParts()) {
    const im = new THREE.InstancedMesh(geo, material, houses.length * locals.length);
    let k = 0;
    houses.forEach((hm, hi) => { for (const lm of locals) { if (tinted) im.setColorAt(k, tint[hi]); im.setMatrixAt(k++, tmpM.multiplyMatrices(hm, lm)); } });
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.castShadow = true; im.receiveShadow = true;
    root.add(im);
  }
  for (const hm of houses) for (const [cx, y0, cz, w, h, d] of HOUSE_BOXES) {
    colliders.push(new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(cx, y0 + h / 2, cz), new THREE.Vector3(w, h, d)).applyMatrix4(hm));
  }

  // tall streetlights with an arm reaching over the road
  const lampSpots = [];
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    for (const [x, z, ry] of [[14, 4.5, 0], [-4, 4.5, 0], [4, -4.5, Math.PI], [-14, -4.5, Math.PI], [4.5, -16, Math.PI / 2]]) {
      lampSpots.push([x + i * W, z + j * W, ry]);
    }
  }
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.12, 7.5, 8); poleGeo.translate(0, 3.75, 0);
  const armGeo = new THREE.CylinderGeometry(0.05, 0.05, 2.0, 6); armGeo.rotateX(Math.PI / 2); armGeo.translate(0, 7.3, -1.0);
  const headGeo = new THREE.BoxGeometry(0.35, 0.14, 0.7); headGeo.translate(0, 7.25, -2.1);
  const steel = new THREE.MeshLambertMaterial({ color: 0xb8b4ae });
  for (const [geo, m] of [[poleGeo, steel], [armGeo, steel], [headGeo, new THREE.MeshLambertMaterial({ color: 0x8d8a86 })]]) {
    const im = new THREE.InstancedMesh(geo, m, lampSpots.length);
    lampSpots.forEach(([x, z, ry], n) => im.setMatrixAt(n, tmpM.makeRotationY(ry).setPosition(x, 0, z)));
    im.computeBoundingSphere(); im.castShadow = true;
    root.add(im);
  }
  for (const [x, z] of lampSpots) colliders.push(new THREE.Box3(new THREE.Vector3(x - 0.12, 0, z - 0.12), new THREE.Vector3(x + 0.12, 7.5, z + 0.12)));

  // ---- one-of-a-kind things: music boxes, crate stacks, home
  const centreTile = houses.slice(4 * 8, 5 * 8);   // i=0, j=0 tile
  const home = centreTile[0];                       // the house at (9, 12)
  const homePos = new THREE.Vector3().setFromMatrixPosition(home);
  // Level 1 is inescapable: no music boxes and no exit. The only way out is letting it catch you.
  L.exitPoint = new THREE.Vector3(0, -100, 0);         // unreachable
  L.exitGlow = new THREE.MeshBasicMaterial();
  L.exitMaxOpacity = 0;
  L.uniquePoints = [];
  L.caughtNext = 'tunnel';
  L.tvColour = true;
  L.hudText = '';

  // start in the street in front of home, looking down the road
  L.start = new THREE.Vector3(homePos.x, 0, 1.5);
  L.startYaw = -Math.PI / 2;
  L.intro = ['the street goes on forever.', 'there is no way out.'];
  L.exitText = [];

  L.tile = W;   // the street repeats every W metres (used to line other players up in multiplayer)
  L.wrap = () => {
    camera.getWorldPosition(_head);
    let dx = 0, dz = 0;
    if (_head.x > W / 2) dx = -W; else if (_head.x < -W / 2) dx = W;
    if (_head.z > W / 2) dz = -W; else if (_head.z < -W / 2) dz = W;
    if (!dx && !dz) return;
    wrapOff.x += dx; wrapOff.z += dz;
    rig.position.x += dx; rig.position.z += dz;
    rig.updateMatrixWorld(true);   // so the head/hands sent to other players this frame are already wrapped (Darren: arms broke on every loop)
    L.monster.group.position.x += dx; L.monster.group.position.z += dz;
    for (const o of L.uniques) { o.position.x += dx; o.position.z += dz; }
    for (const m of L.memories) { m.base.x += dx; m.base.z += dz; }
    for (const p of L.uniquePoints) { p.x += dx; p.z += dz; }
    const v = new THREE.Vector3(dx, 0, dz);
    for (const b of L.uniqueBoxes) b.translate(v);
    if (net) for (const r of net.remotes.values()) r.shift(v);   // other players stay put in the world too
    rig.updateMatrixWorld(true);
  };
  L.placeMonsterFar = (minDist) => {
    camera.getWorldPosition(_head);
    const a = rand() * Math.PI * 2;
    L.monster.group.position.set(_head.x + Math.cos(a) * (minDist + 4), 0, _head.z + Math.sin(a) * (minDist + 4));
  };
  L.clampMonster = (p) => p;
  L.env = () => {
    scene.background = TEX.goldenSky;
    scene.fog = new THREE.Fog(0xf0caa4, 12, 62);
    hemi.color.set(0xdcd6ec); hemi.groundColor.set(0x8a7d55);
    L.hemiBase = 1.2;
    sun.color.set(0xffc58f); sun.intensity = 3.0; sun.castShadow = true;
    L.sunOffset = [26, 9, -14];   // low, from down the street toward the sunset glow
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.2;
  };
  L.next = 'plain';
  buildRoot = scene;
  return L;
}

// ================================================================ THE TUNNEL (after it catches you)
// A long bare concrete underpass, pitch dark except for the light you carry. Nothing hunts you here.
// At the far end is a wooden door; opening it floods everything with white light and takes you on.
const _lp = new THREE.Vector3();
function buildTunnel() {
  const root = new THREE.Group();
  buildRoot = root;
  const L = { name: 'tunnel', root, monster: null, uniques: [], uniqueBoxes: [], memories: [] };
  const Wd = 2.8, Ht = 2.4, Len = 300, Tk = 0.4;    // Darren: super long (was 80 m); width back to the original 2.8 m
  // Darren's concrete photo; mirrored repeats hide the seams of a non-tiling photo
  PHOTO.tunnel_wall.wrapS = PHOTO.tunnel_wall.wrapT = PHOTO.tunnel_wall_n.wrapS = PHOTO.tunnel_wall_n.wrapT = THREE.MirroredRepeatWrapping;
  const wallMat = photoMat('tunnel_wall');
  const ceilMat = photoMat('tunnel_wall', { color: 0xb8b8b8 });
  const floorMat = photoMat('culvert_floor');
  const z0 = 1.5, zEnd = z0 - Len, zc = (z0 + zEnd) / 2;
  // boxGeo tiles at the given size: one 2.4 m form panel per texture repeat
  const box = (x, y0, z, w, h, d, m, tile) => {
    const mesh = new THREE.Mesh(boxGeo(w, h, d, tile), m);
    mesh.position.set(x, y0 + h / 2, z);
    root.add(mesh);
    colliders.push(new THREE.Box3().setFromCenterAndSize(mesh.position, new THREE.Vector3(w, h, d)));
    return mesh;
  };
  box(0, -0.5, zc, Wd + 2 * Tk, 0.5, Len + 1, floorMat, 2.0);                        // dirt floor
  box(0, Ht, zc, Wd + 2 * Tk, Tk, Len + 1, ceilMat, 1.6);                            // ceiling slab
  box(-Wd / 2 - Tk / 2, 0, zc, Tk, Ht, Len + 1, wallMat, 1.6);                       // left wall
  box(Wd / 2 + Tk / 2, 0, zc, Tk, Ht, Len + 1, wallMat, 1.6);                        // right wall
  box(0, 0, z0 + Tk / 2, Wd, Ht, Tk, wallMat, 1.6);                                  // behind you: bricked off
  box(-Wd / 2 + 0.09, 0, zc, 0.18, 0.22, Len + 1, ceilMat, 0.6);                     // low ledges along both walls
  box(Wd / 2 - 0.09, 0, zc, 0.18, 0.22, Len + 1, ceilMat, 0.6);

  // far end: concrete wall with a rusted steel door in it
  box(0, 0, zEnd - Tk / 2, Wd, Ht, Tk, wallMat, 1.6);
  // one of Darren's red-rimmed eyes, cut out as a see-through PNG and stuck on the concrete.
  // None near where you wake; then more and more until the walls, ceiling and end wall by the door are covered.
  // The tunnel itself is black and white (see grey() below); only the eyes keep their red.
  L.tvColour = true;
  const eyeTex = photo('tunnel_eye.png');
  eyeTex.wrapS = eyeTex.wrapT = THREE.ClampToEdgeWrapping;
  const eyeMat = new THREE.MeshLambertMaterial({ map: eyeTex, transparent: true, alphaTest: 0.05, depthWrite: false,
    emissive: 0xffffff, emissiveMap: eyeTex, emissiveIntensity: 0.12,          // a faint glow, so they show just past the torch
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });   // double-sided so mirrored copies show
  const EYE_ASPECT = 436 / 250;
  const eyeGeo = new THREE.PlaneGeometry(1, 1 / EYE_ASPECT);
  const eyeMats = [];                               // one instanced mesh for all of them (hundreds of eyes, one draw call)
  const placed = [];
  const _e = new THREE.Object3D();
  const addEye = (x, y, z, w, rx, ry, rz, check = true) => {
    if (check) for (const p of placed) if (p.x === x && Math.abs(p.z - z) < (p.w + w) * 0.4 && Math.abs(p.y - y) < (p.w + w) * 0.4 / EYE_ASPECT) return;
    _e.position.set(x, y, z);
    _e.rotation.set(rx, ry, rz);
    _e.scale.set(rand() < 0.5 ? -w : w, w, 1);     // half of them mirrored, so they look both ways
    _e.updateMatrix();
    eyeMats.push(_e.matrix.clone());
    placed.push({ x, y, z, w });
  };
  const eyesFrom = z0 - 9;                         // only the first few metres are bare
  for (let z = eyesFrom; z > zEnd + 0.4; ) {
    const t = (eyesFrom - z) / (eyesFrom - zEnd);  // 0 at the first eyes, 1 at the door
    const perStep = 2 + Math.floor(Math.pow(t, 1.4) * 16);
    for (let k = 0; k < perStep; k++) {
      const side = rand() < 0.5 ? -1 : 1;
      const w = 0.16 + rand() * (0.18 + t * 0.3);
      addEye(side * (Wd / 2 - 0.005), 0.3 + rand() * 1.95, z - rand() * 0.6, w, 0, side * -Math.PI / 2, (rand() - 0.5) * 0.3);
    }
    const ceil = t > 0.4 ? Math.floor(t * 4 * rand() + t) : 0;   // past halfway they creep onto the ceiling too
    for (let k = 0; k < ceil; k++) {
      const w = 0.2 + rand() * 0.3;
      addEye((rand() - 0.5) * (Wd - w), Ht - 0.005, z - rand() * 0.6, w, Math.PI / 2, 0, rand() * Math.PI * 2, false);
    }
    z -= 4.5 * Math.pow(1 - t, 1.8) + 0.35;        // spacing shrinks from ~5 m to a third of a metre
  }
  // the end wall around the door is crowded with them
  for (let i = 0; i < 160; i++) {
    const w = 0.14 + rand() * 0.28, x = (rand() - 0.5) * (Wd - w), y = 0.25 + rand() * 2.05;
    if (x + w / 2 > -0.55 && x - w / 2 < 0.55 && y < 2.1) continue;            // keep the door itself clear
    addEye(x, y, zEnd + 0.005, w, 0, 0, (rand() - 0.5) * 0.4, false);
  }
  const eyes = new THREE.InstancedMesh(eyeGeo, eyeMat, eyeMats.length);
  eyeMats.forEach((m, i) => eyes.setMatrixAt(i, m));
  eyes.frustumCulled = false;
  root.add(eyes);
  L.eyeCount = eyeMats.length;

  // floating eyes: they hang in the dark until you pass, then wake up and follow you down the tunnel,
  // always turned to stare at you. They drift a little slower than you can move, so you can outrun them for a moment.
  const floaters = [];
  for (let i = 0; i < 40; i++) {
    const e = new THREE.Mesh(eyeGeo, eyeMat);
    const w = 0.22 + rand() * 0.22;
    e.scale.set(rand() < 0.5 ? -w : w, w, 1);
    e.position.set((rand() - 0.5) * (Wd - 0.8), 0.7 + rand() * 1.4, z0 - 8 - i * ((Len - 14) / 40) - rand() * 3);
    root.add(e);
    floaters.push({ mesh: e, awake: false, ang: rand() * Math.PI * 2, rad: 1.3 + rand() * 1.6, h: (rand() - 0.5) * 0.9,
      spd: 1.4 + rand() * 1.0, phase: rand() * 10, vel: new THREE.Vector3() });
  }
  L.floaters = floaters;
  const _head2 = new THREE.Vector3(), _tgt = new THREE.Vector3();
  // laughter (Darren): starts faint and rare about 90 m from the door, then comes more often, louder and closer
  let laughIn = 3;
  const laughVoices = [130, 175, 240, 330];          // a deep laugh, two in between, a child's giggle
  L.update = (dt, time) => {
    camera.getWorldPosition(_head2);
    const toDoor = _head2.z - zEnd;
    if (toDoor < 90 && state === 'playing') {
      const k = 1 - Math.max(0, toDoor - 3) / 87;    // 0 far away, 1 at the door
      laughIn -= dt;
      if (laughIn <= 0) {
        laughIn = (7 - 5.6 * k) * (0.6 + Math.random() * 0.8);
        const r = 6 - 3.5 * k, a = Math.random() * Math.PI * 2;
        _lp.set(clamp(_head2.x + Math.cos(a) * r, -Wd / 2, Wd / 2), 0.6 + Math.random() * 1.6, _head2.z + Math.sin(a) * r - 2 * k);
        sfx.laugh(_lp, 0.06 + 0.5 * k * k, laughVoices[Math.floor(Math.random() * laughVoices.length)]);
        if (k > 0.7 && Math.random() < 0.35) setTimeout(() => sfx.laugh(_lp.clone().setX(-_lp.x), 0.4 * k, laughVoices[3]), 250);   // others join in
      }
    }
    for (const f of floaters) {
      const p = f.mesh.position;
      if (!f.awake && Math.abs(p.z - _head2.z) < 5) f.awake = true;
      if (f.awake) {
        // circle loosely around you, mostly beside and behind, bobbing up and down
        const a = f.ang + Math.sin(time * 0.3 + f.phase) * 1.2;
        _tgt.set(_head2.x + Math.sin(a) * f.rad * 0.45, _head2.y + f.h + Math.sin(time * 1.3 + f.phase) * 0.15, _head2.z + Math.abs(Math.cos(a)) * f.rad + 0.4);
        _tgt.x = clamp(_tgt.x, -Wd / 2 + 0.25, Wd / 2 - 0.25);
        _tgt.y = clamp(_tgt.y, 0.35, Ht - 0.25);
        f.vel.subVectors(_tgt, p);
        const d = f.vel.length(), max = f.spd * dt;
        if (d > max) f.vel.multiplyScalar(max / d);
        p.add(f.vel);
      } else {
        p.y += Math.sin(time * 1.1 + f.phase) * 0.002;           // asleep: just hanging there
      }
      f.mesh.lookAt(_head2);                                    // always staring at you
    }
  };

  // Darren's wooden door photo, hinged on the right (handle on the left) so it swings open towards you
  const doorHinge = new THREE.Group();
  doorHinge.position.set(0.5, 1.0, zEnd + 0.04);          // door centred in the end wall (Darren)
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.0, 0.06), new THREE.MeshLambertMaterial({ map: photo('tunnel_door.jpg') }));
  door.position.x = -0.5;
  doorHinge.add(door);
  root.add(doorHinge);
  // behind the door: pure white light, hidden until it opens
  const lightMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false });
  const doorway = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 2.0), lightMat);
  doorway.position.set(0, 1.0, zEnd + 0.004);
  doorway.visible = false;
  root.add(doorway);
  // a big soft glow that spills out of the doorway and swells until it fills your view
  const glowTex = canvasTexWH(256, 256, (g) => {
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,250,0.6)'); gr.addColorStop(1, 'rgba(255,255,240,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  }, false);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false, fog: false }));
  glow.position.set(0, 1.0, zEnd + 0.3);
  glow.renderOrder = 10;
  root.add(glow);
  const doorLight = new THREE.PointLight(0xfffdf4, 0, 30, 1.2);
  doorLight.position.set(0, 1.0, zEnd + 0.6);
  root.add(doorLight);
  // called every frame while leaving: door swings open, light pours out, the screen burns white
  L.stepExit = (t) => {
    const open = Math.min(t / 0.7, 1);
    doorHinge.rotation.y = (1 - Math.pow(1 - open, 3)) * 1.75;
    doorway.visible = t > 0.02;
    doorLight.intensity = 6 + t * t * 60;
    const s = 3 + Math.pow(t, 2.2) * 30;
    glow.scale.set(s, s, 1);
    glow.material.opacity = Math.min(1, t * 1.2);
  };
  L.exitFadeAt = 0.9;    // white-out starts once the door is open
  L.exitHold = 3.0;

  // a cable sagging between hooks along the left wall
  const pts = [];
  for (let z = z0 - 0.5; z > zEnd + 0.5; z -= 0.5) {
    const span = 6, t = (((z0 - 0.5 - z) % span) + span) % span / span;
    pts.push(new THREE.Vector3(-Wd / 2 + 0.06, 2.05 - Math.sin(t * Math.PI) * 0.45, z));
  }
  const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 3, 0.012, 5), new THREE.MeshLambertMaterial({ color: 0x111111 }));
  root.add(cable);

  // black and white: everything in the tunnel is drawn in greyscale except the eyes (and the white light behind the door)
  const grey = (m) => {
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>',
        '#include <dithering_fragment>\n  gl_FragColor.rgb = vec3(dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114)));');
    };
    m.customProgramCacheKey = () => 'grey';
  };
  root.traverse((o) => { if (o.isMesh && o.material !== eyeMat && o.material.map !== glowTex && o.material !== lightMat) grey(o.material); });
  L.exitPoint = new THREE.Vector3(0, 1.1, zEnd + 0.4);
  L.exitAlways = true;
  L.exitGlow = new THREE.MeshBasicMaterial();   // no light any more
  L.exitMaxOpacity = 0;
  L.start = new THREE.Vector3(0, 0, 0);
  L.startYaw = 0;           // looking down -z, into the dark
  L.intro = ['it let you go.', 'keep walking.'];
  L.exitText = [];
  L.hudText = '';
  L.wrap = () => {};
  L.placeMonsterFar = () => {};
  L.clampMonster = (p) => p;
  L.flashlight = true;
  L.env = () => {
    scene.background = new THREE.Color(0x000000);
    scene.fog = new THREE.Fog(0x000000, 4, 26);
    hemi.color.set(0x6c6c74); hemi.groundColor.set(0x0c0c0e);
    L.hemiBase = 0.25;
    sun.intensity = 0; sun.castShadow = false;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
  };
  L.next = 'void';
  buildRoot = scene;
  return L;
}


// ================================================================ LEVEL 3: the black room (after the tunnel)
// A huge black space with nothing in it but a narrow black-and-white checkered walkway hanging in the dark.
// Follow it (don't fall off) to an open door. Through the door is Darren's photo of a sunny sky over a
// green hill, and it gives off a soft light onto the end of the path.
function buildVoid() {
  const root = new THREE.Group();
  buildRoot = root;
  const L = { name: 'void', root, monster: null, uniques: [], uniqueBoxes: [], memories: [] };
  const W = 4.0, TH = 0.25;                         // walkway: 4 m wide (Darren asked for a lot wider), 25 cm thick
  const checker = canvasTex(64, (g) => {
    g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#111111'; g.fillRect(0, 0, 32, 32); g.fillRect(32, 32, 32, 32);
  });
  checker.magFilter = THREE.NearestFilter;
  const pathMat = new THREE.MeshLambertMaterial({ map: checker, emissive: 0xffffff, emissiveMap: checker, emissiveIntensity: 0.18 });
  const sideMat = new THREE.MeshLambertMaterial({ color: 0x1a1a1a });
  const slab = (x, z, w, d, y = 0) => {
    // top face gets the checker (one 40 cm square per half tile); the sides stay dark
    const geo = boxGeo(w, TH, d, 0.8);
    const m = new THREE.Mesh(geo, [sideMat, sideMat, pathMat, sideMat, sideMat, sideMat]);
    m.position.set(x, y - TH / 2, z);
    root.add(m);
    colliders.push(new THREE.Box3().setFromCenterAndSize(m.position, new THREE.Vector3(w, TH, d)));
  };
  // the route: one long straight run (Darren asked for it straight, then super long). [direction, length in metres]
  const dirs = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
  const route = [['N', 200]];
  let x = 0, z = 0.6;
  for (const [d, len] of route) {
    const [dx, dz] = dirs[d];
    const x2 = x + dx * len, z2 = z + dz * len;
    // each run covers its corner squares too, so the turns have no gaps
    const w = dx ? len + W : W, dd = dz ? len + W : W;
    slab((x + x2) / 2, (z + z2) / 2, w, dd);
    x = x2; z = z2;
  }
  // landing at the end, and the door standing on it
  const lx = x, lz = z - 1.0;
  slab(lx, lz, W, 2.4);
  const dz0 = lz - 1.0;                              // the door's plane
  const frameMat = new THREE.MeshLambertMaterial({ color: 0xe8e4dc });
  const post = (px, w, h, py) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.14), frameMat); m.position.set(px, py, dz0); root.add(m); };
  post(lx - 0.56, 0.1, 2.2, 1.1); post(lx + 0.56, 0.1, 2.2, 1.1); post(lx, 1.22, 0.1, 2.25);
  // the door itself stands wide open, swung in towards you on its left hinge
  const doorHinge = new THREE.Group();
  doorHinge.position.set(lx - 0.5, 1.03, dz0 + 0.02);
  doorHinge.rotation.y = 1.9;
  const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(1.0, 2.05, 0.05), new THREE.MeshLambertMaterial({ color: 0xdcd6cc }));
  doorPanel.position.x = 0.5;
  doorHinge.add(doorPanel);
  root.add(doorHinge);
  // inside the doorway: Darren's sky picture, drawn bright and unlit so it seems to glow
  const skyTex = photo('door_sky.jpg');
  skyTex.wrapS = skyTex.wrapT = THREE.ClampToEdgeWrapping;
  const doorway = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 2.05),
    new THREE.MeshBasicMaterial({ map: skyTex, fog: false, toneMapped: false }));
  doorway.position.set(lx, 1.03, dz0 - 0.03);
  root.add(doorway);
  // a soft halo and a little real light spilling out onto the walkway
  const halo = canvasTexWH(256, 256, (g) => {
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,250,230,0.5)'); gr.addColorStop(0.4, 'rgba(255,248,225,0.18)'); gr.addColorStop(1, 'rgba(255,245,220,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  }, false);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 5), new THREE.MeshBasicMaterial({ map: halo, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }));
  glow.position.set(lx, 1.1, dz0 + 0.05);
  root.add(glow);
  const doorLight = new THREE.PointLight(0xfff4dc, 4, 14, 1.4);
  doorLight.position.set(lx, 1.3, dz0 + 0.9);
  root.add(doorLight);

  // floating eyes (the red-rimmed eye from the tunnel) hanging in the dark on both sides of the walkway.
  // There are only a few near the start and more and more towards the door; they all turn to stare at you,
  // and a handful wake up as you pass and drift along after you.
  const fEyeTex = photo('tunnel_eye.png');
  fEyeTex.wrapS = fEyeTex.wrapT = THREE.ClampToEdgeWrapping;
  const fEyeMat = new THREE.MeshBasicMaterial({ map: fEyeTex, transparent: true, alphaTest: 0.05, depthWrite: false, side: THREE.DoubleSide });
  const fEyeGeo = new THREE.PlaneGeometry(1, 250 / 436);
  const zFar = dz0 + 1.5, pathLen = 0.6 - zFar;
  const floaters = [];
  for (let i = 0; i < 240; i++) {
    const t = Math.sqrt(rand());                          // bunched up towards the door
    const side = rand() < 0.5 ? -1 : 1;
    const e = new THREE.Mesh(fEyeGeo, fEyeMat);
    const w = 0.3 + rand() * 0.5 + t * 0.4;
    e.scale.set(rand() < 0.5 ? -w : w, w, 1);
    const home = new THREE.Vector3(lx + side * (W / 2 + 1.2 + rand() * 6), -1.5 + rand() * 4.5, 0.6 - 4 - t * (pathLen - 4));
    e.position.copy(home);
    root.add(e);
    floaters.push({ mesh: e, home, phase: rand() * 10, follow: i % 24 === 0, awake: false, vel: new THREE.Vector3(),
      off: new THREE.Vector3((rand() < 0.5 ? -1 : 1) * (1.4 + rand()), 0.3 + rand() * 1.0, 1 + rand() * 2) });
  }
  const _vh = new THREE.Vector3(), _vt = new THREE.Vector3();
  L.update = (dt, time) => {
    camera.getWorldPosition(_vh);
    for (const f of floaters) {
      const p = f.mesh.position;
      if (f.follow && !f.awake && Math.abs(_vh.z - f.home.z) < 4) f.awake = true;
      if (f.awake) {
        _vt.copy(_vh).add(f.off);
        _vt.y += Math.sin(time * 1.2 + f.phase) * 0.2;
        f.vel.subVectors(_vt, p);
        const d = f.vel.length(), max = 1.8 * dt;
        if (d > max) f.vel.multiplyScalar(max / d);
        p.add(f.vel);
      } else {
        p.set(f.home.x + Math.sin(time * 0.4 + f.phase) * 0.3, f.home.y + Math.sin(time * 0.9 + f.phase) * 0.25, f.home.z);
      }
      f.mesh.lookAt(_vh);
    }
  };
  // whispers: quiet at the start, louder and closer the nearer you get to the door
  // the GIANT EYE: hidden until the scream, then it opens in the dark behind the start of the walkway,
  // about 30 m across, and keeps staring at you (drawn unlit and without fog so you see it from the door)
  const gTex = photo('angel_eye.png');
  gTex.wrapS = gTex.wrapT = THREE.ClampToEdgeWrapping;
  const giant = new THREE.Mesh(new THREE.PlaneGeometry(90, 90 * 314 / 637),   // huge: the path is 200 m long now
    new THREE.MeshBasicMaterial({ map: gTex, transparent: true, opacity: 0, alphaTest: 0.02, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  giant.position.set(lx, 12, 0.6 + 30);
  giant.visible = false;
  root.add(giant);
  let giantT = -1;
  const baseUpdate = L.update;
  L.update = (dt, time) => {
    baseUpdate(dt, time);
    if (giantT < 0) return;
    giantT += dt;
    giant.material.opacity = Math.min(1, giantT / 0.6);
    giant.scale.y = Math.min(1, 0.05 + giantT / 0.5);               // it opens like an eyelid
    camera.getWorldPosition(_vt);
    giant.lookAt(_vt);
  };
  L.showGiant = () => { giant.visible = true; giantT = 0; };

  // ...until you're nearly at the door: then a bloodcurdling scream from the doorway, the giant eye opens, and the whispers stop dead
  let screamed = false;
  L.whisper = () => {
    camera.getWorldPosition(_vh);
    if (!screamed && _vh.distanceTo(L.exitPoint) < 4.5) {
      screamed = true;
      sfx.bloodScream(L.exitPoint);
      L.showGiant();
      for (const h of hands) haptic(h, 1, 1200);
      glow.material.color.setRGB(1.6, 0.5, 0.5);                    // the light flares red for a moment
      setTimeout(() => glow.material.color.set(0xffffff), 900);
    }
    if (screamed) return 0;
    const t = clamp(1 - (_vh.z - zFar) / pathLen, 0, 1);
    return 0.06 + 0.94 * Math.pow(t, 1.6);
  };
  L.screamed = () => screamed;

  // going through the door: the screen goes black and HE HAS COME flashes in red in four languages for 3 seconds
  L.exitFadeAt = -0.8;              // black almost at once
  L.exitHold = 3.2;
  L.stepExit = (t) => {
    fade.material.color.set(0x000000);
    const k = Math.floor(t * 9);    // flicker about 9 times a second
    omen.visible = t > 0.1 && t < 3.1 && (k % 4 !== 3);
    omen.material.map = omenTex[k % 3];
    omen.material.opacity = 0.75 + Math.random() * 0.25;
    if (omen.visible && k % 3 === 0) for (const h of hands) haptic(h, 0.5, 60);
  };
  L.exitPoint = new THREE.Vector3(lx, 1.1, dz0 + 0.1);
  L.exitAlways = true;
  L.exitGlow = new THREE.MeshBasicMaterial();
  L.exitMaxOpacity = 0;
  L.start = new THREE.Vector3(0, 0, 0);
  L.startYaw = 0;
  L.intro = ['follow the path.', "don't look down."];
  L.exitText = [];
  L.hudText = '';
  L.tvColour = true;
  L.wrap = () => {};
  L.placeMonsterFar = () => {};
  L.clampMonster = (p) => p;
  L.env = () => {
    scene.background = new THREE.Color(0x000000);
    scene.fog = new THREE.Fog(0x000000, 6, 34);
    hemi.color.set(0xb8b8c4); hemi.groundColor.set(0x050505);
    L.hemiBase = 0.45;
    sun.intensity = 0; sun.castShadow = false;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  };
  L.next = 'plain';
  buildRoot = scene;
  return L;
}

// ================================================================ LEVEL 4: the grassy plain
// Darren (2026-12-19): level 4 is a grass plain on a hill, closed in by flat baby-blue walls and roof
// (the blue he picked from the roof of the earlier version). The pale figure goes through stages over 3 minutes
// (see below), then a black door rises in the middle of the map. Getting caught means a jumpscare and level 1 again.
const PLAIN_BLUE = 0x6f8096;
const HALF = 90;                 // the plain is 180 m x 180 m inside its walls (Darren: "a lot bigger"; was 60 m)
const PW_H = 34;                 // wall / roof height (the hilltop is ~12 m up)
const HILL_Z = -36;              // the crest sits towards the far wall
function plainHeightRaw(x, z) {
  const d2 = x * x + (z - HILL_Z) * (z - HILL_Z);
  return 12 * Math.exp(-d2 / (2 * 36 * 36)) + 0.6 * Math.sin(x * 0.09 + 1.3) * Math.cos(z * 0.075) + 0.6;
}
// the walk-in farmhouse sits on a flat pad of ground (Darren: "on a flat part of the map so it sits flat"):
// dead flat within 10 m of its centre, easing back into the rolling grass by 18 m
const HOUSE_SITE = { x: -52, z: 40 };
const HOUSE_PAD_Y = plainHeightRaw(HOUSE_SITE.x, HOUSE_SITE.z);
function plainHeight(x, z) {
  const h = plainHeightRaw(x, z);
  const d = Math.hypot(x - HOUSE_SITE.x, z - HOUSE_SITE.z);
  if (d >= 18) return h;
  const t = d <= 10 ? 1 : 1 - (d - 10) / 8, k = t * t * (3 - 2 * t);
  return h + (HOUSE_PAD_Y - h) * k;
}

function buildPlainLevel() {
  const root = new THREE.Group();
  buildRoot = root;
  const L = { name: 'plain', root, monster: watcher, uniques: [], uniqueBoxes: [], memories: [], tvColour: true };
  L.groundAt = plainHeight;      // collideSphere treats this as a smooth floor

  // grass hill: a displaced plane with the photo grass tinted bright green
  const S2 = HALF * 2 + 2, SEG = 200;
  const hg = new THREE.PlaneGeometry(S2, S2, SEG, SEG);
  hg.rotateX(-Math.PI / 2);
  const pos = hg.attributes.position, uv = hg.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, plainHeight(pos.getX(i), pos.getZ(i)));
    uv.setXY(i, uv.getX(i) * S2 / 2.5, uv.getY(i) * S2 / 2.5);
  }
  hg.computeVertexNormals();
  const groundMat = photoMat('grass', { color: 0x9ccc5a });
  const GRASS_C = new THREE.Color(0x9ccc5a), BLUE_C = new THREE.Color(PLAIN_BLUE), RED_C = new THREE.Color(0x8e0610), FOG_C = new THREE.Color(0x8d9cae);
  const ground = new THREE.Mesh(hg, groundMat);
  ground.receiveShadow = true;
  root.add(ground);

  // the four walls and the roof: flat, unlit baby blue, so you can't tell where the sky ends
  const blue = new THREE.MeshBasicMaterial({ color: PLAIN_BLUE, fog: false });
  for (let k = 0; k < 4; k++) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, PW_H + 2), blue);
    const ang = k * Math.PI / 2;
    w.position.set(Math.sin(ang) * -HALF, PW_H / 2 - 1, Math.cos(ang) * -HALF);
    w.rotation.y = ang;
    root.add(w);
  }
  // Darren's cloud pictures (cut out to PNGs) on the walls: spread out, big, four per wall on the bigger plain
  const cloudTex = [1, 2, 3, 4].map((n) => { const t = photo(`plain_cloud${n}.png`); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; });
  const cloudAspect = [592 / 286, 570 / 376, 384 / 152, 570 / 272];
  let ci = Math.floor(rand() * 4);
  for (let k = 0; k < 4; k++) {
    const ang = k * Math.PI / 2;
    for (let j = 0; j < 4; j++) {
      const n = ci++ % 4;
      const w = 20 + rand() * 12, h = w / cloudAspect[n];
      const along = (j - 1.5) * 42 + (rand() - 0.5) * 14;              // spread along the wall
      const y = 16 + rand() * 9 + ((j + k) % 2) * 3;
      const c = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ map: cloudTex[n], transparent: true, depthWrite: false, fog: false }));
      const inX = -Math.sin(ang), inZ = -Math.cos(ang);                // wall position direction
      const tx = Math.cos(ang), tz = -Math.sin(ang);                   // along the wall
      c.position.set(inX * (HALF - 0.05) + tx * along, y, inZ * (HALF - 0.05) + tz * along);
      c.rotation.y = ang;
      if (rand() < 0.5) c.scale.x = -1;                                // mirror some so repeats look different
      c.renderOrder = 1;
      root.add(c);
    }
  }
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, HALF * 2), blue);
  roof.rotation.x = Math.PI / 2;
  roof.position.y = PW_H - 0.03;
  root.add(roof);
  const T2 = 0.5;
  colliders.push(new THREE.Box3(new THREE.Vector3(-HALF - T2, -2, -HALF - T2), new THREE.Vector3(HALF + T2, PW_H, -HALF)));
  colliders.push(new THREE.Box3(new THREE.Vector3(-HALF - T2, -2, HALF), new THREE.Vector3(HALF + T2, PW_H, HALF + T2)));
  colliders.push(new THREE.Box3(new THREE.Vector3(-HALF - T2, -2, -HALF), new THREE.Vector3(-HALF, PW_H, HALF)));
  colliders.push(new THREE.Box3(new THREE.Vector3(HALF, -2, -HALF), new THREE.Vector3(HALF + T2, PW_H, HALF)));
  colliders.push(new THREE.Box3(new THREE.Vector3(-HALF, PW_H, -HALF), new THREE.Vector3(HALF, PW_H + 1, HALF)));

  // Darren's PNGs scattered about (2026-12-19): a few white houses with red roofs and a few street lamps, cut out
  // of his pictures and stood up as flat cut-outs that turn to face you (like the monster). Each has a solid box
  // inside it so you can bump into it and push off it.
  const props = [];
  const propTex = (f) => { const t = photo(f); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; };
  const houseTex = propTex('plain_house.png'), lampTex = propTex('plain_lamp.png');
  const spots2 = [];
  const freeSpot = (minR) => {
    for (let tries = 0; tries < 200; tries++) {
      const x = (rand() * 2 - 1) * (HALF - 10), z = (rand() * 2 - 1) * (HALF - 10);
      if (Math.hypot(x, z) < 18 || Math.hypot(x, z - (HALF - 4)) < 14) continue;      // keep the door and the start clear
      if (spots2.some((o) => Math.hypot(o.x - x, o.z - z) < minR)) continue;
      spots2.push({ x, z }); return { x, z };
    }
    return null;
  };
  const addProp = (tex, w, h, x, z, box) => {
    const y = plainHeight(x, z) - 0.15;
    const geo = new THREE.PlaneGeometry(w, h); geo.translate(0, h / 2, 0);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    root.add(m);
    props.push(m);
    colliders.push(new THREE.Box3(new THREE.Vector3(x - box[0] / 2, y - 1, z - box[0] / 2), new THREE.Vector3(x + box[0] / 2, y + box[1], z + box[0] / 2)));
  };
  // ---- the house you can go into (Darren, 2026-12-19): white walls, red roof, a doorway facing the middle of the
  // map, and one eye on the back wall inside. Look at that eye and the monster gets angry.
  const eyeHouse = (() => {
    const p = HOUSE_SITE;
    // shaped like Darren's picture (2026-12-19): a tall white two-storey farmhouse with a steep pale-grey gable
    // roof, its gable end (with the door) facing you, and a lower side wing with a red roof and a red porch roof
    const HW = 5.6, HD = 7.5, WH = 5.6, TK = 0.22, DW = 1.4, DH = 2.3, RH = 3.0;
    const WING = 4.2, WD = 5.2, WWH = 3.6;
    // door faces the middle of the map (snapped to a side so the walls stay square for collisions)
    const yaw = Math.abs(p.x) > Math.abs(p.z) ? (p.x > 0 ? -Math.PI / 2 : Math.PI / 2) : (p.z > 0 ? Math.PI : 0);
    const fy = HOUSE_PAD_Y + 0.02;                // the flat pad it stands on
    const g = new THREE.Group();
    g.position.set(p.x, fy, p.z); g.rotation.y = yaw;
    root.add(g);
    // textures (Darren: "give the house texture"): weathered white clapboard siding, grey and red shingle roofs,
    // worn plank floor, faded striped wallpaper inside. One texture repeat = 1 m (boxGeo tiles by size).
    const siding = canvasTex(256, (c, S) => {
      c.fillStyle = '#efece4'; c.fillRect(0, 0, S, S);
      const boards = 8, bh = S / boards;
      for (let i = 0; i < boards; i++) {
        const y = i * bh;
        const grd = c.createLinearGradient(0, y, 0, y + bh);
        grd.addColorStop(0, '#f7f5ef'); grd.addColorStop(0.8, '#e6e2d8'); grd.addColorStop(1, '#b9b4a8');
        c.fillStyle = grd; c.fillRect(0, y, S, bh);
        c.fillStyle = 'rgba(60,55,45,0.55)'; c.fillRect(0, y + bh - 2, S, 2);     // shadow line under each board
      }
      for (let i = 0; i < 900; i++) {                                           // grain, grime and peeling paint
        c.fillStyle = `rgba(${90 + Math.random() * 40 | 0},${85 + Math.random() * 30 | 0},70,${Math.random() * 0.12})`;
        c.fillRect(Math.random() * S, Math.random() * S, 6 + Math.random() * 40, 1);
      }
      for (let i = 0; i < 40; i++) { c.fillStyle = 'rgba(150,140,120,0.25)'; c.beginPath(); c.ellipse(Math.random() * S, Math.random() * S, 2 + Math.random() * 6, 1 + Math.random() * 2, 0, 0, 7); c.fill(); }
    });
    const planks = canvasTex(256, (c, S) => {
      c.fillStyle = '#7d5a3a'; c.fillRect(0, 0, S, S);
      for (let i = 0; i < 6; i++) {
        c.fillStyle = ['#81603f', '#6f4f32', '#8a6745', '#76563a', '#7f5d3c', '#6a4b30'][i];
        c.fillRect(i * S / 6, 0, S / 6 - 2, S);
        for (let k = 0; k < 30; k++) { c.fillStyle = 'rgba(40,25,10,0.15)'; c.fillRect(i * S / 6 + Math.random() * (S / 6 - 4), Math.random() * S, 1, 10 + Math.random() * 40); }
        c.fillStyle = '#3a2614'; c.fillRect(i * S / 6, (i * 97) % S, S / 6, 2);
      }
    });
    const paper = canvasTex(256, (c, S) => {
      c.fillStyle = '#d8ccae'; c.fillRect(0, 0, S, S);
      for (let x = 0; x < S; x += 32) { c.fillStyle = 'rgba(150,120,90,0.25)'; c.fillRect(x, 0, 10, S); }
      for (let i = 0; i < 300; i++) { c.fillStyle = `rgba(110,90,60,${Math.random() * 0.12})`; c.fillRect(Math.random() * S, Math.random() * S, 3, 3 + Math.random() * 20); }
    });
    const outside = new THREE.MeshLambertMaterial({ map: siding });
    const inside = new THREE.MeshLambertMaterial({ map: paper, side: THREE.DoubleSide });
    const floorM = new THREE.MeshLambertMaterial({ map: planks });
    const greyRoof = photoMat('shingles', { color: 0xd2d4d8, side: THREE.DoubleSide });
    const redRoof = photoMat('shingles', { color: 0xd23a3a, side: THREE.DoubleSide });
    const winM = new THREE.MeshBasicMaterial({ color: 0x2b2f36 });
    const trimM = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const parts = [];
    const box = (x, y, z, w, h, d, m, solid = true) => {
      const mesh = new THREE.Mesh(boxGeo(w, h, d, 1.2), m);
      mesh.position.set(x, y + h / 2, z); g.add(mesh); if (solid) parts.push(mesh); return mesh;
    };
    // local frame: door wall at +z (towards the middle after turning), eye wall at -z
    box(0, -2, 0, HW, 2, HD, floorM);                                           // floor block
    box(-HW / 2 + TK / 2, -2, 0, TK, WH + 2, HD, outside);                      // side walls
    box(HW / 2 - TK / 2, -2, 0, TK, WH + 2, HD, outside);
    box(0, -2, -HD / 2 + TK / 2, HW, WH + 2, TK, outside);                      // back wall
    const side = (HW - DW) / 2;
    box(-HW / 2 + side / 2, -2, HD / 2 - TK / 2, side, WH + 2, TK, outside);    // front wall either side of the door
    box(HW / 2 - side / 2, -2, HD / 2 - TK / 2, side, WH + 2, TK, outside);
    box(0, DH, HD / 2 - TK / 2, DW, WH - DH, TK, outside);                      // over the door
    box(0, WH - 0.1, 0, HW, 0.1, HD, new THREE.MeshBasicMaterial({ map: paper, color: 0x8f877a }));   // ceiling (unlit, so the grass light doesn't turn it green)
    // steep gable roof running front to back, gable triangles front and back
    const slope = Math.hypot(HW / 2 + 0.35, RH);
    for (const sx of [-1, 1]) {
      const r = new THREE.Mesh(boxGeo(slope, 0.16, HD + 0.6, 1.5), greyRoof);
      r.position.set(sx * (HW / 4 + 0.09), WH + RH / 2, 0);
      r.rotation.z = -sx * Math.atan2(RH, HW / 2 + 0.35);
      g.add(r);
    }
    const gable = new THREE.Shape(); gable.moveTo(-HW / 2, 0); gable.lineTo(HW / 2, 0); gable.lineTo(0, RH); gable.closePath();
    for (const zz of [HD / 2, -HD / 2]) {
      const gg = new THREE.ShapeGeometry(gable);
      const guv = gg.attributes.uv, gp = gg.attributes.position;
      for (let i = 0; i < guv.count; i++) guv.setXY(i, gp.getX(i) / 1.2, gp.getY(i) / 1.2);   // siding at the same scale
      const gm = new THREE.Mesh(gg, new THREE.MeshLambertMaterial({ map: siding, side: THREE.DoubleSide }));
      gm.position.set(0, WH, zz); g.add(gm);
    }
    // the lower side wing with its red roof and the red porch roof in front of it
    box(HW / 2 + WING / 2, -2, -HD / 2 + WD / 2, WING, WWH + 2, WD, outside);
    const wr = new THREE.Mesh(boxGeo(WING + 0.25, 0.16, WD + 0.5, 1.5), redRoof);
    wr.position.set(HW / 2 + WING / 2 + 0.25, WWH + 0.35, -HD / 2 + WD / 2); wr.rotation.x = 0.18; g.add(wr);
    const porch = new THREE.Mesh(boxGeo(WING - 0.1, 0.12, HD - WD + 0.2, 1.5), redRoof);
    porch.position.set(HW / 2 + WING / 2 + 0.1, 2.6, -HD / 2 + WD + (HD - WD) / 2); porch.rotation.x = 0.15; g.add(porch);
    for (const px of [HW / 2 + 0.3, HW / 2 + WING - 0.2]) box(px, 0, HD / 2 - 0.2, 0.14, 2.6, 0.14, trimM);
    // dark windows like the picture: two up and two down on the gable end, more down the sides
    const win = (x, y, z, ry) => {
      const fr = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.35), trimM);
      const gl = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 1.15), winM);
      fr.position.set(x, y, z); gl.position.set(x, y, z); fr.rotation.y = gl.rotation.y = ry;
      const n = new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry)); fr.position.addScaledVector(n, 0.005); gl.position.addScaledVector(n, 0.012);
      g.add(fr, gl);
    };
    const fz = HD / 2 + 0.005;
    win(-1.6, 1.4, fz, 0); win(1.6, 1.4, fz, 0); win(-1.0, 4.0, fz, 0); win(1.0, 4.0, fz, 0); win(0, 6.4, fz, 0);
    for (const z of [-2, 1.5]) { win(-HW / 2 - 0.005, 1.4, z, -Math.PI / 2); win(-HW / 2 - 0.005, 4.0, z, -Math.PI / 2); }
    win(HW / 2 + WING + 0.005, 1.6, -HD / 2 + WD / 2, Math.PI / 2);
    // pale inside lining so the room reads as a room
    for (const [x, z, w, d] of [[-HW / 2 + TK + 0.01, 0, 0.02, HD - 2 * TK], [HW / 2 - TK - 0.01, 0, 0.02, HD - 2 * TK], [0, -HD / 2 + TK + 0.01, HW - 2 * TK, 0.02]]) {
      const m = new THREE.Mesh(boxGeo(w, WH, d, 1.4), inside); m.position.set(x, WH / 2, z); g.add(m);
    }
    // the eye on the back wall
    // Darren: much bigger, and the same grey eye as level 5's sky (assets/field_eye.png), nearly filling the wall
    const houseEyeTex = photo('field_eye.png'); houseEyeTex.wrapS = houseEyeTex.wrapT = THREE.ClampToEdgeWrapping;
    const eyeP = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.6 * 440 / 648), new THREE.MeshBasicMaterial({ map: houseEyeTex, transparent: true, alphaTest: 0.05, fog: false }));
    eyeP.position.set(0, 2.4, -HD / 2 + TK + 0.03);
    g.add(eyeP);
    g.updateMatrixWorld(true);
    for (const m of parts) colliders.push(new THREE.Box3().setFromObject(m));
    const inv = new THREE.Matrix4().copy(g.matrixWorld).invert();
    const eyeW = new THREE.Vector3(); eyeP.getWorldPosition(eyeW);
    spots2.push({ x: p.x, z: p.z });
    // a working front door (Darren): hinged on the left, swings inwards when you (or anyone) come up to it and
    // push it with your hands or walk into it, and swings shut again once nobody is near it
    const pivot = new THREE.Group();
    pivot.position.set(-DW / 2 + 0.02, 0, HD / 2 - TK / 2);
    g.add(pivot);
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(DW - 0.04, DH - 0.03, 0.07), new THREE.MeshLambertMaterial({ color: 0xf6f4ee }));
    leaf.position.set((DW - 0.04) / 2, (DH - 0.03) / 2, 0);
    pivot.add(leaf);
    for (const [y, h] of [[0.55, 0.7], [1.5, 0.6]]) for (const sz of [-1, 1]) {                // raised panels both sides
      const pan = new THREE.Mesh(new THREE.BoxGeometry(DW - 0.4, h, 0.02), new THREE.MeshLambertMaterial({ color: 0xe4e0d6 }));
      pan.position.set((DW - 0.04) / 2, y + h / 2, sz * 0.045); pivot.add(pan);
    }
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), new THREE.MeshLambertMaterial({ color: 0x8a6a2a }));
    knob.position.set(DW - 0.2, 1.0, 0.07); pivot.add(knob);
    const knob2 = knob.clone(); knob2.position.z = -0.07; pivot.add(knob2);
    g.updateMatrixWorld(true);
    const doorBox = new THREE.Box3().setFromObject(leaf);
    const doorBoxClosed = doorBox.clone();
    colliders.push(doorBox);
    const doorCentre = new THREE.Vector3(0, 1.1, HD / 2 - TK / 2).applyMatrix4(g.matrixWorld);
    return { group: g, inv, eyeW, HW, HD, TK, WH, pivot, doorBox, doorBoxClosed, doorCentre, doorAng: 0, doorOpen: false };
  })();
  const _hl = new THREE.Vector3(), _hd = new THREE.Vector3(), _he = new THREE.Vector3();
  const lookingAtHouseEye = () => {
    camera.getWorldPosition(_hl);
    _he.copy(_hl).applyMatrix4(eyeHouse.inv);                     // head in the house's own frame
    const H = eyeHouse;
    if (Math.abs(_he.x) > H.HW / 2 - H.TK || Math.abs(_he.z) > H.HD / 2 || _he.y > H.WH || _he.y < -0.5) return false;
    camera.getWorldDirection(_hd);
    return _hd.dot(_he.copy(H.eyeW).sub(_hl).normalize()) > Math.cos(THREE.MathUtils.degToRad(22));
  };
  L.eyeHouse = eyeHouse;
  const _dp = new THREE.Vector3();
  const stepDoor = (dt) => {
    const H = eyeHouse;
    // anyone close to it? (your head or hands, or another player's head)
    let near = false;
    camera.getWorldPosition(_dp);
    if (_dp.distanceTo(H.doorCentre) < 1.6) near = true;
    for (const h of hands) if (h.has && handWorld(h, _dp).distanceTo(H.doorCentre) < 0.9) near = true;
    if (net) for (const r of net.remotes.values()) if (r.here && r.head.distanceTo(H.doorCentre) < 1.5) near = true;
    if (near && !H.doorOpen) { H.doorOpen = true; sfx.creak(H.doorCentre); }
    if (!near && H.doorOpen && H.doorAng > 1.5) {
      // shut it again once nobody is within a few metres
      camera.getWorldPosition(_dp);
      if (_dp.distanceTo(H.doorCentre) > 3.5) H.doorOpen = false;
    }
    const target = H.doorOpen ? 1.75 : 0;
    H.doorAng += clamp(target - H.doorAng, -dt * 2.6, dt * 2.6);
    H.pivot.rotation.y = H.doorAng;                         // swings inwards
    // while it's open (even partly) it no longer blocks the doorway
    if (H.doorAng > 0.25) H.doorBox.makeEmpty(); else H.doorBox.copy(H.doorBoxClosed);
  };
  for (let i = 0; i < 3; i++) { const p = freeSpot(40); if (p) addProp(houseTex, 9, 9 * 414 / 426, p.x, p.z, [5.5, 6.5]); }
  for (let i = 0; i < 7; i++) { const p = freeSpot(22); if (p) addProp(lampTex, 6.5 * 240 / 800, 6.5, p.x, p.z, [0.3, 6.2]); }
  const _pc = new THREE.Vector3();
  const faceProps = () => {
    camera.getWorldPosition(_pc);
    for (const m of props) m.rotation.y = Math.atan2(_pc.x - m.position.x, _pc.z - m.position.z);
  };

  // the exit: a black doorway that rises out of the ground in the middle of the map at 3:00 (Darren)
  const dy = plainHeight(0, 0);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.6, 0.25), new THREE.MeshBasicMaterial({ color: 0x050506 }));
  slab.position.set(0, dy - 1.6, 0);
  slab.visible = false;
  root.add(slab);
  const doorBox = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(0, dy + 1.1, -0.05), new THREE.Vector3(1.3, 2.6, 0.15));
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex('rgba(255,255,255,1)'), depthWrite: false, transparent: true, opacity: 0 }));
  glow.scale.set(3.2, 3.8, 1);
  glow.position.set(0, dy + 1.2, 0.2);
  root.add(glow);
  L.exitPoint = new THREE.Vector3(0, dy + 1.1, 0.4);
  L.exitGlow = glow.material;
  L.exitMaxOpacity = 0.55;
  L.exitAlways = false;          // becomes true once the door has risen

  L.start = new THREE.Vector3(0, plainHeight(0, HALF - 4), HALF - 4);
  L.startYaw = 0;            // facing up the hill
  L.noMusic = true;          // no music boxes on this level (Darren)
  L.hudText = '';
  L.intro = ['it seems friendly.'];
  L.exitText = [];
  L.caughtNext = 'neighbourhood';   // caught at any point: jumpscare, then you drop out of the sky into level 1

  // ---- the monster (Darren, redone 2026-12-19): NO timer any more. It stays pink and friendly, wandering about,
  // until you go into the house and look at the eye on its wall. Then it gets angry: it turns black with red eyes,
  // screams, runs at the nearest player REALLY fast, your screen turns red and the black door rises in the middle.
  let angryAt = -1;
  const angerSince = () => (angryAt < 0 ? -1 : levelTime - angryAt);
  L.angry = () => angryAt >= 0;
  const anger = () => {
    if (angryAt >= 0) return;
    angryAt = levelTime;
    screamIn = 0;                                   // it screams straight away
    for (const h of hands) haptic(h, 1, 800);
  };
  L.anger = anger;
  L.stage = () => (angryAt < 0 ? 1 : 4);
  L.canCatch = () => angryAt >= 0;
  L.friendly = () => angryAt < 0;
  let shade = 1, wanderTo = null, screamIn = 2, rose = false, rising = false;
  L.whisper = () => {
    const st = L.stage();
    if (st < 2 || state !== 'playing') return 0;
    return clamp(1.1 - watcher.dist / 22, 0.2, 1);
  };
  L.update = (dt) => {
    const st = L.stage(), lt = levelTime, as = angerSince();
    // someone else in the level made it angry: it's angry at everyone here
    if (angryAt < 0 && net) for (const r of net.remotes.values()) if (r.here && r.ag) anger();
    // the eye in the house: step inside and look at it
    if (angryAt < 0 && state === 'playing' && lookingAtHouseEye()) anger();
    stepDoor(dt);
    // colour: pink while friendly, black (fast) once angry
    shade += ((angryAt < 0 ? 1 : 0) - shade) * Math.min(1, dt * (angryAt < 0 ? 4 : 2.5));
    watcher.setShade(shade);
    watcher.redEyes.visible = st >= 2;
    watcher.billboard();
    faceProps();
    // 3:00: the door rises out of the grass with a rumble
    if (st === 4 && !rose) {
      if (!rising) { rising = true; slab.visible = true; sfx.heartbeat(1); for (const h of hands) haptic(h, 0.7, 600); say(['the door has come.'], 3, '#c0142a'); }
      const p = clamp(as / 4, 0, 1);
      slab.position.set((Math.random() - 0.5) * 0.04 * (1 - p), dy - 1.6 + 2.7 * p, 0);
      if (p >= 1) { rose = true; slab.position.set(0, dy + 1.1, 0); colliders.push(doorBox); L.exitAlways = true; }
    }
    // from 2:15 (Darren), when it turns black and starts running, the screen goes redder and redder: clearly red at
    // once with a red flash, deeper over 60 s, throbbing like a pulse; the walls, roof, sky and grass turn red with
    // it, so it shows even if the overlay didn't (he said it never turned red before)
    const since = as;
    const redK = since >= 0 && state === 'playing' ? clamp(0.5 + since / 40 * 0.5, 0, 1) : 0;
    const flash = since >= 0 && since < 1.2 ? (1 - since / 1.2) * 0.5 : 0;
    const red = redK > 0 ? Math.min(0.85, redK * 0.62 * (0.82 + 0.18 * Math.sin(lt * (4 + redK * 4))) + flash) : 0;
    redWash.visible = red > 0.005;
    redWash.material.opacity = red;
    blue.color.copy(BLUE_C).lerp(RED_C, redK * 0.85);
    scene.background.copy(blue.color);
    groundMat.color.copy(GRASS_C).lerp(RED_C, redK * 0.5);
    scene.fog.color.copy(FOG_C).lerp(RED_C, redK * 0.7);
    // after 3:00 it screams every few seconds
    if (st === 4 && state === 'playing') {
      screamIn -= dt;
      if (screamIn <= 0) { screamIn = 4 + Math.random() * 4; sfx.bloodScream(_wHead.clone()); }
    }
  };
  L.stepMonster = (dt) => {
    const M = watcher, w = M.group, st = L.stage(), lt = levelTime;
    camera.getWorldPosition(_head);
    _wHead.copy(w.position); _wHead.y = w.position.y + M.headY;
    M.dist = Math.hypot(_head.x - w.position.x, _head.z - w.position.z);
    camera.getWorldDirection(_fwd);
    _wdir.copy(_wHead).sub(_head).normalize();
    M.seen = _fwd.dot(_wdir) > Math.cos(0.75) && M.dist < 40;
    // the nearest player (this one or a friend in the room)
    let tx = _head.x, tz = _head.z, td = M.dist;
    if (net) for (const r of net.remotes.values()) {
      if (!r.here) continue;
      const d = Math.hypot(r.head.x - w.position.x, r.head.z - w.position.z);
      if (d < td) { td = d; tx = r.head.x; tz = r.head.z; }
    }
    let sp = 0, gx = tx, gz = tz;
    if (st === 1) {               // wanders about, harmless
      if (!wanderTo || Math.hypot(wanderTo.x - w.position.x, wanderTo.z - w.position.z) < 1) {
        wanderTo = new THREE.Vector2((Math.random() * 2 - 1) * (HALF - 4), (Math.random() * 2 - 1) * (HALF - 4));
      }
      gx = wanderTo.x; gz = wanderTo.y; sp = 0.7;
    } else if (st === 2) sp = 1.6;                                  // walking pace
    else if (st === 3) sp = 3.6;                                    // running
    else if (st === 4) sp = Math.min(10, 7.5 + angerSince() * 0.04);   // angry: really fast (Darren), and faster still
    const dx = gx - w.position.x, dz = gz - w.position.z, dd = Math.hypot(dx, dz);
    if (st === 0) w.rotation.y = Math.atan2(tx - w.position.x, tz - w.position.z);
    else if (dd > 0.01) w.rotation.y = Math.atan2(dx, dz);
    if (sp > 0 && dd > 0.3) {
      w.position.x += (dx / dd) * sp * dt;
      w.position.z += (dz / dd) * sp * dt;
      L.clampMonster(w.position);
      M.stepTimer -= dt * (sp / 1.4);
      if (M.stepTimer <= 0) { M.stepTimer = 0.75; if (M.dist < 18) sfx.step(_wHead); }
    }
    if (st >= 2 && M.dist < T.catchDist && Math.abs(_head.y - w.position.y) < 4.6) caught();
  };
  // the jumpscare: a loud scream and red eyes in every direction you look, then black
  L.caughtHold = 3.6;
  let swarm = null;
  L.onCaught = () => {
    camera.getWorldPosition(_head);
    swarm = new THREE.Group();
    swarm.position.copy(_head);
    for (let i = 0; i < 220; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: EYE_TEX, depthTest: false, depthWrite: false, transparent: true }));
      const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = 0.7 + Math.random() * 2.2;
      sp.position.set(Math.sqrt(1 - u * u) * Math.cos(th) * r, u * r, Math.sqrt(1 - u * u) * Math.sin(th) * r);
      const sc = (0.25 + Math.random() * 0.6) * r * 0.6;
      sp.scale.set(sc * 1.5, sc, 1);
      sp.material.rotation = (Math.random() - 0.5) * 0.6;
      sp.renderOrder = 26;
      sp.userData.ph = Math.random() * 6;
      swarm.add(sp);
    }
    swarm.visible = false;
    root.add(swarm);
    sfx.scream();
    sfx.bloodScream(_head.clone());
    setTimeout(() => sfx.bloodScream(_head.clone()), 900);
    skyDrop = true;
  };
  L.stepCaught = (t) => {
    fade.material.color.set(t < 2.9 ? 0x8a0008 : 0x000000);
    if (t < 2.9) {
      fade.material.opacity = t < 0.25 ? 0 : 0.25 + Math.random() * 0.35;
      if (swarm) {
        swarm.visible = t > 0.2;
        camera.getWorldPosition(swarm.position);
        for (const e of swarm.children) {
          const k = 1 + 0.25 * Math.sin(t * 18 + e.userData.ph);
          e.material.opacity = Math.random() < 0.06 ? 0.2 : 1;
          e.scale.y = Math.abs(e.scale.x / 1.5) * k;
        }
      }
      for (const h of hands) if (Math.random() < 0.1) haptic(h, 1, 80);
    } else {
      if (swarm) swarm.visible = false;
      fade.material.opacity = clamp((t - 2.9) / 0.5, 0, 1);
    }
  };
  L.dispose = () => { redWash.visible = false; watcher.setShade(1); watcher.redEyes.visible = false; };
  L.wrap = () => {};
  L.placeMonsterFar = () => {      // it starts friendly, standing in plain view a little way up the hill
    L.monster.group.position.set(2.5, plainHeight(2.5, HALF - 13), HALF - 13);
  };
  L.clampMonster = (p) => { p.x = clamp(p.x, -HALF + 1, HALF - 1); p.z = clamp(p.z, -HALF + 1, HALF - 1); p.y = plainHeight(p.x, p.z); return p; };
  L.env = () => {
    scene.background = new THREE.Color(PLAIN_BLUE);
    scene.fog = new THREE.Fog(0x8d9cae, 60, 260);
    hemi.color.set(0xeaf6ff); hemi.groundColor.set(0x6d8a3c);
    L.hemiBase = 1.6;
    sun.color.set(0xfff6e0); sun.intensity = 1.6; sun.castShadow = false;
    renderer.toneMapping = THREE.NoToneMapping;
  };
  L.next = 'field';
  buildRoot = scene;
  return L;
}

// ================================================================ LEVEL 5: the crop field
// Darren (2026-12-19), from his picture: flat green crop rows running off to the horizon under a plain blue sky,
// and one small white house with a red roof far away. My choices: nothing hunts you here, it is dead quiet,
// the house is about 250 m away, and reaching its door ends the game.
function buildFieldLevel() {
  const root = new THREE.Group();
  buildRoot = root;
  const L = { name: 'field', root, monster: null, uniques: [], uniqueBoxes: [], memories: [], tvColour: true };
  const SIZE = 900, HOUSE_Z = -250;
  // crop rows: bright leafy stripes with dark soil furrows between them, running straight towards the house
  const rows = canvasTex(256, (g, s) => {
    g.fillStyle = '#4f8f2e'; g.fillRect(0, 0, s, s);
    g.fillStyle = '#2c561c'; g.fillRect(0, 0, 70, s);                     // furrow
    for (let i = 0; i < 2600; i++) {                                       // leaves along the row
      const x = 80 + Math.random() * 176, y = Math.random() * s, r = 3 + Math.random() * 7;
      g.fillStyle = ['#6fb043', '#5aa035', '#82c24f', '#4a8a2a', '#3f7a24'][i % 5];
      g.beginPath(); g.ellipse(x, y, r, r * 0.7, Math.random() * 3, 0, 7); g.fill();
    }
    for (let i = 0; i < 500; i++) { g.fillStyle = 'rgba(20,40,10,0.5)'; g.fillRect(Math.random() * 70, Math.random() * s, 3, 2); }
  });
  const ground = new THREE.Mesh(stripGeo(SIZE, SIZE, 1.1), new THREE.MeshLambertMaterial({ map: rows }));
  ground.position.z = HOUSE_Z / 2;
  root.add(ground);
  colliders.push(new THREE.Box3(new THREE.Vector3(-SIZE / 2, -1, HOUSE_Z / 2 - SIZE / 2), new THREE.Vector3(SIZE / 2, 0, HOUSE_Z / 2 + SIZE / 2)));
  // the crop rows themselves (Darren 2026-12-19: "make the light green bushes taller and more bush like"):
  // each leafy stripe of the ground gets a line of round, lumpy bushes about head high on a monkey, so you
  // walk down the dark furrows between them towards the house. All rows are one merged mesh (one draw call).
  const BUSH_X = 46, BZ0 = 22, BZ1 = HOUSE_Z + 12;
  let bushes = null;
  {
    const leaf = canvasTex(256, (g, s) => {
      g.fillStyle = '#e4f4d4'; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 1800; i++) {
        const x = Math.random() * s, y = Math.random() * s, r = 4 + Math.random() * 9;
        g.fillStyle = ['#ffffff', '#cfe8b8', '#b4d69a', '#f2fbe8', '#9cc47e', '#e0f2cc'][i % 6];
        g.beginPath(); g.ellipse(x, y, r, r * 0.6, Math.random() * 3, 0, 7); g.fill();
      }
    });
    const P = 5, SEG = 0.3;                         // profile points round each bush, length of a slice
    const pos = [], col = [], uv = [], idx = [];
    const dark = new THREE.Color(0x3c7426), light = new THREE.Color(0xa8ee6a), c = new THREE.Color();
    const k0 = Math.ceil((-BUSH_X + 450) / 1.1 - 0.637), k1 = Math.floor((BUSH_X + 450) / 1.1 - 0.637);
    for (let k = k0; k <= k1; k++) {
      const xc = 1.1 * (k + 0.637) - 450;            // centre of the ground texture's leafy stripe
      let z = BZ0, clumpStart = z, clumpLen = 0.9 + Math.random() * 0.7, Hc = 0.45 + Math.random() * 0.22, Wc = 0.36 + Math.random() * 0.06, tint = Math.random();
      let first = true;
      while (z > BZ1) {
        let t = (clumpStart - z) / clumpLen;
        if (t >= 1) { clumpStart -= clumpLen; clumpLen = 0.9 + Math.random() * 0.7; Hc = 0.45 + Math.random() * 0.22; Wc = 0.36 + Math.random() * 0.06; tint = Math.random(); t = (clumpStart - z) / clumpLen; }
        const sh = Math.pow(Math.sin(Math.PI * t), 0.75);
        const h = Hc * (0.2 + 0.8 * sh), w = Wc * (0.45 + 0.55 * sh);
        const base = pos.length / 3;
        for (let j = 0; j < P; j++) {
          const a = Math.PI * j / (P - 1), n = 1 + (Math.random() - 0.5) * 0.18;
          const y = j === 0 || j === P - 1 ? -0.02 : Math.sin(a) * h * n;
          pos.push(xc + Math.cos(a) * w * n, y, z + (Math.random() - 0.5) * 0.08);
          c.copy(dark).lerp(light, Math.min(1, Math.max(0, y / h)) * (0.7 + 0.3 * tint));
          col.push(c.r, c.g, c.b);
          uv.push(j / (P - 1), z / 1.2);
        }
        if (!first) for (let j = 0; j < P - 1; j++) {
          const a = base - P + j, b = base + j;
          idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
        first = false;
        z -= SEG;
      }
    }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    bg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    bg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    bg.setIndex(idx); bg.computeVertexNormals();
    bushes = new THREE.Mesh(bg, new THREE.MeshLambertMaterial({ map: leaf, vertexColors: true, side: THREE.DoubleSide }));
    bushes.frustumCulled = false;
    root.add(bushes);
  }
  // invisible walls round the bushy part so you stay among the rows
  const E = BUSH_X + 1;
  for (const [x0, z0, x1, z1] of [[-E, HOUSE_Z - 60, E, HOUSE_Z - 59], [-E, BZ0, E, BZ0 + 1], [-E - 1, HOUSE_Z - 60, -E, BZ0 + 1], [E, HOUSE_Z - 60, E + 1, BZ0 + 1]]) {
    colliders.push(new THREE.Box3(new THREE.Vector3(x0, -1, z0), new THREE.Vector3(x1, 40, z1)));
  }
  // the house (Darren 2026-12-19): a flat cut-out of his picture of a pink two-storey house (assets/field_house.png)
  // that always turns to face you. Get close and it vanishes. 10 s later: his scream on a loop, laughter all round
  // and eyes opening across the sky. 20 s after it vanished the ground drops away into a black pit, and you fall
  // through it into the next level.
  const houseTex = photo('field_house.png'); houseTex.wrapS = houseTex.wrapT = THREE.ClampToEdgeWrapping;
  const HH = 9, HWID = HH * 624 / 450;
  const hgeo = new THREE.PlaneGeometry(HWID, HH); hgeo.translate(0, HH / 2 - 0.15, 0);
  const house = new THREE.Mesh(hgeo, new THREE.MeshLambertMaterial({ map: houseTex, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide }));
  house.position.set(0, 0, HOUSE_Z);
  root.add(house);
  const VANISH_AT = 22;              // metres from the house
  // the black pit under the field: an open-topped black drum, hidden under the ground until the ground falls
  const pitMat = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide, fog: false });
  const pit = new THREE.Group();
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(420, 420, 400, 48, 1, true), pitMat);
  drum.position.y = -200.3;
  const pitFloor = new THREE.Mesh(new THREE.CircleGeometry(420, 48), pitMat);
  pitFloor.rotation.x = -Math.PI / 2; pitFloor.position.y = -400;
  pit.add(drum, pitFloor); pit.position.z = HOUSE_Z / 2;
  root.add(pit);
  const groundBox = colliders[colliders.length - 5];          // the big ground collider (pushed before the 4 walls)
  // eyes that open in the sky
  const skyEyes = [];
  // Darren's grey eye with the huge black pupil (assets/field_eye.png, cut off its black background)
  const fieldEyeTex = photo('field_eye.png'); fieldEyeTex.wrapS = fieldEyeTex.wrapT = THREE.ClampToEdgeWrapping;
  const eyeMat = new THREE.SpriteMaterial({ map: fieldEyeTex, transparent: true, fog: false, depthWrite: false });
  // Darren (2026-12-19): every sky eye is as big as the huge one overhead (120 m wide, 140 m away) and none of
  // them overlap. Their spots on the sky dome are picked once, spread out (the first one straight overhead,
  // looking down), and they stay put round you as you move.
  // Darren then asked for them small enough to fit about 15: one straight overhead, a ring of 6 higher up and a
  // ring of 8 lower down, the rings staggered so no two touch.
  const EYE_R = 140, EYE_W = 2 * EYE_R * Math.tan(THREE.MathUtils.degToRad(18));   // each eye ~36° across (~91 m)
  const eyeDirs = [new THREE.Vector3(0, 1, 0)];
  const ring = (n, elDeg, off) => {
    const el = THREE.MathUtils.degToRad(elDeg);
    for (let i = 0; i < n; i++) {
      const a = off + i * Math.PI * 2 / n;
      eyeDirs.push(new THREE.Vector3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)));
    }
  };
  ring(6, 50, Math.random() * 6.28);
  ring(8, 18, Math.random() * 6.28);
  // open them in a shuffled order (overhead first)
  for (let i = eyeDirs.length - 1; i > 1; i--) { const j = 1 + Math.floor(Math.random() * i); [eyeDirs[i], eyeDirs[j]] = [eyeDirs[j], eyeDirs[i]]; }
  let gone = -1, nextScream = 0, nextLaugh = 0, nextEye = 0, falling = false, fallV = 0;
  const _fp = new THREE.Vector3();
  L.update = (dt) => {
    camera.getWorldPosition(_fp);
    if (gone < 0) {
      house.rotation.y = Math.atan2(_fp.x - house.position.x, _fp.z - house.position.z);
      if (Math.hypot(_fp.x - house.position.x, _fp.z - house.position.z) < VANISH_AT) { gone = 0; house.visible = false; }
      return;
    }
    gone += dt;
    if (gone >= 0) {             // Darren: the moment the house vanishes
      // his scream, over and over, with laughter from every side
      nextScream -= dt;
      if (nextScream <= 0) { nextScream = 1.3 + Math.random() * 0.6; sfx.screamClip(_fp.clone().add(new THREE.Vector3(Math.random() * 16 - 8, 2, Math.random() * 16 - 8))); }
      nextLaugh -= dt;
      if (nextLaugh <= 0) {
        nextLaugh = 0.25 + Math.random() * 0.5;
        const a = Math.random() * Math.PI * 2;
        sfx.laugh(_fp.clone().add(new THREE.Vector3(Math.cos(a) * 4, 1, Math.sin(a) * 4)), 0.5, [130, 175, 240, 330][(Math.random() * 4) | 0]);
      }
      // more and more eyes open across the sky
      nextEye -= dt;
      if (nextEye <= 0 && skyEyes.length < eyeDirs.length) {
        nextEye = 0.12;
        const e = new THREE.Sprite(eyeMat);
        e.userData.dir = eyeDirs[skyEyes.length]; e.userData.t = 0;
        e.scale.setScalar(0.01); e.renderOrder = 2;
        root.add(e); skyEyes.push(e);
      }
    }
    for (const e of skyEyes) e.position.copy(_fp).addScaledVector(e.userData.dir, EYE_R);
    for (const e of skyEyes) { if (e.userData.t < 1) { e.userData.t = Math.min(1, e.userData.t + dt * 2); const k = e.userData.t; e.scale.set(EYE_W, EYE_W * 0.68 * k * k, 1); } }
    if (gone >= 10 && !falling) {      // Darren: 10 s after the house vanishes
      // the floor falls away beneath you into a black pit
      falling = true;
      groundBox.min.y = groundBox.max.y = -9999;
      scene.fog = null;
    }
    if (falling) {
      fallV += dt * 9;
      ground.position.y -= fallV * dt; bushes.position.y -= fallV * dt;
      if (rig.position.y < -6) finishLevel();
    }
  };
  L.exitFadeAt = 0; L.exitHold = 2.2;
  L.stepExit = () => fade.material.color.set(0x000000);      // you fall into black
  L.exitPoint = new THREE.Vector3(0, -100, 0);               // no door any more
  L.exitAlways = false;
  L.exitGlow = new THREE.MeshBasicMaterial();
  L.exitMaxOpacity = 0;
  L.start = new THREE.Vector3(0, 0, 0);
  L.startYaw = 0;                      // looking down the rows at the house
  L.intro = []; L.exitText = []; L.hudText = ''; L.noMusic = true;
  L.wrap = () => {};
  L.placeMonsterFar = () => {};
  L.clampMonster = (p) => p;
  L.env = () => {
    scene.background = new THREE.Color(0x3d86cc);       // the picture's plain blue sky
    scene.fog = new THREE.Fog(0x9cc4e4, 120, 420);
    hemi.color.set(0xeaf4ff); hemi.groundColor.set(0x4a7a2a);
    L.hemiBase = 1.4;
    sun.color.set(0xfff6e4); sun.intensity = 1.7; sun.castShadow = false;
    renderer.toneMapping = THREE.NoToneMapping;
  };
  L.next = 'bench';                 // falling through the pit lands you in level 6 (Darren)
  buildRoot = scene;
  return L;
}


// ================================================================ LEVEL 6: THE BENCH (Darren, 2026-12-20)
// (He tried an indoor play place, then a 2000s house, then gave this picture.) Bright green rolling grass under a
// clear blue sky, a winding grey gravel path, and at the end of it a single dark park bench on a little concrete
// slab. When you arrive, "take a seat" types itself across your view... then gets backspaced away.
function benchHeight(x, z) {
  return 0.5 * Math.sin(x * 0.045 + 0.7) * Math.cos(z * 0.035) + 0.35 * Math.sin((x + z) * 0.02) + 0.25 * Math.cos(x * 0.11 - z * 0.06);
}
// a little typed message stuck to the camera (shows in the headset too)
const typeCanvas = document.createElement('canvas'); typeCanvas.width = 1024; typeCanvas.height = 192;
const typeTex = new THREE.CanvasTexture(typeCanvas); typeTex.colorSpace = THREE.SRGBColorSpace;
const typer = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.03),
  new THREE.MeshBasicMaterial({ map: typeTex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
typer.position.set(0, -0.012, -0.105);
typer.renderOrder = 26; typer.visible = false;
camera.add(typer);
function drawTyped(text, cursor, full = 'take a seat') {
  const g = typeCanvas.getContext('2d');
  g.clearRect(0, 0, 1024, 192);
  g.font = '64px "Courier New", Courier, monospace';
  g.textBaseline = 'middle'; g.textAlign = 'left';
  const x0 = 512 - g.measureText(full).width / 2;
  g.fillStyle = 'rgba(255,255,255,0.95)'; g.shadowColor = 'rgba(0,0,0,0.85)'; g.shadowBlur = 8;
  g.fillText(text, x0, 96);
  if (cursor) { const w = g.measureText(text).width; g.fillRect(x0 + w + 4, 66, 30, 62); }
  typeTex.needsUpdate = true;
}
function buildBenchLevel() {
  const root = new THREE.Group();
  buildRoot = root;
  const L = { name: 'bench', root, monster: null, uniques: [], uniqueBoxes: [], memories: [], tvColour: true };
  L.groundAt = benchHeight;
  // bright yellow-green grass rolling gently away in every direction
  const S = 360, SEG = 160;
  const hg = new THREE.PlaneGeometry(S, S, SEG, SEG); hg.rotateX(-Math.PI / 2);
  const pos = hg.attributes.position, uv = hg.attributes.uv;
  for (let i = 0; i < pos.count; i++) { pos.setY(i, benchHeight(pos.getX(i), pos.getZ(i))); uv.setXY(i, uv.getX(i) * S / 3, uv.getY(i) * S / 3); }
  hg.computeVertexNormals();
  root.add(new THREE.Mesh(hg, photoMat('grass', { color: 0xf0ff78 })));
  // clear sky: deep blue overhead fading to pale near the horizon (a big dome, so it works in VR)
  const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    uniforms: { dark: { value: 0 } },
    fragmentShader: 'uniform float dark; varying vec3 vP; void main(){ float h = clamp(vP.y, 0.0, 1.0); vec3 top = vec3(0.16,0.52,0.93); vec3 hor = vec3(0.86,0.92,0.98); gl_FragColor = vec4(mix(hor, top, pow(h, 0.45)) * (1.0 - dark), 1.0); }',
  }));
  sky.renderOrder = -10;
  root.add(sky);
  L.sky = sky;
  // the winding gravel path from where you start to the bench
  const BENCH_Z = -62;
  const curve = new THREE.CatmullRomCurve3([[0, 4], [-3.5, -8], [3.5, -20], [6, -31], [-1, -42], [-3, -51], [0, BENCH_Z + 2.2]].map(([x, z]) => new THREE.Vector3(x, 0, z)));
  const gravel = canvasTex(256, (c, SZ) => {
    c.fillStyle = '#6d6f70'; c.fillRect(0, 0, SZ, SZ);
    for (let i = 0; i < 9000; i++) { const v = 60 + Math.random() * 110 | 0; c.fillStyle = `rgb(${v},${v},${v + 4})`; const r = 1 + Math.random() * 2.5; c.beginPath(); c.ellipse(Math.random() * SZ, Math.random() * SZ, r, r * 0.7, Math.random() * 3, 0, 7); c.fill(); }
  });
  {
    const N = 260, ppos = [], puv = [], idx = [];
    let len = 0, prev = null;
    for (let i = 0; i <= N; i++) {
      const t = i / N, p = curve.getPointAt(t), tg = curve.getTangentAt(t);
      if (prev) len += p.distanceTo(prev); prev = p;
      const w = 1.7 + 0.25 * Math.sin(t * 9);            // the edges wobble a little, like the picture
      const nx = -tg.z, nz = tg.x;
      for (const sd of [-1, 1]) {
        const x = p.x + nx * w * sd, z = p.z + nz * w * sd;
        ppos.push(x, benchHeight(x, z) + 0.035, z); puv.push(sd < 0 ? 0 : w * 2 / 1.6, len / 1.6);
      }
      if (i) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(ppos, 3)); pg.setAttribute('uv', new THREE.Float32BufferAttribute(puv, 2));
    pg.setIndex(idx); pg.computeVertexNormals();
    root.add(new THREE.Mesh(pg, new THREE.MeshLambertMaterial({ map: gravel, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })));
  }
  // the bench on its little concrete slab, facing away from you towards the horizon (its back to the path, like the picture)
  const by = benchHeight(0, BENCH_Z);
  const slab = new THREE.Mesh(boxGeo(3.4, 0.3, 1.9, 1), photoMat('concrete', { color: 0xe6e6e2 }));
  slab.position.set(0, by - 0.1, BENCH_Z); root.add(slab);
  colliders.push(new THREE.Box3().setFromObject(slab));
  const dark = new THREE.MeshLambertMaterial({ color: 0x1e2226 });
  const part = (x, y, z, w, h, d, rx = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), dark); m.position.set(x, by + 0.05 + y, BENCH_Z - z); m.rotation.x = -rx; root.add(m);
    colliders.push(new THREE.Box3().setFromObject(m)); return m;
  };
  for (let i = 0; i < 4; i++) part(0, 0.45, -0.18 + i * 0.13, 2.1, 0.04, 0.1);            // seat slats
  for (let i = 0; i < 3; i++) part(0, 0.62 + i * 0.13, -0.33, 2.1, 0.09, 0.035, -0.12);    // back slats
  for (const x of [-0.95, 0, 0.95]) { part(x, 0.22, 0.02, 0.06, 0.45, 0.5); part(x, 0.6, -0.34, 0.06, 0.55, 0.05, -0.12); }   // legs and back posts
  // sitting on the bench (Darren): the sky goes black and his scary piano starts playing (assets/bench_piano.mp3, looped).
  // There's no way on from here yet.
  const seat = new THREE.Vector3(0, by + 0.55, BENCH_Z - 0.05);
  L.exitPoint = new THREE.Vector3(0, -999, 0);
  L.exitAlways = false;
  L.exitGlow = new THREE.MeshBasicMaterial();
  L.exitMaxOpacity = 0;
  L.start = new THREE.Vector3(0, benchHeight(0, 4), 4);
  L.startYaw = 0;                        // looking up the path at the bench
  L.intro = []; L.exitText = []; L.hudText = ''; L.noMusic = true;
  L.wrap = () => {};
  L.placeMonsterFar = () => {};
  L.clampMonster = (p) => p;
  // invisible edges far out
  const E = 150;
  for (const [x0, z0, x1, z1] of [[-E, -E, E, -E + 1], [-E, E - 1, E, E], [-E, -E, -E + 1, E], [E - 1, -E, E, E]]) colliders.push(new THREE.Box3(new THREE.Vector3(x0, -5, z0), new THREE.Vector3(x1, 30, z1)));
  // "take a seat": types itself out, sits there, then someone backspaces it
  const MSG = 'take a seat';
  let tt = -1.5, shown = -1, done = false, satAt = -1, stopMusic = null, lt6 = 0, sunBase6 = 1;
  const grassMat = root.children[0].material, grassCol = grassMat.color.clone();
  const _st = new THREE.Vector3();
  L.sat = () => satAt >= 0; L.seat = seat;
  // After the sky goes black (Darren): you can move again and his eye flowers + eye mushrooms sprout out of the grass,
  // nearest first, spreading outward (assets/bench_daisy.png, bench_blueflower.png, bench_mushroom.png).
  const holdPos = new THREE.Vector3();
  const sproutTex = ['bench_daisy.png', 'bench_blueflower.png', 'bench_mushroom.png'].map((n) => {
    const t = photo(n); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
  });
  const sproutAsp = [660 / 621, 498 / 495, 291 / 318];            // height / width of each cut-out
  const sproutMats = sproutTex.map((t) => new THREE.MeshBasicMaterial({ map: t, alphaTest: 0.45, side: THREE.DoubleSide, fog: false }));
  const stemMat = new THREE.MeshBasicMaterial({ color: 0x3f6a2a, fog: false });
  const stemGeo = new THREE.CylinderGeometry(0.025, 0.04, 1, 6); stemGeo.translate(0, 0.5, 0);
  const quadGeo = new THREE.PlaneGeometry(1, 1);
  const sprouts = [];
  {
    const sr = rand; // the level's seeded random stream
    for (let i = 0; i < 160; i++) {
      const a = sr() * Math.PI * 2, r = 2.5 + Math.pow(sr(), 0.7) * 48;
      const x = seat.x + Math.cos(a) * r, z = seat.z + Math.sin(a) * r;
      const kind = sr() < 0.3 ? 2 : (sr() < 0.5 ? 0 : 1);
      const w = kind === 2 ? 0.45 + sr() * 1.1 : 0.5 + sr() * 1.0;
      const stemH = kind === 2 ? 0 : 0.35 + sr() * 1.1;
      const g = new THREE.Group();
      const head = new THREE.Mesh(quadGeo, sproutMats[kind]);
      head.scale.set(w, w * sproutAsp[kind], 1);
      head.position.y = stemH + (kind === 2 ? w * sproutAsp[kind] * 0.5 : w * sproutAsp[kind] * 0.38);
      g.add(head);
      if (stemH > 0) { const st = new THREE.Mesh(stemGeo, stemMat); st.scale.y = stemH + 0.1; g.add(st); }
      g.position.set(x, benchHeight(x, z) - 0.02, z);
      g.scale.setScalar(0.001); g.visible = false;
      root.add(g);
      sprouts.push({ g, r, at: 0, delay: r * 0.32 + sr() * 1.5, wob: sr() * 6 });
    }
  }
  // Darren's big special flower: his sunflower with a green eye (assets/bench_sunflower.png), standing far off in the
  // dark. Touching it is the way out of level 6.
  const fa = rand() * Math.PI * 2, fr = 52 + rand() * 10;
  const flower = new THREE.Group();
  {
    const fx = seat.x + Math.cos(fa) * fr, fz = seat.z + Math.sin(fa) * fr;
    flower.position.set(fx, benchHeight(fx, fz) - 0.02, fz);
    const t = photo('bench_sunflower.png'); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    const head = new THREE.Mesh(quadGeo, new THREE.MeshBasicMaterial({ map: t, alphaTest: 0.45, side: THREE.DoubleSide, fog: false }));
    head.scale.set(3.2, 3.2 * 524 / 520, 1); head.position.y = 4.4;
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.16, 3.2, 8), stemMat); st.position.y = 1.6;
    for (const sx of [-1, 1]) {      // two big leaves
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 6), stemMat);
      leaf.scale.set(1.2, 0.12, 0.45); leaf.position.set(sx * 0.55, 1.2 + (sx > 0 ? 0.5 : 0), 0); leaf.rotation.z = sx * 0.4;
      flower.add(leaf);
    }
    // a very light glow (Darren): a faint warm halo behind the head and a soft light on the grass round it
    const haloTex = canvasTex(128, (g, sz) => {
      const gr = g.createRadialGradient(sz / 2, sz / 2, 0, sz / 2, sz / 2, sz / 2);
      gr.addColorStop(0, 'rgba(255,214,120,0.55)'); gr.addColorStop(0.45, 'rgba(255,190,90,0.18)'); gr.addColorStop(1, 'rgba(255,170,60,0)');
      g.fillStyle = gr; g.fillRect(0, 0, sz, sz);
    }, false);
    const halo = new THREE.Mesh(quadGeo, new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    halo.scale.set(7, 7, 1); halo.position.set(0, 4.4, -0.05);
    const glow = new THREE.PointLight(0xffc878, 2.2, 14, 1.5); glow.position.set(0, 3.6, 0.6);
    flower.add(halo, glow);
    flower.userData.halo = halo; flower.userData.glow = glow;
    flower.add(st, head);
    flower.userData.head = head;
    flower.visible = false; flower.scale.setScalar(0.001);
    root.add(flower);
  }
  L.flower = flower;

  // Darren's monster: a copy of the player's monkey with its textures all mixed up, running at you on its knuckles
  // from 4 s after the sky goes black until you touch the special flower. Built when it's needed.
  let mon = null, monSpeed = 3, monStep = 0, monPhase = 0;
  const makeMixedMonkey = () => {
    const srcs = [FUR_TEX.image, ...monkeyFaces.map((f) => f.image)];
    const mixed = canvasTex(256, (g, sz) => {
      g.fillStyle = '#4a2814'; g.fillRect(0, 0, sz, sz);
      for (let i = 0; i < 90; i++) {                  // torn patches of fur and faces pasted at odd sizes and colours
        const src = srcs[Math.floor(Math.random() * srcs.length)];
        const w = 24 + Math.random() * 90, h = 24 + Math.random() * 90;
        g.save();
        g.translate(Math.random() * sz, Math.random() * sz); g.rotate((Math.random() - 0.5) * 3);
        g.filter = ['none', 'none', 'invert(1)', 'hue-rotate(140deg) saturate(2)', 'contrast(2.5)', 'grayscale(1)', 'sepia(1) saturate(4)'][Math.floor(Math.random() * 7)];
        g.drawImage(src, Math.random() * 180, Math.random() * 180, 76, 76, -w / 2, -h / 2, w, h);
        g.restore();
      }
    });
    const face = canvasTex(256, (g, sz) => {     // its face cut into strips and slid out of line
      const src = monkeyFaces[3].image;
      for (let y = 0; y < sz; y += 16) g.drawImage(src, 0, y, sz, 16, (Math.random() - 0.5) * 60, y + (Math.random() - 0.5) * 8, sz, 16);
    }, false);
    const av = makeAvatar(0);
    const mixMat = new THREE.MeshLambertMaterial({ map: mixed });
    const mixArm = new THREE.MeshLambertMaterial({ map: mixed.clone() }); mixArm.map.repeat.set(1, 3);
    for (const part of [av.head, av.body, ...av.hands, ...av.arms]) {
      part.traverse((o) => {
        if (!o.isMesh) return;
        if (o.material.map && monkeyFaces.includes(o.material.map)) { o.material.map = face; o.material.needsUpdate = true; return; }
        o.material = av.arms.includes(part) && o.geometry.type === 'CylinderGeometry' ? mixArm : mixMat;
      });
    }
    for (const part of [av.head, av.body, ...av.hands, ...av.arms]) part.visible = true;
    return av;
  };
  const _mf = new THREE.Vector3(), _mside = new THREE.Vector3();
  const stepMon = (dt, t) => {
    if (!mon) {
      mon = makeMixedMonkey();
      camera.getWorldPosition(_cp);
      const a = Math.atan2(_cp.z - flower.position.z, _cp.x - flower.position.x) + (rand() - 0.5) * 1.2;   // behind you, away from the flower
      const x = _cp.x + Math.cos(a) * 38, z = _cp.z + Math.sin(a) * 38;
      mon.head.position.set(x, benchHeight(x, z) + 0.55, z);
      L.mon = mon;
    }
    if (t < 4 || state !== 'playing') return;
    camera.getWorldPosition(_cp);
    const hp = mon.head.position;
    _mf.set(_cp.x - hp.x, 0, _cp.z - hp.z);
    const dist = _mf.length(); _mf.divideScalar(dist || 1);
    monSpeed = Math.min(6.5, 3 + (t - 4) * 0.06);               // gets faster the longer it chases
    const stepLen = Math.min(dist, monSpeed * dt);
    hp.x += _mf.x * stepLen; hp.z += _mf.z * stepLen;
    monPhase += dt * monSpeed * 2.2;
    hp.y = benchHeight(hp.x, hp.z) + 0.55 + Math.abs(Math.sin(monPhase)) * 0.08;
    mon.body.position.copy(hp);
    mon.body.rotation.set(0.25, Math.atan2(-_mf.x, -_mf.z), 0);
    mon.head.rotation.set(0, Math.atan2(-_mf.x, -_mf.z), Math.sin(monPhase * 0.5) * 0.35);   // head lolls side to side
    _mside.set(-_mf.z, 0, _mf.x);
    mon.hands.forEach((hnd, i) => {                                    // knuckle-running: hands swing in turn
      const ph = monPhase + i * Math.PI, sd = i ? 1 : -1;
      const fx = hp.x + _mside.x * 0.24 * sd + _mf.x * Math.sin(ph) * 0.32, fz = hp.z + _mside.z * 0.24 * sd + _mf.z * Math.sin(ph) * 0.32;
      hnd.position.set(fx, benchHeight(fx, fz) + 0.06 + Math.max(0, Math.cos(ph)) * 0.18, fz);
    });
    mon.reach(0); mon.reach(1);
    monStep -= dt;
    if (monStep <= 0) { monStep = 0.32; if (dist < 25) sfx.step(hp); }
    if (dist < 0.75 && Math.abs(_cp.y - hp.y) < 1.5) {
      L.monster = { group: mon.head, scareY: 0 };                      // for the catch scene only
      caught();
    }
  };
  // caught by it: a scream, its scrambled face in yours, then black, and you start level 6 again (my guess)
  L.caughtNext = 'bench';
  L.onCaught = () => { sfx.screamClip(); };
  L.stepCaught = (t) => {
    if (mon) {   // face to face with you
      camera.getWorldDirection(_mf);
      mon.head.rotation.set(0, Math.atan2(_mf.x, _mf.z), Math.sin(t * 9) * 0.25);
      mon.body.position.copy(mon.head.position); mon.body.rotation.set(0, mon.head.rotation.y, 0);
    }
    fade.material.color.set(0x000000);
    fade.material.opacity = clamp((t - 1.2) / 0.5, 0, 1);
  };
  const stepFlower = (t) => {
    const u = clamp(t / 2.2, 0, 1);
    flower.visible = true;
    flower.scale.setScalar(Math.max(0.001, u >= 1 ? 1 + Math.sin(lt6 * 1.6) * 0.03 : 1 + 2.7 * Math.pow(u - 1, 3) + 1.7 * Math.pow(u - 1, 2)));
    camera.getWorldPosition(_cp);
    flower.rotation.y = Math.atan2(_cp.x - flower.position.x, _cp.z - flower.position.z);
    const pulse = 0.85 + Math.sin(lt6 * 1.3) * 0.15;                  // breathes softly
    flower.userData.halo.material.opacity = pulse; flower.userData.glow.intensity = 2.2 * pulse;
    if (state !== 'playing' || u < 1) return;
    let at = Math.hypot(_cp.x - flower.position.x, _cp.z - flower.position.z) < 1.4;
    for (const h of hands) if (h.has && handWorld(h, _st).distanceTo(flower.position) < 3.5 && Math.hypot(_st.x - flower.position.x, _st.z - flower.position.z) < 0.9) at = true;
    if (at) finishLevel();
  };

  const _cp = new THREE.Vector3();
  let blackAt = -1;
  const stepSprouts = () => {
    camera.getWorldPosition(_cp);
    const t = lt6 - blackAt;
    for (const s of sprouts) {
      const u = (t - s.delay) / 1.4;
      if (u <= 0) continue;
      if (!s.g.visible) { s.g.visible = true; if (s.r < 9) sfx.creak(s.g.position); }
      const e = u >= 1 ? 1 : 1 + 2.7 * Math.pow(u - 1, 3) + 1.7 * Math.pow(u - 1, 2);   // overshoot, then settle
      s.g.scale.setScalar(Math.max(0.001, e));
      s.g.rotation.y = Math.atan2(_cp.x - s.g.position.x, _cp.z - s.g.position.z);   // the eyes always face you
      s.g.rotation.z = Math.sin(lt6 * 0.8 + s.wob) * 0.04;
    }
  };
  typer.visible = false;
  L.update = (dt) => {
    if (L.sky) camera.getWorldPosition(L.sky.position);
    lt6 += dt;
    // sit: your body (or a hand) on the seat
    if (satAt < 0) {
      camera.getWorldPosition(_st);
      let on = Math.abs(_st.x - seat.x) < 1.1 && Math.abs(_st.z - seat.z) < 0.45 && _st.y - seat.y < 1.0 && _st.y > seat.y - 0.2;
      for (const h of hands) if (h.has && handWorld(h, _st).distanceTo(seat) < 0.5) on = true;
      if (on) { satAt = lt6; sunBase6 = sun.intensity; holdPos.copy(rig.position); stopMusic = sfx.loopFile('assets/bench_piano.mp3', 0.9); for (const h of hands) haptic(h, 0.5, 300); }
    }
    if (satAt >= 0) {
      const k = clamp((lt6 - satAt) / 3, 0, 1);                 // the sky drains to black over 3 s
      L.sky.material.uniforms.dark.value = k;
      scene.background.setRGB(0.56 * (1 - k), 0.76 * (1 - k), 0.94 * (1 - k));
      scene.fog.color.setRGB(0.86 * (1 - k), 0.91 * (1 - k), 0.96 * (1 - k));
      hemi.intensity = L.hemiBase * (1 - 0.75 * k);
      sun.intensity = sunBase6 * (1 - 0.85 * k);
      grassMat.color.copy(grassCol).multiplyScalar(1 - 0.4 * k);
      if (k < 1) { rig.position.copy(holdPos); velocity.set(0, 0, 0); }   // held on the bench while the sky drains
      else { if (blackAt < 0) blackAt = lt6; stepSprouts(); stepFlower(lt6 - blackAt); stepMon(dt, lt6 - blackAt); }
    }
    if (done) return;
    tt += dt;
    if (tt < 0) return;
    // typing: ~0.16 s a letter with a slight stagger; hold 2.2 s; backspace 0.09 s a letter; cursor blinks
    let n;
    const typeEnd = MSG.length * 0.16, holdEnd = typeEnd + 2.2, backEnd = holdEnd + MSG.length * 0.09 + 0.6;
    if (tt < typeEnd) n = Math.min(MSG.length, Math.floor(tt / 0.16 + (Math.sin(tt * 37) * 0.3)) + 1);
    else if (tt < holdEnd) n = MSG.length;
    else n = Math.max(0, MSG.length - Math.floor((tt - holdEnd) / 0.09));
    const cursor = Math.floor(tt * 2.2) % 2 === 0 || (tt < typeEnd) || (tt > holdEnd && n > 0);
    const key = n * 2 + (cursor ? 1 : 0);
    typer.visible = true;
    if (key !== shown) { shown = key; drawTyped(MSG.slice(0, Math.max(0, n)), cursor); if (tt < typeEnd || tt > holdEnd) sfx.tap(0.3); }
    if (tt > backEnd) { done = true; typer.visible = false; }
  };
  L.dispose = () => { typer.visible = false; if (stopMusic) stopMusic(); if (mon) mon.remove(); L.monster = null; };
  L.env = () => {
    scene.background = new THREE.Color(0x8fc3ef);
    scene.fog = new THREE.Fog(0xdbe9f5, 90, 280);
    hemi.color.set(0xf4fbff); hemi.groundColor.set(0x8aa83a);
    L.hemiBase = 1.55;
    sun.color.set(0xfff6e0); sun.intensity = 2.0; sun.castShadow = false;
    L.sunOffset = [10, 30, 12];
    renderer.toneMapping = THREE.NoToneMapping;
  };
  L.next = 'hill';                 // the special flower leads to level 7 (Darren)
  buildRoot = scene;
  return L;
}

// ================================================================ LEVEL 7: THE HILL
// From Darren's picture: one big smooth grassy hill under a pale blue sky, a single round tree on the right near the
// top, and a huge lumpy yellow-green smiley-face sun with red eyes and a red grin (cut from his picture,
// assets/hill_sun.png) hanging in the sky. The sun always hangs in the same spot of sky and turns to face you.
function hillHeight(x, z) {
  const dx = x, dz = z + 55;
  return 15 * Math.exp(-(dx * dx * 0.6 + dz * dz) / (70 * 70)) + 0.35 * Math.sin(x * 0.07) * Math.cos(z * 0.05) - 2;
}
function buildHillLevel() {
  const root = new THREE.Group();
  buildRoot = root;
  const L = { name: 'hill', root, monster: null, uniques: [], uniqueBoxes: [], memories: [], tvColour: true };
  L.groundAt = hillHeight;
  const S = 360, SEG = 170;
  const hg = new THREE.PlaneGeometry(S, S, SEG, SEG); hg.rotateX(-Math.PI / 2);
  const pos = hg.attributes.position, uv = hg.attributes.uv;
  for (let i = 0; i < pos.count; i++) { pos.setY(i, hillHeight(pos.getX(i), pos.getZ(i))); uv.setXY(i, uv.getX(i) * S / 3, uv.getY(i) * S / 3); }
  hg.computeVertexNormals();
  root.add(new THREE.Mesh(hg, photoMat('grass', { color: 0xc8f070 })));
  // pale blue sky, a little deeper overhead
  const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'varying vec3 vP; void main(){ float h = clamp(vP.y, 0.0, 1.0); vec3 top = vec3(0.42,0.6,0.86); vec3 hor = vec3(0.78,0.86,0.95); gl_FragColor = vec4(mix(hor, top, pow(h, 0.6)), 1.0); }',
  }));
  sky.renderOrder = -10;
  root.add(sky);
  // the smiley sun: up and to the left of the hill, as in the picture
  const sunTex = photo('hill_sun.png'); sunTex.wrapS = sunTex.wrapT = THREE.ClampToEdgeWrapping;
  const smile = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: sunTex, transparent: true, alphaTest: 0.05, depthWrite: false, fog: false }));
  smile.scale.set(62, 62, 1); smile.renderOrder = -9;
  root.add(smile);
  const sunDir = new THREE.Vector3(-0.55, 0.42, -0.72).normalize();
  // one round tree on the right, near the top of the hill (Darren: "look more like a tree"): a short thick trunk with
  // a root flare, limbs that fork out and up, and a wide rounded crown made of leafy clumps (dark core + leaf cards)
  const TX = 24, TZ = -46, ty = hillHeight(TX, TZ);
  const tr = rand;
  const barkTex = canvasTex(128, (g, sz) => {
    g.fillStyle = '#4a3a2c'; g.fillRect(0, 0, sz, sz);
    for (let i = 0; i < 70; i++) {             // vertical furrows
      const x = Math.random() * sz, w = 1 + Math.random() * 3, v = 30 + Math.random() * 50 | 0;
      g.fillStyle = `rgb(${v + 12},${v + 4},${v - 4})`; g.fillRect(x, 0, w, sz);
    }
    for (let i = 0; i < 300; i++) { const v = 40 + Math.random() * 60 | 0; g.fillStyle = `rgba(${v + 15},${v + 8},${v},0.6)`; g.fillRect(Math.random() * sz, Math.random() * sz, 2, 3 + Math.random() * 8); }
  });
  barkTex.repeat.set(2, 3);
  const bark = new THREE.MeshLambertMaterial({ map: barkTex });
  const _ua = new THREE.Vector3(0, 1, 0), _ub = new THREE.Vector3();
  const limb = (p0, p1, r0, r1) => {          // a tapered branch from p0 to p1
    const len = p0.distanceTo(p1);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, len, 8), bark);
    m.position.copy(p0).add(p1).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(_ua, _ub.copy(p1).sub(p0).normalize());
    root.add(m);
    const knot = new THREE.Mesh(new THREE.SphereGeometry(r1 * 1.05, 8, 6), bark); knot.position.copy(p1); root.add(knot);
  };
  const base = new THREE.Vector3(TX, ty - 0.3, TZ), fork = new THREE.Vector3(TX + 0.2, ty + 4.4, TZ - 0.1);
  limb(base, fork, 0.75, 0.5);
  const flare = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 1.15, 0.7, 10), bark); flare.position.set(TX, ty + 0.05, TZ); root.add(flare);
  const clumps = [];
  const NL = 6;
  for (let i = 0; i < NL; i++) {
    const a = (i / NL) * Math.PI * 2 + tr() * 0.6, out = 3.2 + tr() * 2.4, up = 2.2 + tr() * 1.8;
    const mid = new THREE.Vector3(fork.x + Math.cos(a) * out * 0.55, fork.y + up * 0.55, fork.z + Math.sin(a) * out * 0.55);
    limb(fork, mid, 0.34, 0.2);
    for (const da of [-0.45, 0.45]) {          // each limb forks in two
      const b2 = a + da + (tr() - 0.5) * 0.3, o2 = out + 0.8 + tr() * 1.6;
      const tip = new THREE.Vector3(fork.x + Math.cos(b2) * o2, fork.y + up + tr() * 1.4, fork.z + Math.sin(b2) * o2);
      limb(mid, tip, 0.18, 0.07);
      clumps.push(tip);
    }
  }
  clumps.push(new THREE.Vector3(fork.x, fork.y + 5.6, fork.z), new THREE.Vector3(fork.x + 1.5, fork.y + 5, fork.z + 1.2), new THREE.Vector3(fork.x - 1.6, fork.y + 5.1, fork.z - 1));
  // leaf texture: lots of small overlapping leaves, transparent between them
  const leafTex = canvasTex(256, (g, sz) => {
    g.clearRect(0, 0, sz, sz);
    const cols = ['#2f5a1e', '#3c6d24', '#4a7f2c', '#28491a', '#5a8f34', '#36632a'];
    for (let i = 0; i < 520; i++) {
      const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * sz * 0.44;
      const x = sz / 2 + Math.cos(a) * rr, y = sz / 2 + Math.sin(a) * rr;
      g.fillStyle = cols[i % cols.length];
      g.beginPath(); g.ellipse(x, y, 4 + Math.random() * 5, 2 + Math.random() * 2.5, Math.random() * 3.2, 0, 7); g.fill();
    }
  }, false);
  const coreMat = new THREE.MeshLambertMaterial({ color: 0x2c4a1a });
  const cardMat = new THREE.MeshLambertMaterial({ map: leafTex, alphaTest: 0.5, side: THREE.DoubleSide });
  const CARDS = 22;
  const cores = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), coreMat, clumps.length);
  const cards = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), cardMat, clumps.length * CARDS);
  const _m4 = new THREE.Matrix4(), _q4 = new THREE.Quaternion(), _e4 = new THREE.Euler(), _s4 = new THREE.Vector3(), _p4 = new THREE.Vector3();
  clumps.forEach((c, i) => {
    const r = 1.7 + tr() * 0.9;
    _m4.compose(c, _q4.identity(), _s4.set(r, r * 0.78, r)); cores.setMatrixAt(i, _m4);
    for (let k = 0; k < CARDS; k++) {           // leaf cards scattered over the clump's surface, any which way
      const u = tr() * 2 - 1, th = tr() * Math.PI * 2, rr = r * (0.75 + tr() * 0.4);
      _p4.set(Math.sqrt(1 - u * u) * Math.cos(th) * rr, u * rr * 0.78, Math.sqrt(1 - u * u) * Math.sin(th) * rr).add(c);
      _q4.setFromEuler(_e4.set(tr() * 6.3, tr() * 6.3, tr() * 6.3));
      const sc = 1.6 + tr() * 1.2;
      _m4.compose(_p4, _q4, _s4.set(sc, sc, sc)); cards.setMatrixAt(i * CARDS + k, _m4);
    }
  });
  root.add(cores, cards);
  colliders.push(new THREE.Box3(new THREE.Vector3(TX - 0.8, ty - 1, TZ - 0.8), new THREE.Vector3(TX + 0.8, ty + 4.4, TZ + 0.8)));
  // ---- Darren's hidden staircase (2026-12-20): it climbs off the top of the hill into the sky and is painted the
  // exact colour of the sky behind it, so looking straight at it you see nothing. Only from an angle do its steps
  // shade differently and give it away. At the top: a black doorway hanging in the sky, into a near-black room
  // (also sky-coloured outside) with a big black pit in its floor. Fall in and it all goes black (-> ending for now).
  const ST_RISE = 0.3, ST_RUN = 0.55, ST_N = 30, ST_W = 2.4, ST_Z0 = -50;
  const ST_BASE = hillHeight(0, ST_Z0) - 0.4;
  const ST_TOP = ST_BASE + 0.4 + ST_N * ST_RISE;
  const ST_Z1 = ST_Z0 - ST_N * ST_RUN;                  // the stairs climb away from where you start (towards -z)
  const FRONT_Z = ST_Z1 - 3, DOOR_HW = 1.2, DOOR_H = 3.2, WT = 0.4;
  const RX = 9, RD = 18, RH = 6;                        // room half-width, depth, height
  const BACK_Z = FRONT_Z - WT - RD;
  const PX = 5.5, PZ0 = FRONT_Z - WT - 5, PZ1 = BACK_Z + 3;
  const skyLook = (facing) => new THREE.ShaderMaterial({
    uniforms: { faceN: { value: facing } },
    vertexShader: 'varying vec3 vN; varying vec3 vW; void main(){ vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    // the same sky colour the dome shows in this direction, darkened per face only when seen from an angle
    fragmentShader: `uniform vec2 faceN; varying vec3 vN; varying vec3 vW;
      void main(){
        vec3 d = normalize(vW - cameraPosition);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 sky = mix(vec3(0.78,0.86,0.95), vec3(0.42,0.6,0.86), pow(h, 0.6));
        vec2 vh = normalize(-d.xz + 1e-5);
        float a = smoothstep(0.08, 0.6, 1.0 - abs(dot(vh, faceN)));
        vec3 n = normalize(vN);
        float shade = n.y > 0.5 ? 0.12 : (n.y < -0.5 ? 0.2 : (abs(dot(n.xz, faceN)) > 0.5 ? 0.28 : 0.18));
        gl_FragColor = vec4(sky * (1.0 - a * shade), 1.0);
      }`,
  });
  const stairMat = skyLook(new THREE.Vector2(0, 1));
  for (let i = 0; i <= ST_N; i++) {
    const za = ST_Z0 - i * ST_RUN, zb = i < ST_N ? za - ST_RUN : FRONT_Z;          // last block = the landing
    const yTop = i < ST_N ? ST_BASE + 0.4 + (i + 1) * ST_RISE : ST_TOP;
    const box = new THREE.Mesh(new THREE.BoxGeometry(ST_W, yTop - ST_BASE, za - zb), stairMat);
    box.position.set(0, (yTop + ST_BASE) / 2, (za + zb) / 2);
    root.add(box);
    colliders.push(new THREE.Box3(new THREE.Vector3(-ST_W / 2, ST_BASE, zb), new THREE.Vector3(ST_W / 2, yTop, za)));
  }
  // the room: each wall piece is sky-coloured outside and near-black on its inside face
  const dark = new THREE.MeshBasicMaterial({ color: 0x0b0b0c, fog: false });
  const floorDark = new THREE.MeshBasicMaterial({ color: 0x232325, fog: false });
  const roomSky = skyLook(new THREE.Vector2(0, 1));
  const piece = (x0, y0, z0, x1, y1, z1, inside, inMat = dark, solid = true) => {   // inside: box face index (+x,-x,+y,-y,+z,-z)
    const mats = [roomSky, roomSky, roomSky, roomSky, roomSky, roomSky]; for (const f of [].concat(inside)) mats[f] = inMat;
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mats);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); root.add(m);
    if (solid) colliders.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)));
  };
  const FZ = FRONT_Z, IZ = FRONT_Z - WT, Y0 = ST_TOP - WT, Y1 = ST_TOP + RH;
  // front wall with the doorway (inside face is -z)
  piece(-RX - WT, Y0, IZ, -DOOR_HW, Y1 + WT, FZ, 5);
  piece(DOOR_HW, Y0, IZ, RX + WT, Y1 + WT, FZ, 5);
  piece(-DOOR_HW, ST_TOP + DOOR_H, IZ, DOOR_HW, Y1 + WT, FZ, 5);
  piece(-DOOR_HW, Y0, IZ, DOOR_HW, ST_TOP, FZ, 2, floorDark);                 // the sill
  piece(-RX - WT, Y0, BACK_Z - WT, RX + WT, Y1 + WT, BACK_Z, 4);             // back wall
  piece(-RX - WT, Y0, BACK_Z, -RX, Y1, IZ, 0);                               // side walls
  piece(RX, Y0, BACK_Z, RX + WT, Y1, IZ, 1);
  piece(-RX, Y1, BACK_Z, RX, Y1 + WT, IZ, 3);                                // ceiling
  // floor round the pit (dark on every face but the underside, so the pit's rim is dark too)
  const FL = [0, 1, 2, 4, 5];
  piece(-RX, Y0, PZ0, RX, ST_TOP, IZ, FL, floorDark);
  piece(-RX, Y0, BACK_Z, RX, ST_TOP, PZ1, FL, floorDark);
  piece(-RX, Y0, PZ1, -PX, ST_TOP, PZ0, FL, floorDark);
  piece(PX, Y0, PZ1, RX, ST_TOP, PZ0, FL, floorDark);
  // the pit: a black shaft, sky-coloured outside where it hangs under the room
  const shaftGeo = new THREE.BoxGeometry(PX * 2, 14, PZ0 - PZ1);
  const noTop = new THREE.MeshBasicMaterial({ visible: false });       // the shaft is open at the top
  for (const mat of [new THREE.MeshBasicMaterial({ color: 0x000000, fog: false, side: THREE.BackSide }), [roomSky, roomSky, noTop, roomSky, roomSky, roomSky]]) {
    const m = new THREE.Mesh(shaftGeo, mat); m.position.set(0, ST_TOP - 7.02, (PZ0 + PZ1) / 2); root.add(m);
  }
  L.pitRoom = { y: ST_TOP, door: new THREE.Vector3(0, ST_TOP, FRONT_Z), pit: new THREE.Vector3(0, ST_TOP, (PZ0 + PZ1) / 2), stairBottom: new THREE.Vector3(0, ST_BASE, ST_Z0) };
  const inPit = (p) => Math.abs(p.x) < PX && p.z < PZ0 && p.z > PZ1 && p.y < ST_TOP - 5;
  // touching the tree is the way on (my guess): for now it leads to the ending
  L.exitPoint = new THREE.Vector3(TX, ty + 0.5, TZ);   // (checked in L.update: the trunk is thick now)
  L.exitAlways = false;
  L.exitGlow = new THREE.MeshBasicMaterial();
  L.exitMaxOpacity = 0;
  L.start = new THREE.Vector3(0, hillHeight(0, 40), 40);
  L.startYaw = 0;                         // looking up the hill
  L.intro = []; L.exitText = []; L.hudText = ''; L.noMusic = true;
  L.wrap = () => {};
  L.placeMonsterFar = () => {};
  L.clampMonster = (p) => p;
  const E = 150;
  for (const [x0, z0, x1, z1] of [[-E, -E, E, -E + 1], [-E, E - 1, E, E], [-E, -E, -E + 1, E], [E - 1, -E, E, E]]) colliders.push(new THREE.Box3(new THREE.Vector3(x0, -10, z0), new THREE.Vector3(x1, 40, z1)));
  const _hc = new THREE.Vector3(), _hp7 = new THREE.Vector3();
  L.sun = smile;
  L.update = (dt, time) => {
    camera.getWorldPosition(_hc);
    sky.position.copy(_hc);
    smile.position.copy(_hc).addScaledVector(sunDir, 220);
    smile.lookAt(_hc);
    smile.rotateZ(Math.sin(time * 0.4) * 0.06);      // it rocks very slightly, like it's humming
    stepMimic(dt);
    camera.getWorldPosition(_hc);
    if (state === 'playing' && inPit(_hc)) {        // fell into the pit: black, then on
      L.stepExit = (t) => { fade.material.color.set(0x000000); };
      L.exitFadeAt = 0; L.exitHold = 3.2;
      finishLevel();
      return;
    }
    if (state !== 'playing') return;
    let at = Math.hypot(_hc.x - TX, _hc.z - TZ) < 1.35 && _hc.y < ty + 4;
    for (const h of hands) if (h.has && handWorld(h, _hp7).y < ty + 4 && Math.hypot(_hp7.x - TX, _hp7.z - TZ) < 1.05) at = true;
    if (at) finishLevel();
  };
  // THE MIMIC (Darren): a monkey that looks exactly like a player (a friend's collar colour in multiplayer, yours when
  // you're alone) and copies that player's every move about 5 s late, as if it were them, standing off to one side.
  // Get within 2.5 m of it, or wait 75 s, and it gives itself away: its face goes wrong, it screams and runs at you.
  // Each player has their own mimic (my guess). Caught: you start level 7 again (my guess).
  const DELAY = 5, REC = 1 / 20;
  const rec = [];                      // { t, x, y (height above ground), z, yaw, l, r } of whoever it copies
  let recT = 0, lt7 = 0, mim = null, mimOff = null, mimSrc = null, revealed = -1, mimSpeed = 6.5, mimStep = 0, mimPhase = 0;
  const _ms = new THREE.Vector3(), _mf7 = new THREE.Vector3(), _me = new THREE.Euler(), _mq = new THREE.Quaternion();
  const sourceNow = () => {            // the player it copies: a friend here with you if there is one, else you
    if (net) for (const r of net.remotes.values()) if (r.here) return r;
    return null;
  };
  const recordSource = (src) => {
    let hx, hy, hz, yaw, l = null, r = null;
    if (src) {
      const hp = src.av.head.position; hx = hp.x; hy = hp.y; hz = hp.z;
      yaw = _me.setFromQuaternion(src.av.head.quaternion, 'YXZ').y;
      if (src.hAbs[0]) l = src.av.hands[0].position.clone().sub(hp);
      if (src.hAbs[1]) r = src.av.hands[1].position.clone().sub(hp);
    } else {
      camera.getWorldPosition(_ms); hx = _ms.x; hy = _ms.y; hz = _ms.z;
      camera.getWorldQuaternion(_mq); yaw = _me.setFromQuaternion(_mq, 'YXZ').y;
      if (renderer.xr.isPresenting) {
        if (hands[0].has) l = handWorld(hands[0], new THREE.Vector3()).sub(_ms);
        if (hands[1].has) r = handWorld(hands[1], new THREE.Vector3()).sub(_ms);
      }
    }
    rec.push({ t: lt7, x: hx, y: hy - hillHeight(hx, hz), z: hz, yaw, l, r });
    while (rec.length && rec[0].t < lt7 - DELAY - 1) rec.shift();
  };
  const makeMimic = (src) => {
    const av = makeAvatar(src ? src.index : 0);
    for (const m of [av.head, av.body, ...av.hands, ...av.arms]) m.visible = true;
    av.setMood(MOOD_OF.hill);
    // the face it shows once it gives itself away: black holes for eyes and a long dark mouth
    av.badFace = canvasTex(256, (g, sz) => {
      g.drawImage(monkeyFaces[MOOD_OF.hill].image, 0, 0);
      g.fillStyle = '#000';
      for (const x of [86, 170]) { g.beginPath(); g.ellipse(x, 96, 24, 34, 0, 0, 7); g.fill(); }
      g.beginPath(); g.ellipse(128, 190, 40, 46, 0, 0, 7); g.fill();
      g.fillStyle = '#a00'; for (const x of [86, 170]) { g.beginPath(); g.arc(x, 104, 5, 0, 7); g.fill(); }
    }, false);
    return av;
  };
  const posePart = (av, hx, hy, hz, yaw, l, r) => {
    av.head.position.set(hx, hy, hz);
    av.head.rotation.set(0, yaw, 0);
    av.body.position.copy(av.head.position); av.body.rotation.set(0, yaw, 0);
    [l, r].forEach((o, i) => {
      const m = av.hands[i];
      if (o) m.position.set(hx + o.x, hy + o.y, hz + o.z);
      else m.position.set(i ? 0.26 : -0.26, -0.47, -0.16).applyEuler(av.body.rotation).add(av.body.position);
    });
    av.reach(0); av.reach(1);
  };
  const stepMimic = (dt) => {
    lt7 += dt;
    if (state !== 'playing') return;
    const src = sourceNow();
    if (src !== mimSrc && !mim) mimSrc = src;
    recT -= dt;
    if (recT <= 0) { recT = REC; recordSource(mimSrc); }
    camera.getWorldPosition(_hc);
    if (!mim) {
      if (lt7 < 2) return;
      mim = makeMimic(mimSrc); L.mimic = mim;
      const a = rand() * Math.PI * 2;
      mimOff = new THREE.Vector3(Math.cos(a) * 9, 0, Math.sin(a) * 9);   // it stands 9 m away from whoever it copies
    }
    if (revealed < 0) {
      // play back the recording from DELAY seconds ago
      let k = rec.length - 1;
      while (k > 0 && rec[k].t > lt7 - DELAY) k--;
      const f = rec[Math.max(0, k)];
      if (!f) return;
      const mx = f.x + mimOff.x, mz = f.z + mimOff.z;
      posePart(mim, mx, hillHeight(mx, mz) + f.y, mz, f.yaw, f.l, f.r);
      const d = Math.hypot(_hc.x - mx, _hc.z - mz);
      if (d < 2.5 || lt7 > 75) {          // it gives itself away
        revealed = lt7;
        const faceMesh = mim.head.children[1];
        faceMesh.material.map = mim.badFace; faceMesh.material.needsUpdate = true;
        mim.setMood = () => {};
        sfx.screamClip(mim.head.position);
        for (const h of hands) haptic(h, 0.8, 400);
      }
      return;
    }
    // chase: knuckle-running straight at you, head twitching
    const hp = mim.head.position;
    _mf7.set(_hc.x - hp.x, 0, _hc.z - hp.z);
    const dist = _mf7.length(); _mf7.divideScalar(dist || 1);
    if (lt7 - revealed < 0.8) {               // a moment frozen, turned to stare at you
      const yaw0 = Math.atan2(-_mf7.x, -_mf7.z);
      mim.head.rotation.set(0, yaw0, 0); mim.body.rotation.set(0, yaw0, 0);
      return;
    }
    mimSpeed = Math.min(9, 6.5 + (lt7 - revealed) * 0.08);
    const st = Math.min(dist, mimSpeed * dt);
    hp.x += _mf7.x * st; hp.z += _mf7.z * st;
    mimPhase += dt * mimSpeed * 2.4;
    hp.y = hillHeight(hp.x, hp.z) + 0.55 + Math.abs(Math.sin(mimPhase)) * 0.08;
    const yaw = Math.atan2(-_mf7.x, -_mf7.z);
    mim.head.rotation.set(0, yaw, Math.sin(lt7 * 23) * 0.2);
    mim.body.position.copy(hp); mim.body.rotation.set(0.25, yaw, 0);
    _ms.set(-_mf7.z, 0, _mf7.x);
    mim.hands.forEach((hnd, i) => {
      const ph = mimPhase + i * Math.PI, sd = i ? 1 : -1;
      const fx = hp.x + _ms.x * 0.24 * sd + _mf7.x * Math.sin(ph) * 0.32, fz = hp.z + _ms.z * 0.24 * sd + _mf7.z * Math.sin(ph) * 0.32;
      hnd.position.set(fx, hillHeight(fx, fz) + 0.06 + Math.max(0, Math.cos(ph)) * 0.18, fz);
    });
    mim.reach(0); mim.reach(1);
    mimStep -= dt;
    if (mimStep <= 0) { mimStep = 0.3; if (dist < 25) sfx.step(hp); }
    if (dist < 0.75 && Math.abs(_hc.y - hp.y) < 1.5) {
      L.monster = { group: mim.head, scareY: 0 };     // for the catch scene only
      caught();
    }
  };
  L.caughtNext = 'hill';
  L.onCaught = () => { sfx.screamClip(); };
  L.stepCaught = (t) => {
    if (mim) {
      camera.getWorldDirection(_mf7);
      mim.head.rotation.set(0, Math.atan2(_mf7.x, _mf7.z), Math.sin(t * 9) * 0.25);
      mim.body.position.copy(mim.head.position); mim.body.rotation.set(0, mim.head.rotation.y, 0);
    }
    fade.material.color.set(0x000000);
    fade.material.opacity = clamp((t - 1.2) / 0.5, 0, 1);
  };
  L.dispose = () => { if (mim) mim.remove(); L.monster = null; };
  L.env = () => {
    scene.background = new THREE.Color(0xa9c3e6);
    scene.fog = new THREE.Fog(0xc9d8ec, 110, 290);
    hemi.color.set(0xf2f8ff); hemi.groundColor.set(0x7a9a3a);
    L.hemiBase = 1.6;
    sun.color.set(0xfff3d8); sun.intensity = 2.0; sun.castShadow = false;
    L.sunOffset = [-20, 30, -25];
    renderer.toneMapping = THREE.NoToneMapping;
  };
  L.next = 'party';                // the pit (and the tree) lead to level 8
  buildRoot = scene;
  return L;
}

// ================================================================ LEVEL 8: THE PARTY (my own design; Darren: "surprise me")
// You drop out of level 7's pit into an enormous, empty children's birthday party: a long pink-striped hall under
// buzzing ceiling lights, a pink-and-cream checker floor, hundreds of folding chairs in rows facing a little stage,
// paper bunting, and balloons with smiley faces. On the stage, under a "happy birthday again" banner, a giant cake
// with 8 lit candles. A music box plays Happy Birthday (public domain), and every time round it gets slower and
// flatter. "make a wish" types itself on your screen.
// The rules: any chair you aren't looking at turns to face you (look back and they all have), and the smiley
// balloons drift after you at head height. Get right up to the cake and the candles blow out one by one. Blackout:
// only the balloons' faces are left, they pop one by one in the dark, something laughs, and it's over (-> the end).
function mergeGeos(parts) {          // [geometry, matrix] pairs -> one non-indexed geometry (positions + normals)
  const pos = [], nrm = [], uv = [];
  const withUv = parts.every(([g0]) => g0.attributes.uv);   // keep UVs when every part has them
  for (const [g0, m] of parts) {
    const g = (g0.index ? g0.toNonIndexed() : g0.clone()).applyMatrix4(m);
    pos.push(...g.attributes.position.array); nrm.push(...g.attributes.normal.array);
    if (withUv) uv.push(...g.attributes.uv.array);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  if (withUv) out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return out;
}
function buildPartyLevel() {
  const root = new THREE.Group();
  buildRoot = root;
  const L = { name: 'party', root, monster: null, uniques: [], uniqueBoxes: [], memories: [], tvColour: true };
  const HW = 8, Z0 = 6, Z1 = -32, H = 4;   // Darren 2026-12-20: smaller room, lower ceiling
  L.groundAt = () => 0;
  // floor: Darren's confetti carpet (black with bright streamers and shapes), tiled every 1.6 m
  const confetti = photo('party_confetti.jpg');
  confetti.repeat.set(HW * 2 / 1.6, (Z0 - Z1) / 1.6);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(HW * 2, Z0 - Z1), new THREE.MeshLambertMaterial({ map: confetti }));
  floor.rotation.x = -Math.PI / 2; floor.position.z = (Z0 + Z1) / 2; root.add(floor);
  // DREAMCORE (Darren 2026-12-20 "remake level 8 into a more dreamcore themed level"): the party room has come apart.
  // No ceiling, just a soft pink-to-baby-blue sky with big clouds; the red walls stand in broken pieces with empty
  // doorframes between them; past the confetti carpet a still, glassy water floor runs off into pink haze; chairs and
  // lit doors float in the air; dust motes drift. The cake, balloons, music box and the blackout ending are unchanged.
  floor.position.y = 0.012;
  const dream = [];                                     // everything that glows or shows the sky; hidden in the blackout
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 vP; void main(){ float h = clamp(vP.y, -0.2, 1.0); vec3 low = vec3(1.0, 0.80, 0.88), mid = vec3(0.98, 0.86, 0.95), top = vec3(0.62, 0.80, 1.0);' +
      ' vec3 c = h < 0.25 ? mix(low, mid, max(h, 0.0) / 0.25) : mix(mid, top, (h - 0.25) / 0.75); gl_FragColor = vec4(c, 1.0); }',
  }));
  skyDome.renderOrder = -10; skyDome.position.set(0, 0, (Z0 + Z1) / 2); root.add(skyDome); dream.push(skyDome);
  // big soft clouds all round (Darren's cloud cut-outs from level 4)
  const clouds = new THREE.Group(); root.add(clouds); dream.push(clouds);
  const cloudPics = [['plain_cloud1.png', 586 / 280], ['plain_cloud2.png', 566 / 372], ['plain_cloud3.png', 380 / 146], ['plain_cloud4.png', 566 / 264]].map(([n, a]) => {
    const t = photo(n); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return [t, a]; });
  for (let i = 0; i < 22; i++) {
    const [t, asp] = cloudPics[i % 4];
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, fog: false, depthWrite: false, transparent: true, opacity: 0.95 }));
    const ang = i / 22 * Math.PI * 2 + rand() * 0.2, dist = 90 + rand() * 90, w = 30 + rand() * 30;
    sp.scale.set(w, w / asp, 1); sp.position.set(Math.cos(ang) * dist, 14 + rand() * 40, (Z0 + Z1) / 2 + Math.sin(ang) * dist);
    clouds.add(sp);
  }
  // glassy water floor out to the haze: a pale mirror of the sky with slow ripples
  const skyEnv = canvasTexWH(256, 128, (g, w0, h0) => {
    const gr = g.createLinearGradient(0, 0, 0, h0);
    gr.addColorStop(0, '#9ecbff'); gr.addColorStop(0.45, '#fbe0f2'); gr.addColorStop(0.5, '#ffd0e0'); gr.addColorStop(1, '#f6c6d8');
    g.fillStyle = gr; g.fillRect(0, 0, w0, h0);
    for (let i = 0; i < 18; i++) { g.fillStyle = 'rgba(255,255,255,0.7)'; g.beginPath(); g.ellipse(Math.random() * w0, 15 + Math.random() * 35, 12 + Math.random() * 16, 4 + Math.random() * 4, 0, 0, 7); g.fill(); }
  }, false);
  skyEnv.mapping = THREE.EquirectangularReflectionMapping;
  const ripple = canvasTex(256, (g, sz) => {
    g.fillStyle = '#e9dcef'; g.fillRect(0, 0, sz, sz);
    for (let i = 0; i < 60; i++) { g.strokeStyle = `rgba(255,255,255,${0.1 + Math.random() * 0.25})`; g.lineWidth = 1 + Math.random() * 2;
      const x = Math.random() * sz, y = Math.random() * sz, r = 8 + Math.random() * 40; g.beginPath(); g.ellipse(x, y, r, r * 0.4, 0, 0, 7); g.stroke(); }
  });
  ripple.repeat.set(40, 40);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), new THREE.MeshPhongMaterial({ map: ripple, envMap: skyEnv, combine: THREE.MixOperation, reflectivity: 0.75, shininess: 120, specular: 0xffffff }));
  water.rotation.x = -Math.PI / 2; water.position.set(0, 0.004, (Z0 + Z1) / 2); root.add(water); dream.push(water);
  // the red striped walls (Darren 2026-12-20), now freestanding broken pieces with empty doorframes in the gaps
  const paper = canvasTex(256, (g, sz) => {
    g.fillStyle = '#b3121f'; g.fillRect(0, 0, sz, sz);
    for (let x = 0; x < sz; x += 32) { g.fillStyle = '#c81e2c'; g.fillRect(x, 0, 14, sz); g.fillStyle = 'rgba(255,200,200,0.18)'; g.fillRect(x + 15, 0, 2, sz); }
    for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(110,70,60,${Math.random() * 0.05})`; g.fillRect(Math.random() * sz, Math.random() * sz, 3, 3); }
  });
  const dado = new THREE.MeshLambertMaterial({ color: 0xf6ecd9 });
  const frameMat = new THREE.MeshLambertMaterial({ color: 0xfbf6ee });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xfff6dc, fog: false, side: THREE.DoubleSide });
  const T2 = 0.12;
  const wallPiece = (x, z, len, h, alongX) => {
    const t = paper.clone(); t.needsUpdate = true; t.repeat.set(len / 2, h / 2);
    const m = new THREE.Mesh(new THREE.BoxGeometry(alongX ? len : T2, h, alongX ? T2 : len), new THREE.MeshLambertMaterial({ map: t }));
    m.position.set(x, h / 2, z); root.add(m);
    const d = new THREE.Mesh(new THREE.BoxGeometry(alongX ? len : T2 + 0.03, 0.9, alongX ? T2 + 0.03 : len), dado); d.position.set(x, 0.45, z); root.add(d);
    colliders.push(new THREE.Box3().setFromObject(m));
  };
  const doorframe = (x, z, alongX, lit, y = 0, ry = null) => {   // an empty white doorframe; lit ones glow inside
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry !== null ? ry : (alongX ? 0 : Math.PI / 2); root.add(g);
    for (const sx of [-0.55, 0.55]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.2, 0.16), frameMat); p.position.set(sx, 1.1, 0); g.add(p); }
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.1, 0.16), frameMat); top.position.y = 2.25; g.add(top);
    if (lit) { const l = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 2.2), glowMat); l.position.y = 1.1; g.add(l); dream.push(l); }
    return g;
  };
  // pieces along each side (with gaps), and across the back; heights jagged like they've been snapped off
  for (const sx of [-1, 1]) {
    let z = Z1, k = 0;
    while (z < Z0 - 0.5) {
      const len = Math.min(Z0 - z, 3 + rand() * 4);
      wallPiece(sx * HW, z + len / 2, len, 1.6 + rand() * (H - 1.2), false);
      z += len;
      if (z < Z0 - 2) { doorframe(sx * HW, z + 1.1, false, k++ % 2 === 0); z += 2.2; }
    }
  }
  for (const [x0, x1] of [[-HW, -3.2], [-1.1, 2.8], [5, HW]]) wallPiece((x0 + x1) / 2, Z0, x1 - x0, 1.8 + rand() * 2.4, true);
  doorframe(-2.15, Z0, true, true); doorframe(3.9, Z0, true, false);
  // lit doors floating out over the water, leading nowhere
  for (let i = 0; i < 9; i++) {
    const ang = i / 9 * Math.PI * 2 + 0.3, dist = 28 + rand() * 30;
    const g = doorframe(Math.cos(ang) * dist, (Z0 + Z1) / 2 + Math.sin(ang) * dist, true, true, i % 3 === 0 ? 0 : 1.5 + rand() * 7, Math.PI / 2 - ang);
    g.scale.setScalar(1.4 + rand());
  }
  // floor colliders: the room and the water floor around it, invisible edge far out in the haze
  colliders.push(new THREE.Box3(new THREE.Vector3(-70, -1, -100), new THREE.Vector3(70, 0, 60)));
  for (const [x0, z0, x1, z1] of [[-71, -101, -70, 61], [70, -101, 71, 61], [-71, -101, 71, -100], [-71, 60, 71, 61]])
    colliders.push(new THREE.Box3(new THREE.Vector3(x0, -1, z0), new THREE.Vector3(x1, 40, z1)));
  // drifting dust motes
  const moteN = 400, moteGeo = new THREE.BufferGeometry(), moteP = new Float32Array(moteN * 3);
  for (let i = 0; i < moteN; i++) { moteP[i * 3] = (rand() - 0.5) * 40; moteP[i * 3 + 1] = rand() * 6; moteP[i * 3 + 2] = (Z0 + Z1) / 2 + (rand() - 0.5) * 50; }
  moteGeo.setAttribute('position', new THREE.BufferAttribute(moteP, 3));
  const motes = new THREE.Points(moteGeo, new THREE.PointsMaterial({ color: 0xfff8f0, size: 0.05, transparent: true, opacity: 0.8, depthWrite: false }));
  root.add(motes); dream.push(motes);
  // the stage: low platform, red folded curtains, a banner
  const SZ = Z1 + 7;
  const stage = new THREE.Mesh(new THREE.BoxGeometry(HW * 2, 0.35, SZ - Z1), new THREE.MeshLambertMaterial({ color: 0x8a5a3c }));
  stage.position.set(0, 0.175, (SZ + Z1) / 2); root.add(stage);
  colliders.push(new THREE.Box3(new THREE.Vector3(-HW, 0, Z1), new THREE.Vector3(HW, 0.35, SZ)));
  const folds = canvasTex(256, (g, sz) => {
    const gr = g.createLinearGradient(0, 0, sz, 0);
    for (let i = 0; i <= 8; i++) gr.addColorStop(i / 8, i % 2 ? '#5e0a14' : '#a3192b');
    g.fillStyle = gr; g.fillRect(0, 0, sz, sz);
  });
  folds.repeat.set(10, 1);
  const curtain = new THREE.Mesh(new THREE.PlaneGeometry(HW * 2, H), new THREE.MeshLambertMaterial({ map: folds, side: THREE.DoubleSide }));
  curtain.position.set(0, H / 2, Z1 + 0.05); root.add(curtain);
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(7, 1.0), new THREE.MeshLambertMaterial({ map: canvasTexWH(1024, 148, (g, w0, h0) => {
    g.fillStyle = '#fff4c9'; g.fillRect(0, 0, w0, h0);
    g.font = 'bold 80px "Comic Sans MS", "Chalkboard SE", cursive'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const sz = h0;
    const word = 'happy birthday again';
    let total = 0; for (const ch of word) total += g.measureText(ch).width + 2;
    let x = (w0 - total) / 2;
    const cols = ['#e8467c', '#3fa7e0', '#f2b134', '#57b85a', '#a05fd6'];
    for (let i = 0; i < word.length; i++) { g.fillStyle = cols[i % cols.length]; const w = g.measureText(word[i]).width; g.save(); g.translate(x + w / 2, sz / 2 + Math.sin(i) * 8); g.rotate((Math.random() - 0.5) * 0.3); g.fillText(word[i], 0, 0); g.restore(); x += w + 2; }
  }, false) }));
  banner.position.set(0, H - 1.05, Z1 + 0.1); root.add(banner);
  // paper bunting zig-zagging across the hall
  const flagGeo = new THREE.BufferGeometry(); flagGeo.setAttribute('position', new THREE.Float32BufferAttribute([-0.22, 0, 0, 0.22, 0, 0, 0, -0.42, 0], 3)); flagGeo.computeVertexNormals();
  const flags = new THREE.InstancedMesh(flagGeo, new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), 5 * 40);
  { const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(); let k = 0;
    const fc = [0xf4a3c0, 0xa8d8f0, 0xfbe39a, 0xb9e7b0, 0xd5b8f2];
    for (let r = 0; r < 5; r++) {
      const z = Z0 - 5 - r * 6;
      for (let i = 0; i < 40; i++) {
        const u = i / 39, x = -HW + u * HW * 2, y = H - 0.3 - Math.sin(u * Math.PI) * 0.7;
        q.setFromEuler(new THREE.Euler(0, (r % 2) * 0.2, 0));
        flags.setMatrixAt(k, m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1)));
        flags.setColorAt(k++, c.set(fc[(i + r) % fc.length]));
      }
    }
  }
  root.add(flags);
  // the folding chairs (Darren 2026-12-20: like his picture): grey painted steel-tube frame with a grey padded fabric
  // seat and backrest, as two instanced meshes (frame and padding) that share each chair's matrix. Sitter faces -z.
  // (Darren 2026-12-20 "add a metal texture"): brushed grey steel with fine lengthwise grain, scratches and worn
  // shiny patches, plus a painted-on reflection of the room (red walls, bright ceiling lights) so the tubes gleam
  const steelTex = canvasTex(256, (g, sz) => {
    g.fillStyle = '#9ea2a8'; g.fillRect(0, 0, sz, sz);
    for (let i = 0; i < 700; i++) { const v = 110 + Math.random() * 110 | 0; g.fillStyle = `rgba(${v},${v + 2},${v + 6},${0.15 + Math.random() * 0.25})`; g.fillRect(Math.random() * sz, 0, 1, sz); }   // grain along the tube
    for (let i = 0; i < 80; i++) { g.strokeStyle = `rgba(${Math.random() < 0.5 ? '235,238,242' : '55,57,60'},${0.25 + Math.random() * 0.35})`; g.lineWidth = 0.6;
      const x = Math.random() * sz, y = Math.random() * sz; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 14, y + (Math.random() - 0.5) * 40); g.stroke(); }   // scratches
    for (let i = 0; i < 6; i++) { const x = Math.random() * sz, y = Math.random() * sz, r = 10 + Math.random() * 25; const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(225,228,232,0.35)'); gr.addColorStop(1, 'rgba(225,228,232,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }   // rubbed-shiny spots
    for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(110,62,35,${0.15 + Math.random() * 0.25})`; g.beginPath(); g.arc(Math.random() * sz, Math.random() * sz, 0.5 + Math.random() * 1.5, 0, 7); g.fill(); }   // rust specks
  });
  const steelEnv = canvasTexWH(256, 128, (g, w0, h0) => {
    const gr = g.createLinearGradient(0, 0, 0, h0);
    gr.addColorStop(0, '#d8cfc8'); gr.addColorStop(0.35, '#8a2a2e'); gr.addColorStop(0.5, '#5a1418'); gr.addColorStop(0.55, '#1a1418'); gr.addColorStop(1, '#0c0a0c');
    g.fillStyle = gr; g.fillRect(0, 0, w0, h0);
    g.fillStyle = '#fffdf4'; for (let x = 0; x < w0; x += 32) g.fillRect(x + 8, 6, 14, 16);   // ceiling lights
  }, false);
  steelEnv.mapping = THREE.EquirectangularReflectionMapping;
  const fabricTex = canvasTex(128, (g, sz) => {         // grey woven upholstery: fine crossing threads, a little fuzz
    g.fillStyle = '#8e9093'; g.fillRect(0, 0, sz, sz);
    for (let y = 0; y < sz; y += 2) { g.fillStyle = `rgba(255,255,255,${0.04 + Math.random() * 0.05})`; g.fillRect(0, y, sz, 1); }
    for (let x = 0; x < sz; x += 2) { g.fillStyle = `rgba(0,0,0,${0.04 + Math.random() * 0.05})`; g.fillRect(x, 0, 1, sz); }
    for (let i = 0; i < 1500; i++) { const v = Math.random() < 0.5 ? 0 : 255; g.fillStyle = `rgba(${v},${v},${v},${Math.random() * 0.08})`; g.fillRect(Math.random() * sz, Math.random() * sz, 1, 1); }
  });
  fabricTex.repeat.set(6, 6);
  const { frameGeo, woodGeo } = (() => {
    const up = new THREE.Vector3(0, 1, 0);
    const tube = (a, b, r = 0.012) => {                 // steel tube from a to b
      const d = new THREE.Vector3().subVectors(b, a), len = d.length();
      const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(up, d.normalize()), new THREE.Vector3(1, 1, 1));
      return [new THREE.CylinderGeometry(r, r, len, 10, 1, true), m];
    };
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const f = [];
    for (const sx of [-1, 1]) {
      const x = sx * 0.215;
      // the long tube: from the floor at the front, up past the seat, to the top of the backrest
      f.push(tube(V(x, 0, -0.22), V(x, 0.45, 0.1)));
      f.push(tube(V(x, 0.45, 0.1), V(x, 0.9, 0.2)));
      f.push([new THREE.SphereGeometry(0.012, 8, 6), new THREE.Matrix4().makeTranslation(x, 0.45, 0.1)]);
      // the rear leg: from under the seat out to the floor behind
      f.push(tube(V(x * 0.93, 0.42, -0.12), V(x * 0.93, 0, 0.3)));
      f.push(tube(V(x * 0.93, 0.42, -0.12), V(x * 0.93, 0.42, -0.2), 0.01));   // seat hinge bracket
      f.push([new THREE.CylinderGeometry(0.015, 0.015, 0.02, 10), new THREE.Matrix4().makeTranslation(x, 0.01, -0.22)]);   // plastic feet
      f.push([new THREE.CylinderGeometry(0.015, 0.015, 0.02, 10), new THREE.Matrix4().makeTranslation(x * 0.93, 0.01, 0.3)]);
      f.push([new THREE.SphereGeometry(0.012, 8, 6), new THREE.Matrix4().makeTranslation(x, 0.9, 0.2)]);                 // tube end caps
    }
    f.push(tube(V(-0.215, 0.1, -0.175), V(0.215, 0.1, -0.175), 0.009));          // front cross brace
    f.push(tube(V(-0.2, 0.09, 0.235), V(0.2, 0.09, 0.235), 0.009));              // rear cross brace
    f.push(tube(V(-0.2, 0.42, -0.12), V(0.2, 0.42, -0.12), 0.009));              // under-seat bar
    // padded seat cushion and padded, slightly curved backrest
    const pad = (w, d, t, rr) => {
      const sh = new THREE.Shape();
      sh.moveTo(-w / 2 + rr, -d / 2); sh.lineTo(w / 2 - rr, -d / 2); sh.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + rr); sh.lineTo(w / 2, d / 2 - rr);
      sh.quadraticCurveTo(w / 2, d / 2, w / 2 - rr, d / 2); sh.lineTo(-w / 2 + rr, d / 2); sh.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - rr); sh.lineTo(-w / 2, -d / 2 + rr); sh.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + rr, -d / 2);
      const geo = new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.014, bevelSegments: 3, curveSegments: 5 });
      const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / w + 0.5, uv.getY(i) / d + 0.5);
      return geo;
    };
    const seat = pad(0.42, 0.4, 0.02, 0.06);
    const back = pad(0.43, 0.2, 0.012, 0.05);
    { const p = back.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setZ(i, p.getZ(i) - x * x * 0.35); } back.computeVertexNormals(); }
    const wood = [
      [seat, new THREE.Matrix4().makeRotationX(-Math.PI / 2).premultiply(new THREE.Matrix4().makeTranslation(0, 0.445, -0.02))],
      [back, new THREE.Matrix4().makeRotationX(Math.PI - 0.22).premultiply(new THREE.Matrix4().makeTranslation(0, 0.78, 0.195))],
    ];
    return { frameGeo: mergeGeos(f), woodGeo: mergeGeos(wood) };
  })();
  const chairPos = [];
  for (let r = 0; r < 6; r++) for (const x of [-5.5, -3.8, -2.1, 2.1, 3.8, 5.5]) chairPos.push(new THREE.Vector3(x + (rand() - 0.5) * 0.3, 0, -6 - r * 2.4 + (rand() - 0.5) * 0.3));
  const floorChairs = chairPos.length;
  for (let i = 0; i < 18; i++) chairPos.push(new THREE.Vector3((rand() - 0.5) * 50, 1.2 + rand() * 6, (Z0 + Z1) / 2 + (rand() - 0.5) * 60));   // floating chairs
  const chairBaseY = chairPos.map((p) => p.y);
  const chairs = new THREE.InstancedMesh(frameGeo, new THREE.MeshPhongMaterial({ map: steelTex, specular: 0xd8dce2, shininess: 90, envMap: steelEnv, combine: THREE.MixOperation, reflectivity: 0.35 }), chairPos.length);
  const chairWood = new THREE.InstancedMesh(woodGeo, new THREE.MeshLambertMaterial({ map: fabricTex }), chairPos.length);
  const chairYaw = chairPos.map(() => (rand() - 0.5) * 0.12);
  const _cm = new THREE.Matrix4(), _cq = new THREE.Quaternion(), _one = new THREE.Vector3(1, 1, 1), _yAx = new THREE.Vector3(0, 1, 0);
  const setChair = (i) => { _cm.compose(chairPos[i], _cq.setFromAxisAngle(_yAx, chairYaw[i]), _one); chairs.setMatrixAt(i, _cm); chairWood.setMatrixAt(i, _cm); };
  chairPos.forEach((p, i) => { setChair(i); if (i < floorChairs) colliders.push(new THREE.Box3(new THREE.Vector3(p.x - 0.25, 0, p.z - 0.25), new THREE.Vector3(p.x + 0.25, 0.48, p.z + 0.25))); });
  root.add(chairs, chairWood);
  // the cake: three pink tiers with cream piping and 8 candles
  const CAKE = new THREE.Vector3(0, 0.35, Z1 + 3.5);
  const cake = new THREE.Group(); cake.position.copy(CAKE); root.add(cake);
  const pink = new THREE.MeshLambertMaterial({ color: 0xf7a8c4 }), cream = new THREE.MeshLambertMaterial({ color: 0xfff6e6 });
  let cy = 0;
  for (const [r, h] of [[1.5, 0.55], [1.1, 0.5], [0.72, 0.45]]) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 32), pink); t.position.y = cy + h / 2; cake.add(t);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.06, 6, 40), cream); rim.rotation.x = Math.PI / 2; rim.position.y = cy + h; cake.add(rim);
    cy += h;
  }
  colliders.push(new THREE.Box3(new THREE.Vector3(CAKE.x - 1.5, 0, CAKE.z - 1.5), new THREE.Vector3(CAKE.x + 1.5, CAKE.y + cy, CAKE.z + 1.5)));
  const flameTex = canvasTex(64, (g, sz) => {
    const gr = g.createRadialGradient(sz / 2, sz * 0.6, 1, sz / 2, sz * 0.6, sz / 2);
    gr.addColorStop(0, 'rgba(255,255,230,1)'); gr.addColorStop(0.35, 'rgba(255,200,80,0.9)'); gr.addColorStop(1, 'rgba(255,120,20,0)');
    g.fillStyle = gr; g.fillRect(0, 0, sz, sz);
  }, false);
  const candles = [];
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2, x = Math.cos(a) * 0.48, z = Math.sin(a) * 0.48;
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.42, 8), new THREE.MeshLambertMaterial({ color: [0xa8d8f0, 0xfbe39a, 0xb9e7b0, 0xd5b8f2][i % 4] }));
    c.position.set(x, cy + 0.21, z); cake.add(c);
    const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    f.scale.set(0.14, 0.26, 1); f.position.set(x, cy + 0.53, z); cake.add(f);
    candles.push(f);
  }
  const candleLight = new THREE.PointLight(0xffb060, 4, 9, 1.6); candleLight.position.set(0, cy + 1, 0); cake.add(candleLight);
  // smiley balloons: 16 up by the ceiling and 12 that drift after you at head height
  const faceTex = canvasTex(128, (g, sz) => {
    g.clearRect(0, 0, sz, sz); g.fillStyle = '#1a1014';
    g.beginPath(); g.ellipse(44, 52, 7, 11, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(84, 52, 7, 11, 0, 0, 7); g.fill();
    g.lineWidth = 6; g.lineCap = 'round'; g.strokeStyle = '#1a1014'; g.beginPath(); g.arc(64, 70, 30, 0.2, Math.PI - 0.2); g.stroke();
  }, false);
  const faceMat = new THREE.MeshBasicMaterial({ map: faceTex, transparent: true, depthWrite: false, fog: false });
  // in the blackout the same smiles glow, pale and soft, hanging in the dark
  const glowTex = canvasTex(128, (g, sz) => {
    g.clearRect(0, 0, sz, sz); g.shadowColor = 'rgba(255,240,240,0.9)'; g.shadowBlur = 10; g.fillStyle = '#fff4f4';
    g.beginPath(); g.ellipse(44, 52, 7, 11, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(84, 52, 7, 11, 0, 0, 7); g.fill();
    g.lineWidth = 6; g.lineCap = 'round'; g.strokeStyle = '#fff4f4'; g.beginPath(); g.arc(64, 70, 30, 0.2, Math.PI - 0.2); g.stroke();
  }, false);
  // Darren 2026-12-20: the balloons are his picture of a yellow smiley foil balloon (cut-out PNG), turned to face you
  const balloonTex = photo('party_balloon.png'); balloonTex.wrapS = balloonTex.wrapT = THREE.ClampToEdgeWrapping;
  const balloonGeo = new THREE.PlaneGeometry(0.75, 0.75 * 220 / 189);
  const balloonMat = new THREE.MeshLambertMaterial({ map: balloonTex, transparent: true, alphaTest: 0.1, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: balloonTex, emissiveIntensity: 0.15 });
  const strGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -0.46, 0), new THREE.Vector3(0.03, -1.0, 0), new THREE.Vector3(-0.02, -1.6, 0)]);
  const strMat = new THREE.LineBasicMaterial({ color: 0xeeeeee });
  const balloons = [];
  for (let i = 0; i < 20; i++) {
    const follow = i < 8;
    const g = new THREE.Group();
    const body = new THREE.Mesh(balloonGeo, balloonMat);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.6), faceMat); face.position.z = 0.01; face.position.y = 0.03; face.visible = false;   // only the glowing smile, in the blackout
    g.add(body, face, new THREE.Line(strGeo, strMat));
    const x = (rand() - 0.5) * HW * 1.8, z = Z0 - 4 - rand() * (Z0 - SZ - 6);
    g.position.set(x, follow ? 1.3 : H - 0.6 - rand() * 0.6, z);
    root.add(g);
    balloons.push({ g, body, face, follow, ph: rand() * 6, off: new THREE.Vector3((rand() - 0.5) * 8, 0, (rand() - 0.5) * 8), alive: true });
  }
  // the warped music box: Happy Birthday (public domain), slower and flatter each time round
  const SONG = [[-5, .75], [-5, .25], [-3, 1], [-5, 1], [0, 1], [-1, 2], [-5, .75], [-5, .25], [-3, 1], [-5, 1], [2, 1], [0, 2],
                [-5, .75], [-5, .25], [7, 1], [4, 1], [0, 1], [-1, 1], [-3, 2], [5, .75], [5, .25], [4, 1], [0, 1], [2, 1], [0, 3]];
  let songI = 0, songT = 2.5, loopN = 0;
  // the typed message
  const MSG = 'make a wish';
  let tt = -1.5, shown = -1, typed = false;
  // state
  let lt8 = 0, wishAt = -1, outAt = -1, nextCreak = 0;
  const _h8 = new THREE.Vector3(), _f8 = new THREE.Vector3(), _d8 = new THREE.Vector3();
  L.chairsFacing = () => chairYaw.filter((y, i) => Math.abs(y) > 0.5).length;
  L.cake = CAKE;
  L.update = (dt, time) => {
    lt8 += dt;
    // dream drift: ripples, motes, floating chairs bobbing
    ripple.offset.set(time * 0.004, time * 0.0025);
    { const a = moteGeo.attributes.position; for (let i = 0; i < moteN; i++) { let y = a.getY(i) + dt * 0.08; if (y > 6) y = 0; a.setY(i, y); a.setX(i, a.getX(i) + Math.sin(time * 0.3 + i) * dt * 0.05); } a.needsUpdate = true; }
    for (let i = floorChairs; i < chairPos.length; i++) { chairPos[i].y = chairBaseY[i] + Math.sin(time * 0.4 + i) * 0.35; setChair(i); }
    chairs.instanceMatrix.needsUpdate = true; chairWood.instanceMatrix.needsUpdate = true;
    camera.getWorldPosition(_h8); camera.getWorldDirection(_f8);
    // typing
    if (!typed) {
      tt += dt;
      if (tt >= 0) {
        const typeEnd = MSG.length * 0.16, holdEnd = typeEnd + 2.2, backEnd = holdEnd + MSG.length * 0.09 + 0.6;
        let n;
        if (tt < typeEnd) n = Math.min(MSG.length, Math.floor(tt / 0.16 + Math.sin(tt * 37) * 0.3) + 1);
        else if (tt < holdEnd) n = MSG.length; else n = Math.max(0, MSG.length - Math.floor((tt - holdEnd) / 0.09));
        const cursor = Math.floor(tt * 2.2) % 2 === 0 || tt < typeEnd || (tt > holdEnd && n > 0);
        const key = n * 2 + (cursor ? 1 : 0);
        typer.visible = true;
        if (key !== shown) { shown = key; drawTyped(MSG.slice(0, Math.max(0, n)), cursor, MSG); if (tt < typeEnd || tt > holdEnd) sfx.tap(0.3); }
        if (tt > backEnd) { typed = true; typer.visible = false; }
      }
    }
    // the music box, until the candles go out
    if (wishAt < 0) {
      songT -= dt;
      if (songT <= 0) {
        const [semi, beats] = SONG[songI];
        const flat = loopN * 0.35 + Math.sin(lt8 * 0.7) * 0.15;              // drifting flatter and wobbling
        sfx.boxNote(semi - flat, CAKE, 0.55);
        songT += beats * (0.5 + loopN * 0.07);
        songI++; if (songI >= SONG.length) { songI = 0; loopN++; songT += 1.5; }
      }
    }
    // chairs: any chair you're not looking at turns to face you
    if (outAt < 0 && lt8 > 3) {
      let changed = false, turnedNow = -1;
      for (let i = 0; i < chairPos.length; i++) {
        const p = chairPos[i];
        _d8.set(p.x - _h8.x, 0.5 - _h8.y, p.z - _h8.z);
        const dist = _d8.length();
        if (dist < 0.01) continue;
        const seen = _d8.dot(_f8) / dist > 0.42;
        if (seen) continue;
        const want = Math.atan2(-(_h8.x - p.x), -(_h8.z - p.z));
        if (Math.abs(((chairYaw[i] - want + Math.PI * 3) % (Math.PI * 2)) - Math.PI) > 0.05) { chairYaw[i] = want; setChair(i); changed = true; turnedNow = i; }
      }
      if (changed) {
        chairs.instanceMatrix.needsUpdate = true; chairWood.instanceMatrix.needsUpdate = true;
        if (lt8 > nextCreak) { nextCreak = lt8 + 1.5 + Math.random() * 2; sfx.creak(chairPos[turnedNow].clone().setY(0.4)); }
      }
    }
    // balloons
    for (const b of balloons) {
      if (!b.alive) continue;
      b.ph += dt;
      if (b.follow && outAt < 0) {
        _d8.set(_h8.x + b.off.x, 1.1 + Math.sin(b.ph * 0.8) * 0.25, _h8.z + b.off.z);
        b.g.position.lerp(_d8, Math.min(1, dt * 0.25));
        if (b.g.position.distanceTo(_h8) < 2.5) b.off.multiplyScalar(1.01);        // keep just out of reach
        else if (b.off.length() > 4) b.off.multiplyScalar(0.999);                    // and slowly creep closer
      } else b.g.position.y += Math.sin(b.ph * 0.6) * 0.002;
      // face you and sway (yaw set directly: lookAt then overwriting z flipped balloons behind you upside down)
      b.g.rotation.set(0, Math.atan2(_h8.x - b.g.position.x, _h8.z - b.g.position.z), Math.sin(b.ph * 0.9) * 0.08);
    }
    // candles flicker; get right up to the cake and they blow out one by one
    candles.forEach((f, i) => { if (f.visible) f.scale.set(0.14 + Math.sin(time * 13 + i) * 0.015, 0.26 + Math.sin(time * 17 + i * 2) * 0.03, 1); });
    if (state !== 'playing') return;
    if (wishAt < 0 && Math.hypot(_h8.x - CAKE.x, _h8.z - CAKE.z) < 2.6) wishAt = lt8;
    if (wishAt >= 0) {
      const w = lt8 - wishAt;
      candles.forEach((f, i) => { if (f.visible && w > 0.4 + i * 0.35) { f.visible = false; sfx.puff(cake.localToWorld(f.position.clone())); candleLight.intensity *= 0.72; } });
      if (outAt < 0 && w > 0.4 + 8 * 0.35 + 0.6) {
        // blackout: every light dies, only the balloons' smiling faces are left
        outAt = lt8;
        for (const d of dream) d.visible = false; candleLight.intensity = 0;
        hemi.intensity = 0; sun.intensity = 0; L.hemiBase = 0;
        scene.background.set(0x000000); scene.fog.color.set(0x000000);
        balloonMat.emissiveIntensity = 0; for (const b of balloons) b.face.visible = true;
        faceMat.map = glowTex; faceMat.needsUpdate = true; strMat.color.set(0x000000);
      }
    }
    if (outAt >= 0) {
      const o = lt8 - outAt;
      hemi.intensity = 0; sun.intensity = 0;
      // after 2 s they pop, one by one, nearest last
      const alive = balloons.filter((b) => b.alive).sort((a, b) => b.g.position.distanceToSquared(_h8) - a.g.position.distanceToSquared(_h8));
      const due = Math.floor((o - 2) / 0.32);
      if (due >= 0 && due >= balloons.length - alive.length && alive.length) { const b = alive[0]; b.alive = false; b.g.visible = false; sfx.pop(b.g.position); }
      if (o > 2 + balloons.length * 0.32 + 0.8 && !L.laughed) { L.laughed = true; for (let k = 0; k < 3; k++) setTimeout(() => sfx.laugh(_h8.clone().add(new THREE.Vector3(Math.random() * 8 - 4, 0.5, Math.random() * 8 - 4)), 1, 0.8 + Math.random() * 0.4), k * 700); }
      if (o > 2 + balloons.length * 0.32 + 4) finishLevel();
    }
  };
  L.exitPoint = new THREE.Vector3(0, -999, 0); L.exitAlways = false;
  L.exitGlow = new THREE.MeshBasicMaterial(); L.exitMaxOpacity = 0;
  L.start = new THREE.Vector3(0, 0, -3);
  L.startYaw = 0;
  L.intro = []; L.exitText = []; L.hudText = ''; L.noMusic = true;
  L.wrap = () => {}; L.placeMonsterFar = () => {}; L.clampMonster = (p) => p;
  L.dispose = () => { typer.visible = false; };
  L.env = () => {
    scene.background = new THREE.Color(0xf8d6e6);
    scene.fog = new THREE.Fog(0xf3d2e6, 25, 150);
    hemi.color.set(0xfff3ea); hemi.groundColor.set(0xb05060);
    L.hemiBase = 1.45;
    sun.color.set(0xfff1e0); sun.intensity = 0.6; sun.castShadow = false;
    L.sunOffset = [0, 30, 5];
    renderer.toneMapping = THREE.NoToneMapping;
  };
  L.next = 'nursery';          // the cake's blackout leads to level 9
  buildRoot = scene;
  return L;
}

// ================================================================ level 9: the nursery
// Darren 2026-12-20: "make a level that's like this", then "make it just like the picture". A narrow, very tall room seen
// from low down: a big soft curving wall with fine white-and-blue pinstripes on the left, a plain pale wall on the right,
// the far part painted blue-grey with soft white clouds (walls and ceiling), a white balcony across the back at half
// height with a solid parapet (its right-hand part stepping further forward), one thick round white pillar from floor
// to ceiling in front of it, a dark arched doorway with a thin rainbow trim on the ground and a softly lit one up on the
// balcony, a mint green floor with a few shiny balls and a toy rainbow in the corner, under the grainy TV look. Both
// arches lead on. A slow music box (Twinkle Twinkle, public domain) plays from upstairs; the balls roll when bumped.
function buildNurseryLevel() {
  const root = new THREE.Group();
  buildRoot = root;
  const L = { name: 'nursery', root, monster: null, uniques: [], uniqueBoxes: [], memories: [], tvColour: true };
  const X0 = -4.4, X1 = 4.4, Z0 = 3, Z1 = -14, H = 10, BY = 4.6;   // room box; balcony floor height
  const ZB = -7;                                                     // where the cloud-painted back part begins
  L.groundAt = () => 0;
  const box = (x0, y0, z0, x1, y1, z1) => colliders.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)));
  // painted clouds: blue-grey wash, soft white cartoon clouds
  const cloudPaint = canvasTex(512, (g, sz) => {
    const gr = g.createLinearGradient(0, 0, 0, sz); gr.addColorStop(0, '#6f8597'); gr.addColorStop(1, '#8197a8');
    g.fillStyle = gr; g.fillRect(0, 0, sz, sz);
    for (let i = 0; i < 200; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '200,215,225' : '60,75,90'},${Math.random() * 0.06})`; g.beginPath(); g.arc(Math.random() * sz, Math.random() * sz, 10 + Math.random() * 40, 0, 7); g.fill(); }
    const cloud = (x, y, s) => {
      g.fillStyle = 'rgba(214,226,234,0.9)';
      g.beginPath(); g.ellipse(x, y, 50 * s, 14 * s, 0, 0, 7); g.fill();
      for (const [dx, dy, r] of [[-26, -6, 14], [-6, -14, 19], [16, -10, 15], [32, -4, 10]]) { g.beginPath(); g.arc(x + dx * s, y + dy * s, r * s, 0, 7); g.fill(); }
    };
    for (const [x, y, s] of [[110, 90, 1.0], [370, 170, 0.75], [210, 330, 0.9], [440, 420, 0.7], [60, 470, 0.6]]) cloud(x, y, s);
  });
  const cloudMat = (w, h, glow = 0) => { const t = cloudPaint.clone(); t.needsUpdate = true; t.repeat.set(w / 7, h / 7);
    const m = new THREE.MeshLambertMaterial({ map: t, side: THREE.DoubleSide }); if (glow) { m.emissive = new THREE.Color(0xffffff); m.emissiveMap = t; m.emissiveIntensity = glow; } return m; };
  const paleTex = canvasTex(256, (g, sz) => { g.fillStyle = '#b7c7d3'; g.fillRect(0, 0, sz, sz);
    for (let x = 0; x < sz; x += 4) { g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(x, 0, 1, sz); } });
  const white = new THREE.MeshLambertMaterial({ color: 0xc9d6df, emissive: 0x3a4650 });
  const plane = (w, h, mat, x, y, z, rx, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); root.add(m); return m; };
  const W = X1 - X0, D = Z0 - Z1, DB = ZB - Z1;
  plane(W, H, cloudMat(W, H, 0.2), 0, H / 2, Z1, 0, 0);                                     // back wall: clouds
  plane(DB, H, cloudMat(DB, H, 0.2), X0, H / 2, (ZB + Z1) / 2, 0, Math.PI / 2);            // far left: clouds
  plane(DB, H, cloudMat(DB, H, 0.2), X1, H / 2, (ZB + Z1) / 2, 0, -Math.PI / 2);           // far right: clouds
  { const t = paleTex.clone(); t.needsUpdate = true; t.repeat.set((Z0 - ZB) / 2, H / 2);
    plane(Z0 - ZB, H, new THREE.MeshLambertMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.4 }), X1, H / 2, (Z0 + ZB) / 2, 0, -Math.PI / 2); }   // near right: plain pale wall
  plane(W, H, new THREE.MeshLambertMaterial({ color: 0xaebfcc }), 0, H / 2, Z0, 0, Math.PI);   // behind you
  plane(W, D, cloudMat(W, D, 0.35), 0, H, (Z0 + Z1) / 2, Math.PI / 2, 0);              // cloud ceiling
  // mint green floor
  const greenTex = canvasTex(256, (g, sz) => { g.fillStyle = '#62a487'; g.fillRect(0, 0, sz, sz);
    for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,40,20'},${Math.random() * 0.05})`; g.fillRect(Math.random() * sz, Math.random() * sz, 2, 2); } });
  greenTex.repeat.set(W / 3, D / 3);
  plane(W, D, new THREE.MeshLambertMaterial({ map: greenTex }), 0, 0, (Z0 + Z1) / 2, -Math.PI / 2, 0);
  const T2 = 0.5;
  box(X0 - T2, -1, Z1 - T2, X0, H + 1, Z0 + T2); box(X1, -1, Z1 - T2, X1 + T2, H + 1, Z0 + T2);
  box(X0, -1, Z1 - T2, X1, H + 1, Z1); box(X0, -1, Z0, X1, H + 1, Z0 + T2);
  box(X0, -1, Z1, X1, 0, Z0); box(X0, H, Z1, X1, H + 1, Z0);
  // the big soft curving wall on the left: white with fine blue pinstripes, bulging into the room like hung cloth
  const stripes = canvasTex(256, (g, sz) => { g.fillStyle = '#d3dee7'; g.fillRect(0, 0, sz, sz);
    for (let x = 0; x < sz; x += 5) { g.fillStyle = 'rgba(70,100,150,0.4)'; g.fillRect(x, 0, 1.4, sz); } });
  stripes.repeat.set(6, 1);
  {
    const len = Z0 - ZB, geo = new THREE.PlaneGeometry(len, H, 32, 12), p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / len + 0.5, v = p.getY(i) / H + 0.5;
      p.setZ(i, Math.pow(Math.sin(u * Math.PI), 0.6) * (1.5 + 0.5 * Math.sin(v * Math.PI)) * (u > 0.5 ? 1 : 0.9));
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: stripes, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: stripes, emissiveIntensity: 0.4 }));
    m.position.set(X0, H / 2, (Z0 + ZB) / 2); m.rotation.y = Math.PI / 2; root.add(m);
    box(X0, 0, ZB + 1.2, X0 + 1.7, H, Z0 - 1.2);
  }
  // the white balcony across the back at half height, with a solid parapet; its right part steps further forward
  const slab = (x0, z0, x1, z1) => { const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.45, z1 - z0), white); m.position.set((x0 + x1) / 2, BY - 0.225, (z0 + z1) / 2); root.add(m); box(x0, BY - 0.45, z0, x1, BY, z1); };
  const solid = (x0, y0, z0, x1, y1, z1) => { const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), white); m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); root.add(m); box(x0, y0, z0, x1, y1, z1); };
  slab(X0, Z1, X1, -10.8);
  solid(X0, BY, -11.1, 0.9, BY + 1.15, -10.8);                       // parapet, left part
  slab(0.9, -10.8, X1, -9.6);                                         // right part juts out
  solid(0.9, BY, -9.9, X1, BY + 1.5, -9.6);                           // taller parapet in front of it
  solid(0.9, BY, -10.8, 1.2, BY + 1.15, -9.9);                        // the step's side
  // the thick round pillar, floor to ceiling, just in front of the balcony
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, H, 32), white); pillar.position.set(0.35, H / 2, -9.0); root.add(pillar);
  box(-0.15, 0, -9.5, 0.85, H, -8.5);
  // arched doorways with thin rainbow trims
  const archShape = (w, h) => { const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(-w / 2, h - w / 2); s.absarc(0, h - w / 2, w / 2, Math.PI, 0, true); s.lineTo(w / 2, 0); s.lineTo(-w / 2, 0); return s; };
  const RAIN = [0xc85450, 0xd99a58, 0xd9c869, 0x6fa56c, 0x5f86b5, 0x7f6aa8];
  const arch = (x, y, z, ry, lit) => {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; root.add(g);
    const w = 0.9, h = 2.1;
    const hole = new THREE.Mesh(new THREE.ShapeGeometry(archShape(w, h), 16), new THREE.MeshBasicMaterial({ color: lit ? 0xd9eadf : 0x0e1018, fog: false }));
    hole.position.z = 0.01; g.add(hole);
    RAIN.forEach((c, i) => {
      const r = w / 2 + 0.03 + i * 0.03;
      const mat = new THREE.MeshLambertMaterial({ color: c });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.016, 5, 24, Math.PI), mat); ring.position.set(0, h - w / 2, 0.03); g.add(ring);
      for (const sx of [-1, 1]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, h - w / 2, 5), mat); leg.position.set(sx * r, (h - w / 2) / 2, 0.03); g.add(leg); }
    });
  };
  const DOWN = new THREE.Vector3(X0 + 0.01, 0, -8.2);                 // ground arch, in the left wall facing into the room
  arch(DOWN.x, 0, DOWN.z, Math.PI / 2, false);
  const UP = new THREE.Vector3(-2.3, BY, Z1 + 0.01);                  // upstairs arch, softly lit
  arch(UP.x, BY, UP.z, 0, true);
  const upLight = new THREE.PointLight(0xe6fff0, 2.2, 7, 1.5); upLight.position.set(UP.x, BY + 1.2, UP.z + 0.6); root.add(upLight);
  // the toy rainbow in the back right corner, and a few shiny balls
  const toy = new THREE.Group(); toy.position.set(2.6, 0, -13.2); toy.rotation.y = -0.35; root.add(toy);
  [0xc8302c, 0xe0702e, 0xe6c84a, 0x4f9f5a, 0x4a7fc0, 0x6b4fa8].forEach((c, i) => {
    const t = new THREE.Mesh(new THREE.TorusGeometry(0.62 - i * 0.09, 0.045, 10, 28, Math.PI), new THREE.MeshPhongMaterial({ color: c, shininess: 70 }));
    t.scale.z = 2.4; toy.add(t);
  });
  box(1.9, 0, -13.9, 3.3, 0.66, -12.5);
  const balls = [];
  const BALLS = [[-1.0, -1.4, 0xa8201c], [-1.4, -3.2, 0xd8dccf], [-0.9, -6.2, 0xd8d070], [0.5, -6.8, 0x7a1a22], [1.6, -2.6, 0xc9d3d6],
    [0.2, -8.3, 0x45545c], [2.3, -8.6, 0x40505a], [2.6, -12.4, 0xd8d070], [-0.3, -11.8, 0x9aaab5], [-2.2, -10.5, 0xa8201c], [1.2, -4.8, 0xe2dccb]];
  for (const [x, z, c] of BALLS) {
    const r = 0.11 + rand() * 0.03;
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), new THREE.MeshPhongMaterial({ color: c, shininess: 110, specular: 0xffffff }));
    m.position.set(x, r, z); root.add(m); balls.push({ m, r, v: new THREE.Vector3() });
  }
  // a slow music box from upstairs: Twinkle Twinkle Little Star (public domain)
  const L1 = [[0, 1], [0, 1], [7, 1], [7, 1], [9, 1], [9, 1], [7, 2]], L2 = [[5, 1], [5, 1], [4, 1], [4, 1], [2, 1], [2, 1], [0, 2]], L3 = [[7, 1], [7, 1], [5, 1], [5, 1], [4, 1], [4, 1], [2, 2]];
  const SONG = [...L1, ...L2, ...L3, ...L3, ...L1, ...L2];
  let songI = 0, songT = 3, loopN = 0, lt9 = 0;
  const _h9 = new THREE.Vector3(), _d9 = new THREE.Vector3(), _hw = new THREE.Vector3();
  L.update = (dt, time) => {
    lt9 += dt;
    camera.getWorldPosition(_h9);
    songT -= dt;
    if (songT <= 0) {
      const [semi, beats] = SONG[songI];
      sfx.boxNote(semi - 2 - loopN * 0.2 - Math.sin(lt9 * 0.5) * 0.12, UP, 0.45);
      songT += beats * (0.62 + loopN * 0.04);
      songI++; if (songI >= SONG.length) { songI = 0; loopN = Math.min(loopN + 1, 8); songT += 2.5; }
    }
    // balls roll when your head or hands bump them
    for (const b of balls) {
      const p = b.m.position;
      const pushers = [_h9];
      for (const h of hands) if (h.has && renderer.xr.isPresenting) pushers.push(handWorld(h, _hw).clone());
      for (const q of pushers) {
        _d9.set(p.x - q.x, 0, p.z - q.z); const d = _d9.length();
        if (d < b.r + 0.16 && Math.abs(q.y - p.y) < 0.35 && d > 1e-4) b.v.addScaledVector(_d9.divideScalar(d), 2.2);
      }
      b.v.multiplyScalar(Math.max(0, 1 - dt * 1.2));
      if (b.v.lengthSq() > 9) b.v.setLength(3);
      p.addScaledVector(b.v, dt);
      if (p.x < X0 + b.r) { p.x = X0 + b.r; b.v.x = Math.abs(b.v.x) * 0.6; } if (p.x > X1 - b.r) { p.x = X1 - b.r; b.v.x = -Math.abs(b.v.x) * 0.6; }
      if (p.z < Z1 + b.r) { p.z = Z1 + b.r; b.v.z = Math.abs(b.v.z) * 0.6; } if (p.z > Z0 - b.r) { p.z = Z0 - b.r; b.v.z = -Math.abs(b.v.z) * 0.6; }
      const sp = b.v.length();
      if (sp > 1e-3) b.m.rotateOnWorldAxis(_d9.set(b.v.z, 0, -b.v.x).normalize(), sp * dt / b.r);
    }
    if (state !== 'playing') return;
    // walk into either arched doorway to go on
    if (_h9.x < DOWN.x + 0.5 && Math.abs(_h9.z - DOWN.z) < 0.5 && _h9.y < 2) finishLevel();
    if (_h9.y > BY + 0.1 && Math.hypot(_h9.x - UP.x, _h9.z - UP.z) < 1.0) finishLevel();
  };
  L.exitPoint = new THREE.Vector3(0, -999, 0); L.exitAlways = false;
  L.exitGlow = new THREE.MeshBasicMaterial(); L.exitMaxOpacity = 0;
  L.start = new THREE.Vector3(0.3, 0, 1.6);
  L.startYaw = 0;
  L.intro = []; L.exitText = []; L.hudText = ''; L.noMusic = true;
  L.wrap = () => {}; L.placeMonsterFar = () => {}; L.clampMonster = (p) => p;
  L.dispose = () => {};
  L.env = () => {
    scene.background = new THREE.Color(0x8299aa);
    scene.fog = new THREE.Fog(0x8fa5b5, 22, 70);
    hemi.color.set(0xe4eef8); hemi.groundColor.set(0x93aeb0);
    L.hemiBase = 1.3;
    sun.color.set(0xe0ecff); sun.intensity = 0.35; sun.castShadow = false;
    L.sunOffset = [2, 20, 8];
    renderer.toneMapping = THREE.NoToneMapping;
  };
  L.next = 'end';
  buildRoot = scene;
  return L;
}

// ================================================================ YOUR OWN MAPS (Darren 2026-12-22: "build it myself")
// Turns a map made in the map maker (editor.js, maps.js) into a playable level.
let customMap = null;      // the map being played, or null
let gameMaps = [];         // Darren's maps that are part of the game: level 10, 11, ... (read from levels/ at startup)
let gameMods = {};         // his changes to the game's own levels, by level name
let tryMod = null;         // changes to one of those levels being tried out from the map maker
let bare = false;          // build a level without any changes (the map maker draws them itself)
let customDone = null;     // where to go after escaping; null = play the map again
let kitCache = null;
const mapKit = () => kitCache || (kitCache = createKit({ PHOTO, TEX, photoMat, canvasTex, boxGeo, photo, houseParts, HOUSE_BOXES, HOUSE_COLORS, EYE_TEX, glowTex }));

function buildCustomLevel(map, index = -1) {      // index: its place among the added levels, or -1 when just trying a map
  const kit = mapKit(), root = new THREE.Group(), H = map.size / 2, sky = kit.skies[map.sky];
  buildRoot = root;
  kit.setAssets(map);
  const L = { name: 'custom', root, monster: null, uniques: [], uniqueBoxes: [], memories: [], tvColour: !map.bw, flashlight: !!sky.torch };
  const box = (x0, y0, z0, x1, y1, z1) => colliders.push(new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)));

  // ground (runs off into the haze when the edge is open), ceiling, and a border you can't get past
  const G = map.edge === 'open' ? map.size + 200 : map.size;
  const ground = new THREE.Mesh(stripGeo(G, G, kit.tileOf(map.floor, FLOORS)), kit.floorMat(map.floor));
  ground.receiveShadow = true; root.add(ground);
  box(-H - 1, -1, -H - 1, H + 1, 0, H + 1);
  if (map.ceiling) {
    const c = new THREE.Mesh(stripGeo(map.size, map.size, 1.2), new THREE.MeshLambertMaterial({ map: TEX.stucco, color: 0xe8e4da, emissive: 0x4a4842 }));
    c.rotation.x = Math.PI; c.position.y = CEILING; root.add(c);
    box(-H - 1, CEILING, -H - 1, H + 1, CEILING + 1, H + 1);
  }
  box(-H - 1, -1, -H - 1, -H, 60, H + 1); box(H, -1, -H - 1, H + 1, 60, H + 1);
  box(-H, -1, -H - 1, H, 60, -H); box(-H, -1, H, H, 60, H + 1);
  const borderCount = colliders.length;

  // everything in the map
  const groups = [], lamps = [];
  let door = null, spawn = null;
  L.start = new THREE.Vector3(); L.startYaw = 0;
  if (map.edge !== 'open') for (const r of [0, 1, 2, 3]) {
    const s = r < 2 ? 1 : -1, b = kit.build({ k: 'wall', x: r % 2 ? s * (H + 0.1) : 0, z: r % 2 ? 0 : s * (H + 0.1), y: 0, r: r % 2, l: map.size + 0.2, h: 1, m: map.edge });
    groups.push(b.group);
  }
  for (const i of map.items) {
    if (i.k === 'start') { L.start.set(i.x, i.y, i.z); L.startYaw = i.r * Math.PI / 2; continue; }
    if (i.k === 'eye' || i.k === 'tall') { spawn = i; continue; }
    if (i.k === 'box') { L.memories.push(makeMemory(new THREE.Vector3(i.x, i.y + 0.42, i.z))); continue; }
    const b = kit.build(i);
    groups.push(b.group); colliders.push(...b.boxes);
    if (i.k === 'exit') door = i;
    if (i.k === 'lamp') lamps.push(new THREE.Vector3(i.x, i.y + 3.6, i.z));
  }
  const cards = groups.flatMap((g) => g.children.filter((m) => m.userData.face));
  for (const m of kit.merge(groups)) root.add(m);
  for (const g of groups) { for (const m of [...g.children]) if (!m.userData.face) { m.geometry.dispose(); g.remove(m); } if (g.children.length) root.add(g); }
  // real light from the nearest few lamps only (each light costs a lot on a Quest)
  const bulbs = lamps.slice(0, 3).map(() => { const p = new THREE.PointLight(0xffdf9e, 26, 15, 1.7); root.add(p); return p; });

  // the way out: touch the door. With music boxes in the map it only works once you have found them all.
  L.need = L.memories.length;
  L.exitAlways = L.need === 0 && !!door;
  L.exitPoint = door ? new THREE.Vector3(door.x, door.y + 0.8, door.z) : new THREE.Vector3(0, -999, 0);
  L.exitGlow = new THREE.MeshBasicMaterial({ map: glowTex('rgba(255,250,225,0.95)'), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  L.exitMaxOpacity = 0.55;
  if (door) for (const s of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 3.4), L.exitGlow);
    const a = door.r * Math.PI / 2;
    m.position.set(door.x + Math.sin(a) * s * 0.19, door.y + 1.1, door.z + Math.cos(a) * s * 0.19); m.rotation.y = a; root.add(m);
  }

  // ---- the monster finds its way round walls: a grid of 25 cm squares, with the distance to the player worked
  // out from the player's square a few times a second
  const CELL = 0.25, N = Math.round(map.size / CELL) + 1, R0 = 0.3;
  const solid = new Uint8Array(N * N), far = new Int32Array(N * N), queue = new Int32Array(N * N);
  const cell = (v) => clamp(Math.round((v + H) / CELL), 0, N - 1);
  let M = null;
  if (spawn) {
    M = L.monster = spawn.k === 'eye' ? stalker : watcher;
    for (const b of colliders.slice(borderCount)) {
      if (b.max.y < 0.3 || b.min.y > 1.7) continue;
      const x0 = Math.max(0, Math.ceil((b.min.x - R0 + H) / CELL)), x1 = Math.min(N - 1, Math.floor((b.max.x + R0 + H) / CELL));
      const z0 = Math.max(0, Math.ceil((b.min.z - R0 + H) / CELL)), z1 = Math.min(N - 1, Math.floor((b.max.z + R0 + H) / CELL));
      for (let z = z0; z <= z1; z++) solid.fill(1, z * N + x0, z * N + x1 + 1);
    }
    if (M === watcher) { watcher.setShade(0); watcher.redEyes.visible = true; }
  }
  // free squares closest to (x, z)
  const nearFree = (x, z, reach) => {
    const cx = cell(x), cz = cell(z), k = Math.ceil(reach / CELL);
    let best = Infinity, list = [];
    for (let j = Math.max(0, cz - k); j <= Math.min(N - 1, cz + k); j++) for (let i = Math.max(0, cx - k); i <= Math.min(N - 1, cx + k); i++) {
      const d = Math.hypot(i - cx, j - cz);
      if (solid[j * N + i] || d > best + 1.2) continue;
      if (d < best) best = d;
      list.push([j * N + i, d]);
    }
    return list.filter(([, d]) => d <= best + 1.2).map(([c]) => c);
  };
  const spread = (x, z) => {
    far.fill(-1);
    let head = 0, tail = 0;
    for (const c of nearFree(x, z, 3)) { far[c] = 0; queue[tail++] = c; }
    while (head < tail) {
      const c = queue[head++], i = c % N, d = far[c] + 1;
      if (i > 0 && !solid[c - 1] && far[c - 1] < 0) { far[c - 1] = d; queue[tail++] = c - 1; }
      if (i < N - 1 && !solid[c + 1] && far[c + 1] < 0) { far[c + 1] = d; queue[tail++] = c + 1; }
      if (c >= N && !solid[c - N] && far[c - N] < 0) { far[c - N] = d; queue[tail++] = c - N; }
      if (c < N * (N - 1) && !solid[c + N] && far[c + N] < 0) { far[c + N] = d; queue[tail++] = c + N; }
    }
  };
  const clear = (x0, z0, x1, z1) => {
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.12);
    for (let k = 0; k <= n; k++) if (solid[cell(z0 + (z1 - z0) * k / (n || 1)) * N + cell(x0 + (x1 - x0) * k / (n || 1))]) return false;
    return true;
  };
  // where to head next from (x, z), or null when there is no way through
  const nextStep = (x, z, tx, tz) => {
    if (clear(x, z, tx, tz)) return [tx, tz];
    let c = cell(z) * N + cell(x);
    if (solid[c]) {                                    // brushed a corner: step back onto the nearest free square
      c = nearFree(x, z, 1)[0];
      return c === undefined || far[c] < 0 ? null : [(c % N) * CELL - H, ((c / N) | 0) * CELL - H];
    }
    if (far[c] < 0) return null;
    let aim = null;
    for (let s = 0; s < 8 && far[c] > 0; s++) {
      const i = c % N, j = (c / N) | 0;
      let best = c;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const a = i + dx, b = j + dz;
        if (a < 0 || b < 0 || a >= N || b >= N) continue;
        const q = b * N + a;
        if (far[q] < 0 || far[q] >= far[best]) continue;
        if (dx && dz && (solid[j * N + a] || solid[b * N + i])) continue;      // don't cut across corners
        best = q;
      }
      if (best === c) break;
      c = best;
      const p = [(c % N) * CELL - H, ((c / N) | 0) * CELL - H];
      if (aim && !clear(x, z, p[0], p[1])) break;
      aim = p;
    }
    return aim;
  };
  let thinkT = 0;
  L.canCatch = () => _head.y < 3.4 && (M.dist < 0.35 || lineOfSight(_head, _wHead));     // when a friend's game runs the monster
  const speed = SPEEDS[map.speed];
  L.stepMonster = (dt) => {
    const w = M.group;
    camera.getWorldPosition(_head);
    _wHead.set(w.position.x, M.headY, w.position.z);
    M.dist = Math.hypot(_head.x - w.position.x, _head.z - w.position.z);
    camera.getWorldDirection(_fwd);
    _wdir.copy(_wHead).sub(_head).normalize();
    const visible = lineOfSight(_head, _wHead);
    M.seen = visible && M.dist < 40 && _fwd.dot(_wdir) > Math.cos(0.75);
    // with friends in the level it hunts whoever is nearest, and freezes while anyone looks at it
    let tx = _head.x, tz = _head.z, near = M.dist, watched = M.seen;
    if (net) for (const r of net.remotes.values()) {
      if (!r.here) continue;
      if (r.sees) watched = true;
      const d = Math.hypot(r.head.x - w.position.x, r.head.z - w.position.z);
      if (d < near) { near = d; tx = r.head.x; tz = r.head.z; }
    }
    w.rotation.y = Math.atan2(tx - w.position.x, tz - w.position.z);
    if (M.timer > 0) { M.timer -= dt; return; }
    if (map.rule === 'always' || !watched) {
      thinkT -= dt;
      if (thinkT <= 0) { thinkT = 0.3; spread(tx, tz); }
      const to = nextStep(w.position.x, w.position.z, tx, tz);
      if (to) {
        const dx = to[0] - w.position.x, dz = to[1] - w.position.z, d = Math.hypot(dx, dz);
        if (d > 0.01) { const s = Math.min(d, speed * dt); w.position.x += dx / d * s; w.position.z += dz / d * s; }
        M.stepTimer -= dt;
        if (M.stepTimer <= 0) { M.stepTimer = 0.75; if (M.dist < 16) sfx.step(_wHead); }
      }
    }
    if (M.dist < T.catchDist && _head.y < 3.4 && (visible || M.dist < 0.35)) caught();     // not through a wall
  };
  L.placeMonsterFar = () => {
    M.timer = 5; thinkT = 0;
    const c = nearFree(spawn.x, spawn.z, 4)[0];
    M.group.position.set(c === undefined ? spawn.x : (c % N) * CELL - H, 0, c === undefined ? spawn.z : ((c / N) | 0) * CELL - H);
  };
  const _eyeP = new THREE.Vector3();
  L.update = (dt, t) => {
    camera.getWorldPosition(_eyeP);
    kit.faceViewer(cards, _eyeP, t);
    if (M === watcher) watcher.billboard();
    if (bulbs.length) {
      if (lamps.length > bulbs.length) lamps.sort((a, b) => a.distanceToSquared(_eyeP) - b.distanceToSquared(_eyeP));
      bulbs.forEach((p, k) => p.position.copy(lamps[k]));
    }
  };
  L.intro = []; L.exitText = []; L.hudText = ''; L.noMusic = L.need === 0;
  L.wrap = () => {}; L.clampMonster = (p) => p;
  L.dispose = () => { watcher.setShade(1); watcher.redEyes.visible = false; };
  L.env = () => {
    scene.background = sky.bg();
    scene.fog = new THREE.Fog(...sky.fog);
    hemi.color.set(sky.hemi[0]); hemi.groundColor.set(sky.hemi[1]); L.hemiBase = sky.hemi[2];
    sun.color.set(sky.sun[0]); sun.intensity = map.ceiling ? 0 : sky.sun[1]; sun.castShadow = !map.ceiling && sky.sun[1] > 1.5;
    L.sunOffset = sky.sun[2];
    renderer.toneMapping = sky.tone ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping; renderer.toneMappingExposure = sky.tone || 1;
  };
  if (index < 0) { L.next = 'custom'; L.onFinished = customDone; } else L.next = index + 1 < gameMaps.length ? 'map' + (index + 1) : 'end';
  buildRoot = scene;
  return L;
}

// Darren's changes to one of the game's own levels: things added to it and surfaces repainted
function applyMod(L, map) {
  const kit = mapKit(), groups = [], lamps = [], W = L.tile;
  kit.setAssets(map);
  const putBack = kit.repaint(kit.surfaces(L.root), map.paint);
  const copies = W ? [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => [i * W, j * W])) : [[0, 0]];      // the endless street repeats
  for (const [dx, dz] of copies) for (const i of map.items) {
    const b = kit.build({ ...i, x: i.x + dx, z: i.z + dz });
    groups.push(b.group); colliders.push(...b.boxes);
    if (i.k === 'lamp') lamps.push(new THREE.Vector3(i.x + dx, i.y + 3.6, i.z + dz));
  }
  const cards = groups.flatMap((g) => g.children.filter((m) => m.userData.face));
  for (const m of kit.merge(groups)) L.root.add(m);
  for (const g of groups) { for (const m of [...g.children]) if (!m.userData.face) { m.geometry.dispose(); g.remove(m); } if (g.children.length) L.root.add(g); }
  const bulbs = lamps.slice(0, 2).map(() => { const p = new THREE.PointLight(0xffdf9e, 26, 15, 1.7); L.root.add(p); return p; });
  const update = L.update, dispose = L.dispose, eye = new THREE.Vector3();
  L.update = (dt, t) => {
    if (update) update(dt, t);
    camera.getWorldPosition(eye);
    kit.faceViewer(cards, eye, t);
    if (bulbs.length) { lamps.sort((a, b) => a.distanceToSquared(eye) - b.distanceToSquared(eye)); bulbs.forEach((p, k) => p.position.copy(lamps[k])); }
  };
  L.dispose = () => { putBack(); if (dispose) dispose(); };
}

// ================================================================ monsters
const EYE_TEX = (() => { const t = photo('tunnel_eye.png'); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; })();
// red screen wash for level 4 after 3:00 (camera child, so it shows in VR)
// A small sphere round the head (like the fade), so it fills the whole view of both eyes in a headset.
const redWash = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12),
  new THREE.MeshBasicMaterial({ color: 0xd0000e, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
redWash.renderOrder = 24; redWash.visible = false;
let skyDrop = false;   // set when level 4 catches you: the next level starts with you falling out of the sky
// Level 4's monster (Darren, 2026-12-19): a flat cut-out of the tall thin figure in his picture (fuzzy round
// hair, one staring eye, long arms and legs), assets/plain_monster.png. The cut-out is white so it can be tinted:
// pink at first, darker and darker until it is black. Two offset red/green ghost copies give the picture's
// colour-split look. It always turns to face whoever is looking at it.
const watcher = (() => {
  const g = new THREE.Group();
  const H = 3.0, W = H * 150 / 460;
  const tex = photo('plain_monster.png'); tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  const card = new THREE.Group();            // turns to face the camera
  g.add(card);
  const geo = new THREE.PlaneGeometry(W, H); geo.translate(0, H / 2, 0);
  const bodyMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.04, side: THREE.DoubleSide });
  const body = new THREE.Mesh(geo, bodyMat);
  const ghost = (col, dx) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, color: col, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }));
    m.position.set(dx, 0, -0.01);
    return m;
  };
  const gR = ghost(0xff2a3a, -0.035), gG = ghost(0x2aff8a, 0.035);
  card.add(gR, gG, body);
  // its one eye, where the eye is in the picture (centre 74.5 px across, 64.5 px down)
  const EYE = { x: (74.5 / 150 - 0.5) * W, y: H * (1 - 64.5 / 460) };
  const eyeCanvas = canvasTex(256, (c, s) => {
    c.clearRect(0, 0, s, s);
    c.save(); c.translate(s / 2, s / 2);
    c.beginPath(); c.moveTo(-118, 0); c.quadraticCurveTo(0, -84, 118, 0); c.quadraticCurveTo(0, 84, -118, 0); c.closePath();
    c.fillStyle = '#efe9ee'; c.fill();
    c.lineWidth = 8; c.strokeStyle = '#2a0b12'; c.stroke();
    c.clip();
    const r = c.createRadialGradient(0, 0, 8, 0, 0, 52); r.addColorStop(0, '#000'); r.addColorStop(0.7, '#160d12'); r.addColorStop(1, '#3a2a30');
    c.fillStyle = r; c.beginPath(); c.arc(0, 0, 50, 0, 7); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.85)'; c.beginPath(); c.arc(14, -16, 9, 0, 7); c.fill();
    c.restore();
  }, false);
  const eyeGeo = new THREE.PlaneGeometry(0.2, 0.2);
  const eye = new THREE.Mesh(eyeGeo, new THREE.MeshBasicMaterial({ map: eyeCanvas, transparent: true, alphaTest: 0.05, fog: false, side: THREE.DoubleSide }));
  eye.position.set(EYE.x, EYE.y, 0.012);
  const redEyes = new THREE.Mesh(new THREE.PlaneGeometry(0.27, 0.18),
    new THREE.MeshBasicMaterial({ map: EYE_TEX, transparent: true, alphaTest: 0.05, fog: false, side: THREE.DoubleSide }));
  redEyes.position.set(EYE.x, EYE.y, 0.014);
  redEyes.visible = false;
  card.add(eye, redEyes);
  const PINK = new THREE.Color(0xff6fb5);
  const setShade = (k) => {    // k: 1 = full pink, 0 = black (perceived brightness)
    const lin = Math.pow(clamp(k, 0, 1), 2.2);
    bodyMat.color.copy(PINK).multiplyScalar(lin);
    gR.material.opacity = gG.material.opacity = 0.12 + 0.2 * (1 - k);   // the colour split grows as it darkens
  };
  setShade(1);
  const _c = new THREE.Vector3();
  const billboard = () => {
    camera.getWorldPosition(_c);
    card.rotation.y = Math.atan2(_c.x - g.position.x, _c.z - g.position.z) - g.rotation.y;
    eye.visible = !redEyes.visible;
  };
  g.visible = false;
  scene.add(g);
  return { group: g, headY: EYE.y, scareY: EYE.y, active: false, timer: 0, stepTimer: 0, seen: false, dist: 99, redEyes, setShade, billboard };
})();

// TV-static skin (used to be level 1's monster)
const staticMat = new THREE.ShaderMaterial({
  uniforms: { time: { value: 0 } },
  vertexShader: `void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    precision highp float;
    uniform float time;
    float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    void main(){
      vec2 cell = floor(gl_FragCoord.xy / 2.0);
      float n = hash(cell + floor(time * 24.0) * vec2(7.13, 3.71));
      float roll = 0.75 + 0.25 * sin(gl_FragCoord.y * 0.35 - time * 30.0);
      float v = n * n * 0.42 * roll;
      gl_FragColor = vec4(vec3(v), 1.0);
    }`,
});
// Level 1's monster (Darren's picture, 2026-12-19): one huge red-rimmed black eye on white feathered wings.
// It hovers at head height with its wings held open, sparkles drifting round it.
const stalker = (() => {
  const g = new THREE.Group();
  const body = new THREE.Group();                 // bobs up and down inside g (g is what the game moves and turns)
  body.position.y = 2.0;
  g.add(body);
  const S = 2.2 / 1373;                           // metres per pixel of the source picture (eye about 1 m wide)
  const WING = 1.6;                               // wings drawn bigger than in the picture: about a 3.6 m wingspan
  const img = (file) => { const t = photo(file); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; };
  const flat = (file, wpx, hpx) => new THREE.Mesh(new THREE.PlaneGeometry(wpx * S, hpx * S),
    new THREE.MeshBasicMaterial({ map: img(file), transparent: true, alphaTest: 0.04, side: THREE.DoubleSide, depthWrite: false }));
  const eye = flat('angel_eye.png', 637, 314);
  eye.position.z = 0.03;
  eye.scale.setScalar(1.15);                      // a touch bigger so it covers where the bigger wings meet it
  eye.renderOrder = 3;
  body.add(eye);
  // the two wings are clean see-through PNGs cut straight out of the picture (left and right).
  // Each sits where it meets the top corner of the eye.
  // Numbers are pixel boxes in the source picture; the eye's centre there is (730, 685).
  const wings = [['angel_wing_l.png', [34, 447, 690, 1173], -1], ['angel_wing_r.png', [790, 437, 1406, 1148], 1]].map(([file, [x0, y0, x1, y1], side]) => {
    const hinge = new THREE.Group();
    hinge.rotation.order = 'YZX';
    const hx = 730 + side * 230, hy = 740;                 // hinge point in picture pixels
    hinge.position.set((hx - 730) * S, -(hy - 685) * S, -0.01);
    const w = flat(file, x1 - x0, y1 - y0);
    w.position.set(((x0 + x1) / 2 - hx) * S, -((y0 + y1) / 2 - hy) * S, 0);
    w.renderOrder = 2;
    hinge.add(w);
    hinge.scale.setScalar(WING);
    body.add(hinge);
    return { hinge, side };
  });
  // a little cloud of sparkles, like in the picture
  const dot = canvasTexWH(64, 64, (c) => {
    const gr = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = gr; c.fillRect(0, 0, 64, 64);
  }, false);
  const N = 60, pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const r = 0.5 + Math.random() * 1.2, a = Math.random() * Math.PI * 2;
    pos.set([Math.cos(a) * r, (Math.random() - 0.5) * 1.6, Math.sin(a) * r * 0.6], i * 3);
  }
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const sparkles = new THREE.Points(pg, new THREE.PointsMaterial({ map: dot, size: 0.07, transparent: true, depthWrite: false, color: 0xffffff }));
  body.add(sparkles);
  g.visible = false;
  scene.add(g);
  return {
    group: g, headY: 2.0, scareY: 2.0, active: false, timer: 0, stepTimer: 0, seen: false, dist: 99,
    anim(t) {
      body.position.y = 2.0 + Math.sin(t * 1.7) * 0.12;
      // wings hold still, spread flat like in the picture (Darren asked for no flapping)
      sparkles.rotation.y = t * 0.25;
    },
  };
})();

let L = null; // current level

// ---------------------------------------------------------------- hands / controllers
const hands = [0, 1].map((i) => {
  const grip = renderer.xr.getControllerGrip(i);
  rig.add(grip);
  const mitt = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 10), new THREE.MeshLambertMaterial({ color: 0xe0b98c }));   // monkey hands
  mitt.scale.set(1, 0.7, 1.35);
  grip.add(mitt);
  const h = {
    grip, mitt, has: false, gamepad: null, handedness: '',
    local: new THREE.Vector3(), prevLocal: new THREE.Vector3(), world: new THREE.Vector3(),
    stuck: false, normal: new THREE.Vector3(), hud: null,
  };
  grip.addEventListener('connected', (e) => {
    h.has = true; h.gamepad = e.data.gamepad; h.handedness = e.data.handedness;
    h.prevLocal.copy(grip.position); h.stuck = false;
    if (h.handedness === 'left') attachWristHud(h);
  });
  grip.addEventListener('disconnected', () => { h.has = false; h.stuck = false; });
  return h;
});

function haptic(h, strength, ms) {
  const a = h.gamepad && h.gamepad.hapticActuators && h.gamepad.hapticActuators[0];
  if (a && a.pulse) a.pulse(clamp(strength, 0, 1), ms);
}

// ---------------------------------------------------------------- text panels
function textPanel(w, h, px = 512) {
  const c = document.createElement('canvas');
  c.width = px; c.height = Math.round(px * h / w);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, fog: false }));
  mesh.renderOrder = 10;
  const set = (lines, color = '#7a5f92') => {
    const g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    if (!lines.length) { tex.needsUpdate = true; return; }
    g.fillStyle = 'rgba(255,246,251,0.85)';
    g.beginPath(); g.roundRect(4, 4, c.width - 8, c.height - 8, 24); g.fill();
    g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
    const fs = Math.floor(c.height / (lines.length + 1.2));
    g.font = `${Math.min(fs, 54)}px Trebuchet MS, sans-serif`;
    lines.forEach((l, i) => g.fillText(l, c.width / 2, (c.height * (i + 1)) / (lines.length + 1)));
    tex.needsUpdate = true;
  };
  return { mesh, set };
}

const banner = textPanel(1.6, 0.6, 1024);
banner.mesh.position.set(0, 0, -1.4);
camera.add(banner.mesh);
let bannerTimer = 0;
// Darren (2026-12-19): no guiding notes popping up on screen anywhere in the game, so this shows nothing now.
// (Calls are kept so the notes can be brought back in one place if he ever wants them.)
function say(lines, secs = 5, color) {}

function attachWristHud(h) {
  if (h.hud) return;
  h.hud = textPanel(0.14, 0.06, 256);
  h.hud.mesh.position.set(0, 0.05, 0.05);
  h.hud.mesh.rotation.x = -Math.PI / 3;
  h.grip.add(h.hud.mesh);
  updateCount();
}

// fade sphere (white-out / red flash)
// a camera-mounted light, like a phone torch / camera flash, used only in the tunnel
const flashlight = new THREE.SpotLight(0xf2f0ff, 14, 30, 0.75, 0.55, 1.3);
flashlight.position.set(0.05, -0.05, 0);
flashlight.target.position.set(0, -0.1, -1);
flashlight.visible = false;
camera.add(flashlight, flashlight.target);

const fade = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12),
  new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide, transparent: true, opacity: 0, depthTest: false, fog: false }));
fade.renderOrder = 20;
camera.add(fade);

// "HE'S COMING" in four languages, spread out in red all over the view (the black room's door).
// A quad stuck to the camera so it shows in the headset too; three layouts flicker for the flashing.
// The words sit on a loose grid (rows, staggered, a little jitter) so they don't pile on top of each other.
const OMEN = ["he's coming", 'er kommt', 'он идёт', 'il arrive'];   // all lower case (Darren)
const omenTex = [0, 1, 2].map((layout) => canvasTexWH(1024, 1024, (g) => {
  g.clearRect(0, 0, 1024, 1024);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  let n = layout;
  for (let r = 0; r < 17; r++) {                          // lots of them (Darren: "and more")
    const y = 30 + r * 60;
    const stagger = r % 2 ? 110 : 0;
    for (let c = 0; c < 5; c++) {
      if (Math.random() < 0.06) { n++; continue; }          // leave the odd gap
      const x = 90 + stagger + c * 220 + (Math.random() - 0.5) * 40;
      if (x > 1000) continue;
      g.save();
      g.translate(x, y + (Math.random() - 0.5) * 18);
      g.rotate((Math.random() - 0.5) * 0.18);
      g.font = `bold ${(30 + Math.random() * 12) | 0}px Impact, "Arial Black", Arial, sans-serif`;
      g.fillStyle = Math.random() < 0.8 ? '#e80000' : '#9a0000';
      g.shadowColor = '#ff0000'; g.shadowBlur = 10;
      g.fillText(OMEN[n++ % OMEN.length], 0, 0);
      g.restore();
    }
  }
}, false));
const omen = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34),
  new THREE.MeshBasicMaterial({ map: omenTex[0], transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
omen.position.z = -0.11;          // just behind the TV static layers, so the static plays over the words
omen.renderOrder = 25;
omen.visible = false;
camera.add(omen);
camera.add(redWash);

// ---------------------------------------------------------------- 1930s television
// Two quads stuck just in front of the eyes, so it works in the headset as well as on desktop:
//  1) a multiply layer: warm sepia tint, coarse scan lines, flicker and a rounded picture-tube vignette
//  2) a static layer: flickering grain, a slowly rolling band of noise, and the odd burst of snow
// vNdc is the position on each eye's screen (-1..1), so the vignette follows the view, not the quad.
const tvVert = `varying vec2 vNdc; void main(){ vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); vNdc = p.xy / p.w; gl_Position = p; }`;
const tvCommon = `
  precision highp float;
  uniform float time;
  uniform float sepia;
  varying vec2 vNdc;
  float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`;
const tvTint = new THREE.ShaderMaterial({
  uniforms: { time: { value: 0 }, sepia: { value: 1 } }, vertexShader: tvVert,
  fragmentShader: tvCommon + `
    void main(){
      float frame = floor(time * 18.0);
      float y = vNdc.y * 0.5 + 0.5;
      float lines = 0.86 + 0.14 * step(0.45, fract(y * 150.0));                 // coarse, early-TV line count
      float flick = 0.9 + 0.1 * hash(vec2(frame, 3.1));                        // the whole picture breathes
      vec2 q = vNdc * vec2(1.0, 1.12);
      float tube = 1.0 - 0.7 * smoothstep(0.55, 1.35, length(pow(abs(q), vec2(1.6))));  // rounded tube edges
      vec3 tint = mix(vec3(1.0), vec3(1.0, 0.84, 0.62), sepia);
      gl_FragColor = vec4(tint * lines * flick * tube, 1.0);
    }`,
  depthTest: false, depthWrite: false, fog: false, toneMapped: false,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor,
});
const tvSnow = new THREE.ShaderMaterial({
  uniforms: { time: { value: 0 }, sepia: { value: 1 } }, vertexShader: tvVert,
  fragmentShader: tvCommon + `
    void main(){
      float frame = floor(time * 18.0);
      float y = vNdc.y * 0.5 + 0.5;
      float n = hash(floor(gl_FragCoord.xy / 1.5) + frame * vec2(7.13, 3.71));
      float line = hash(vec2(floor(y * 150.0), frame));                         // each line jitters on its own
      float band = smoothstep(0.09, 0.0, abs(fract(y + time * 0.08) - 0.5));    // rolling band (vertical hold drift)
      float burst = step(0.93, hash(vec2(floor(time * 3.0), 9.0)));             // a short burst of snow now and then
      float a = 0.11 + 0.16 * band + 0.22 * burst + 0.05 * line;
      gl_FragColor = vec4(vec3(n) * mix(vec3(1.0), vec3(1.0, 0.94, 0.82), sepia), a * (0.45 + 0.55 * n));
    }`,
  transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
});
const tvLayers = [tvTint, tvSnow].map((m, i) => {
  const q = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), m);
  q.position.z = -0.1;            // just past the near plane, wide enough to cover a headset's view
  q.renderOrder = 30 + i;         // drawn last, over everything including the white-out
  q.frustumCulled = false;
  q.userData.tv = true;
  camera.add(q);
  return q;
});
const tvOn = !new URLSearchParams(location.search).has('notv');
tvLayers.forEach((q) => { q.visible = tvOn; });
// Darren (2026-12-19): the neighbourhood and the tunnel keep their colour (static only); level 4 (the plain) is in colour too (my choice; the old pool maze was sepia)
function applyTvLook() {
  const colour = !!(L && L.tvColour);
  tvTint.uniforms.sepia.value = tvSnow.uniforms.sepia.value = colour ? 0 : 1;
  if (desktop) renderer.domElement.style.filter = !tvOn ? '' : colour ? 'contrast(1.06) blur(0.5px)' : 'grayscale(1) sepia(0.65) contrast(1.12) blur(0.5px)';
}

// ---------------------------------------------------------------- collision
const _cp = new THREE.Vector3();
// Pushes a sphere out of every box it overlaps. Returns true on hit; outCorr is the summed push.
let groundAt = null;   // set per level when the floor is a heightfield
function collideSphere(center, r, outCorr, outNormal) {
  outCorr.set(0, 0, 0);
  let hit = false;
  for (const b of colliders) {
    if (center.x < b.min.x - r || center.x > b.max.x + r ||
        center.y < b.min.y - r || center.y > b.max.y + r ||
        center.z < b.min.z - r || center.z > b.max.z + r) continue;
    _cp.copy(center).clamp(b.min, b.max);
    const dx = center.x - _cp.x, dy = center.y - _cp.y, dz = center.z - _cp.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-10) {
      const d = Math.sqrt(d2), k = (r - d) / d;
      outCorr.x += dx * k; outCorr.y += dy * k; outCorr.z += dz * k;
    } else { // centre inside the box: leave by the nearest face
      const opts = [
        [b.max.x - center.x + r, 0], [-(center.x - b.min.x + r), 0],
        [b.max.y - center.y + r, 1], [-(center.y - b.min.y + r), 1],
        [b.max.z - center.z + r, 2], [-(center.z - b.min.z + r), 2],
      ];
      let best = opts[0];
      for (const o of opts) if (Math.abs(o[0]) < Math.abs(best[0])) best = o;
      outCorr.setComponent(best[1], outCorr.getComponent(best[1]) + best[0]);
    }
    hit = true;
  }
  if (groundAt) { // smooth heightfield floor (level 4's hill)
    const e = 0.15, h = groundAt(center.x, center.z);
    if (center.y - r < h + 0.05 && center.y > h - 0.7) {     // (not if you're well underneath it, e.g. under a slide)
      const g = (x, z) => { const v = groundAt(x, z); return v < h - 2 ? h : v; };   // edges of a slide: treat as flat
      _gn.set(g(center.x - e, center.z) - g(center.x + e, center.z), 2 * e,
        g(center.x, center.z - e) - g(center.x, center.z + e)).normalize();
      const pen = (h - center.y) * _gn.y + r;
      if (pen > 0) { outCorr.addScaledVector(_gn, pen); hit = true; }
    }
  }
  if (hit && outNormal) outNormal.copy(outCorr).normalize();
  return hit;
}
const _gn = new THREE.Vector3();

const _ray = new THREE.Ray();
const _hitP = new THREE.Vector3();
function lineOfSight(from, to) {
  const dist = from.distanceTo(to);
  _ray.origin.copy(from);
  _ray.direction.copy(to).sub(from).normalize();
  for (const b of colliders) {
    if (_ray.intersectBox(b, _hitP) && from.distanceTo(_hitP) < dist - 0.3) return false;
  }
  return true;
}

// ---------------------------------------------------------------- player physics
const velocity = new THREE.Vector3();
const velHist = [];
const _move = new THREE.Vector3(), _d = new THREE.Vector3(), _corr = new THREE.Vector3(), _nrm = new THREE.Vector3();
const _head = new THREE.Vector3(), _body = new THREE.Vector3(), _tmp = new THREE.Vector3();
let grounded = false;

function handWorld(h, out) {
  return out.copy(h.local).applyQuaternion(rig.quaternion).add(rig.position);
}

// Hand push locomotion. Exported on window for the test harness.
function stepHands(dt) {
  _move.set(0, 0, 0);
  let n = 0;
  for (const h of hands) {
    if (!h.has) continue;
    h.local.copy(h.grip.position);
    if (h.stuck) {
      // how far the real hand moved this frame, in world space
      _d.copy(h.local).sub(h.prevLocal).applyQuaternion(rig.quaternion);
      const away = _d.dot(h.normal);
      if (away > 0) _d.addScaledVector(h.normal, -away); // lifting off never drags you
      _move.sub(_d);
      n++;
    } else {
      handWorld(h, h.world);
      if (collideSphere(h.world, T.handRadius, _corr, _nrm)) {
        _move.add(_corr);
        n++;
        h.stuck = true;
        h.normal.copy(_nrm);
        const speed = velocity.length() + _d.copy(h.local).sub(h.prevLocal).length() / dt;
        haptic(h, 0.15 + speed * 0.08, 25);
        sfx.tap(speed, h.world);
      }
    }
    h.prevLocal.copy(h.local);
  }

  if (n > 0) {
    _move.divideScalar(n);
    rig.position.add(_move);
    velHist.push(_tmp.copy(_move).divideScalar(dt).clone());
    if (velHist.length > T.velFrames) velHist.shift();
    velocity.set(0, 0, 0);
    for (const v of velHist) velocity.add(v);
    velocity.divideScalar(velHist.length);
  } else {
    velHist.length = 0;
    velocity.y = Math.max(velocity.y - T.gravity * dt, -15);
    velocity.multiplyScalar(1 - T.airDrag * dt);
    rig.position.addScaledVector(velocity, dt);
  }

  // release hands that have left their surface
  for (const h of hands) {
    if (!h.stuck) continue;
    handWorld(h, h.world);
    if (!collideSphere(h.world, T.handRadius + T.releaseMargin, _corr)) {
      h.stuck = false;
      if (!hands.some((o) => o.stuck)) {
        velocity.multiplyScalar(T.flingBoost);
        if (velocity.length() > T.maxSpeed) velocity.setLength(T.maxSpeed);
      }
    }
  }
  return n;
}

function resolveBody(dt, handContacts) {
  grounded = false;
  for (let pass = 0; pass < 2; pass++) {
    for (const [drop, r] of [[0, T.headRadius], [T.bodyDrop, T.bodyRadius]]) {
      camera.getWorldPosition(_head);
      _body.set(_head.x, _head.y - drop, _head.z);
      if (collideSphere(_body, r, _corr, _nrm)) {
        rig.position.add(_corr);
        rig.updateMatrixWorld(true);
        const vn = velocity.dot(_nrm);
        if (vn < 0) velocity.addScaledVector(_nrm, -vn);
        if (_nrm.y > 0.6) grounded = true;
      }
    }
  }
  if (grounded && !handContacts) {
    const f = Math.max(0, 1 - T.groundFriction * dt);
    velocity.x *= f; velocity.z *= f;
  }
}

// ---------------------------------------------------------------- desktop test controls
const keys = {};
let desktop = false, yaw = 0, pitch = 0;
addEventListener('keydown', (e) => { keys[e.code] = true; });
addEventListener('keyup', (e) => { keys[e.code] = false; });
renderer.domElement.addEventListener('click', () => { if (desktop && state === 'playing') renderer.domElement.requestPointerLock(); });
addEventListener('mousemove', (e) => {
  if (!desktop || document.pointerLockElement !== renderer.domElement) return;
  yaw -= e.movementX * 0.0022;
  pitch = clamp(pitch - e.movementY * 0.0022, -1.4, 1.4);
});

function stepDesktop(dt) {
  rig.rotation.y = yaw;
  camera.rotation.x = pitch;
  const f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
  const s = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  const sp = keys.ShiftLeft ? 5 : 3.2;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const want = new THREE.Vector3(fx * f + Math.cos(yaw) * s, 0, fz * f - Math.sin(yaw) * s);
  if (want.lengthSq() > 0) want.setLength(sp);
  const k = grounded ? 1 : 0.15;
  velocity.x += (want.x - velocity.x) * Math.min(1, 10 * dt * k);
  velocity.z += (want.z - velocity.z) * Math.min(1, 10 * dt * k);
  if (keys.Space && grounded) velocity.y = 4.2;
  velocity.y = Math.max(velocity.y - T.gravity * dt, -15);
  rig.position.addScaledVector(velocity, dt);
}

// ---------------------------------------------------------------- snap turn
let turnLatch = false;
function stepTurn() {
  const right = hands.find((h) => h.has && h.handedness === 'right');
  const ax = right && right.gamepad && right.gamepad.axes ? (right.gamepad.axes[2] || 0) : 0;
  if (Math.abs(ax) < 0.3) { turnLatch = false; return; }
  if (turnLatch || Math.abs(ax) < 0.75) return;
  turnLatch = true;
  camera.getWorldPosition(_head);
  const ang = -Math.sign(ax) * T.snapTurn;
  rig.position.sub(_head).applyAxisAngle(new THREE.Vector3(0, 1, 0), ang).add(_head);
  rig.rotation.y += ang;
  rig.updateMatrixWorld(true);
  for (const h of hands) { h.stuck = false; }
}

// ---------------------------------------------------------------- audio (all synthesised, no files)
const sfx = (() => {
  let screamBuf = null, screamBus = null;
  let ctx = null, master, wet, musicPanner, stepPanner, noiseBuf, staticGain, droneGain, hissGain = null, hissPanner, whisperVoices = null;
  let nextNote = 0, noteIdx = 0;
  // an original little lullaby in semitones from A5; null = rest
  const tune = [0, 7, 12, 7, 9, 7, 4, null, 2, 4, 7, 4, 2, 0, null, null,
                0, 7, 12, 14, 12, 9, 7, null, 4, 5, 4, 2, -1, 0, null, null];

  function setPos(p, v) {
    if (p.positionX) { p.positionX.value = v.x; p.positionY.value = v.y; p.positionZ.value = v.z; }
    else p.setPosition(v.x, v.y, v.z);
  }
  function panner() {
    const p = ctx.createPanner();
    p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 1.5; p.rolloffFactor = 1.1; p.maxDistance = 60;
    return p;
  }
  function init() {
    if (ctx) { ctx.resume(); return; }
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
    // cheap echo "reverb"
    wet = ctx.createGain(); wet.gain.value = 0.5;
    const dl = ctx.createDelay(1); dl.delayTime.value = 0.27;
    const fb = ctx.createGain(); fb.gain.value = 0.45;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
    wet.connect(dl); dl.connect(lp); lp.connect(fb); fb.connect(dl); lp.connect(master);

    // Darren's scream (2026-12-19): the first second of his scream recording with reverb baked in
    // (assets/scream.mp3), played VERY loud: its own bus skips the master volume, is driven hot into a
    // fast compressor/limiter and goes straight to the speakers.
    screamBus = ctx.createGain(); screamBus.gain.value = 5;   // Darren asked for it louder again
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -1; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.12;
    screamBus.connect(lim); lim.connect(ctx.destination);
    fetch('assets/scream.mp3').then((r) => r.arrayBuffer()).then((ab) => ctx.decodeAudioData(ab)).then((buf) => { screamBuf = buf; }).catch(() => {});

    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // low drone
    droneGain = ctx.createGain(); droneGain.gain.value = 0.045;
    const dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 260;
    [55, 55.35, 82.6].forEach((f) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(dlp); o.start(); });
    dlp.connect(droneGain); droneGain.connect(master);

    // static that rises when it is close and you are looking at it
    const ns = ctx.createBufferSource(); ns.buffer = noiseBuf; ns.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 0.7;
    staticGain = ctx.createGain(); staticGain.gain.value = 0;
    ns.connect(bp); bp.connect(staticGain); staticGain.connect(master); ns.start();

    musicPanner = panner(); musicPanner.connect(master); musicPanner.connect(wet);
    stepPanner = panner(); stepPanner.refDistance = 2; stepPanner.connect(master);
    nextNote = ctx.currentTime + 0.5;
  }

  function note(freq, t, gain, dest) {
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = freq;
    o2.type = 'sine'; o2.frequency.value = freq * 3.01;
    const g2 = ctx.createGain(); g2.gain.value = 0.12;
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(dest);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
    o.start(t); o2.start(t); o.stop(t + 1.5); o2.stop(t + 1.5);
  }

  function burst(t, dur, freq, gain, dest, q = 1) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest || master);
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  return {
    init,
    get ready() { return !!ctx; },
    listener(cam) {
      if (!ctx) return;
      const L = ctx.listener;
      const p = cam.getWorldPosition(new THREE.Vector3());
      const f = cam.getWorldDirection(new THREE.Vector3());
      const u = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion()));
      if (L.positionX) {
        L.positionX.value = p.x; L.positionY.value = p.y; L.positionZ.value = p.z;
        L.forwardX.value = f.x; L.forwardY.value = f.y; L.forwardZ.value = f.z;
        L.upX.value = u.x; L.upY.value = u.y; L.upZ.value = u.z;
      } else { L.setPosition(p.x, p.y, p.z); L.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }
    },
    // music box plays from the nearest unfound box; pitch sours as the watcher closes in
    music(pos, threat) {
      if (!ctx) return;
      if (pos) setPos(musicPanner, pos);
      while (nextNote < ctx.currentTime + 0.12) {
        const n = tune[noteIdx % tune.length];
        noteIdx++;
        if (n !== null && pos) {
          const sour = 1 - threat * 0.1 + (Math.random() - 0.5) * threat * 0.04;
          note(880 * Math.pow(2, n / 12) * sour, nextNote, 0.22, musicPanner);
        }
        nextNote += 0.4 + threat * 0.15;
      }
    },
    threat(threat, seen) {
      if (!ctx) return;
      staticGain.gain.setTargetAtTime(seen ? threat * threat * 0.12 : 0, ctx.currentTime, 0.1);
      droneGain.gain.setTargetAtTime(0.045 + threat * 0.06, ctx.currentTime, 0.3);
    },
    // the stalker is made of static: you can hear it hiss when it's near
    hiss(pos, level) {
      if (!ctx) return;
      if (!hissGain) {
        const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
        const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1500;
        hissGain = ctx.createGain(); hissGain.gain.value = 0;
        hissPanner = panner(); hissPanner.refDistance = 1;
        s.connect(hp); hp.connect(hissGain); hissGain.connect(hissPanner); hissPanner.connect(master); s.start();
      }
      if (pos) setPos(hissPanner, pos);
      hissGain.gain.setTargetAtTime(pos ? 0.05 + level * 0.25 : 0, ctx.currentTime, 0.2);
    },
    // whispering voices: noise shaped by two moving formant filters into breathy syllables, in short
    // phrases from random spots around your head. level 0 = silent, 1 = loud and close.
    whisper(level, head) {
      if (!ctx) return;
      if (!whisperVoices) {
        whisperVoices = [];
        for (let i = 0; i < 4; i++) {
          const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
          src.playbackRate.value = 0.9 + Math.random() * 0.2;
          const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.Q.value = 6;
          const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.Q.value = 9;
          const sh = ctx.createBiquadFilter(); sh.type = 'highpass'; sh.frequency.value = 3800;
          const mix = ctx.createGain(); mix.gain.value = 1;
          const env = ctx.createGain(); env.gain.value = 0;        // syllables
          const shEnv = ctx.createGain(); shEnv.gain.value = 0;    // 's' and 'sh' sounds
          const vol = ctx.createGain(); vol.gain.value = 0;        // overall loudness (distance to the door)
          const pan = panner(); pan.refDistance = 0.6;
          src.connect(f1); src.connect(f2); f1.connect(mix); f2.connect(mix); mix.connect(env);
          src.connect(sh); sh.connect(shEnv);
          env.connect(vol); shEnv.connect(vol); vol.connect(pan); pan.connect(master); vol.connect(wet);
          src.start(ctx.currentTime + Math.random());
          whisperVoices.push({ f1, f2, env, shEnv, vol, pan, next: ctx.currentTime + Math.random() * 2 });
        }
      }
      const now = ctx.currentTime;
      const VOWELS = [[700, 1200], [400, 2200], [300, 900], [550, 1800], [350, 2600], [600, 1000]];
      for (const v of whisperVoices) {
        v.vol.gain.setTargetAtTime(level > 0.01 ? level * 1.6 : 0, now, level > 0.01 ? 0.3 : 0.04);
        if (level <= 0.01 || now < v.next - 0.05) continue;
        // a new phrase from somewhere around you (closer when it's louder)
        if (head) {
          const a = Math.random() * Math.PI * 2, r = 3.5 - level * 2.6;
          setPos(v.pan, { x: head.x + Math.cos(a) * r, y: head.y + (Math.random() - 0.4) * 0.8, z: head.z + Math.sin(a) * r });
        }
        let t = Math.max(now, v.next);
        const n = 3 + ((Math.random() * 6) | 0);
        for (let k = 0; k < n; k++) {
          const [a1, a2] = VOWELS[(Math.random() * VOWELS.length) | 0];
          const len = 0.07 + Math.random() * 0.16;
          v.f1.frequency.setTargetAtTime(a1 * (0.9 + Math.random() * 0.25), t, 0.02);
          v.f2.frequency.setTargetAtTime(a2 * (0.9 + Math.random() * 0.25), t, 0.02);
          if (Math.random() < 0.3) {                             // a hissed consonant first
            v.shEnv.gain.setTargetAtTime(0.35, t, 0.01); v.shEnv.gain.setTargetAtTime(0, t + 0.06, 0.02);
            t += 0.07;
          }
          v.env.gain.setTargetAtTime(0.9, t, 0.015);
          v.env.gain.setTargetAtTime(0, t + len, 0.03);
          t += len + 0.03 + Math.random() * 0.06;
        }
        v.next = t + 0.4 + Math.random() * (2.2 - level * 1.5);   // shorter pauses as it gets louder
      }
    },
    // a burst of eerie laughter ("ha-ha-ha-ha") from a point in space: a buzzy voice at `pitch` Hz pushed through
    // "ah" vowel formants, chopped into syllables that slide down in pitch, with breath noise (the tunnel, Darren)
    laugh(pos, vol, pitch) {
      if (!ctx) return;
      const t = ctx.currentTime, n = 4 + Math.floor(Math.random() * 5), step = 0.17 + Math.random() * 0.06;
      const out = ctx.createGain(); out.gain.value = 0;
      const pan = panner(); pan.refDistance = 2; setPos(pan, pos);
      out.connect(pan); pan.connect(master); out.connect(wet);
      const formants = [[800, 6, 1], [1150, 8, 0.6], [2600, 10, 0.25]].map(([f, q, gn]) => {
        const b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f * (pitch > 250 ? 1.15 : 1); b.Q.value = q;
        const g = ctx.createGain(); g.gain.value = gn * 3; b.connect(g); g.connect(out); return b;
      });
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      const vib = ctx.createOscillator(); vib.frequency.value = 6; const vg = ctx.createGain(); vg.gain.value = pitch * 0.03;
      vib.connect(vg); vg.connect(o.frequency);
      const nz = ctx.createBufferSource(); nz.buffer = noiseBuf; nz.loop = true;
      const ng = ctx.createGain(); ng.gain.value = 0.35;
      nz.connect(ng);
      for (const f of formants) { o.connect(f); ng.connect(f); }
      for (let i = 0; i < n; i++) {
        const ti = t + i * step, f0 = pitch * (1.12 - i * 0.04) * (0.95 + Math.random() * 0.1);
        o.frequency.setValueAtTime(f0 * 1.08, ti); o.frequency.exponentialRampToValueAtTime(f0 * 0.85, ti + step * 0.8);
        out.gain.setValueAtTime(0.0001, ti);
        out.gain.exponentialRampToValueAtTime(vol * (1 - i * 0.06), ti + 0.025);
        out.gain.exponentialRampToValueAtTime(0.0001, ti + step * 0.85);
      }
      const end = t + n * step + 0.1;
      o.start(t); vib.start(t); nz.start(t); o.stop(end); vib.stop(end); nz.stop(end);
    },
    step(pos) {
      if (!ctx) return;
      setPos(stepPanner, pos);
      const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.22);
      g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.connect(g); g.connect(stepPanner); o.start(t); o.stop(t + 0.35);
      burst(t, 0.08, 400, 0.15, stepPanner);
    },
    heartbeat(level) {
      if (!ctx) return;
      const t = ctx.currentTime;
      [0, 0.18].forEach((off, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.setValueAtTime(60, t + off); o.frequency.exponentialRampToValueAtTime(35, t + off + 0.15);
        g.gain.setValueAtTime(level * (i ? 0.6 : 1), t + off); g.gain.exponentialRampToValueAtTime(0.0001, t + off + 0.2);
        o.connect(g); g.connect(master); o.start(t + off); o.stop(t + off + 0.25);
      });
    },
    tap(speed) {
      if (!ctx) return;
      burst(ctx.currentTime, 0.05, 900 + Math.random() * 300, clamp(0.04 + speed * 0.05, 0.04, 0.35));
    },
    chime() {
      if (!ctx) return;
      [0, 4, 7, 12, 16].forEach((n, i) => note(1046 * Math.pow(2, n / 12), ctx.currentTime + i * 0.09, 0.2, wet));
      [0, 4, 7, 12, 16].forEach((n, i) => note(1046 * Math.pow(2, n / 12), ctx.currentTime + i * 0.09, 0.15, master));
    },
    // a slow wooden door creak: a scratchy low tone that wobbles in pitch
    creak(pos) {
      if (!ctx) return;
      const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain(), bp = ctx.createBiquadFilter();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(70, t);
      for (let i = 1; i <= 8; i++) o.frequency.linearRampToValueAtTime(60 + Math.random() * 90, t + i * 0.09);
      bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 3;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.05);
      g.gain.setValueAtTime(0.35, t + 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
      const pan = panner(); if (pos) setPos(pan, pos);
      o.connect(bp); bp.connect(g); g.connect(pan); pan.connect(master);
      o.start(t); o.stop(t + 0.9);
    },
    // one music-box note at a place (level 8's warped birthday song); semi = semitones from C6
    boxNote(semi, pos, gain = 0.5) {
      if (!ctx) return;
      const pan = panner(); pan.refDistance = 4; pan.rolloffFactor = 0.6; if (pos) setPos(pan, pos);
      pan.connect(master); pan.connect(wet);
      note(1046.5 * Math.pow(2, semi / 12), ctx.currentTime + 0.01, gain, pan);
      setTimeout(() => pan.disconnect(), 2500);
    },
    // a balloon popping: a sharp crack and a puff
    pop(pos) {
      if (!ctx) return;
      const pan = panner(); if (pos) setPos(pan, pos); pan.connect(master); pan.connect(wet);
      const t = ctx.currentTime;
      burst(t, 0.09, 1800, 1.4, pan, 0.6); burst(t, 0.25, 500, 0.4, pan, 0.8);
      setTimeout(() => pan.disconnect(), 1500);
    },
    // a candle being blown out
    puff(pos) {
      if (!ctx) return;
      const pan = panner(); if (pos) setPos(pan, pos); pan.connect(master);
      burst(ctx.currentTime, 0.35, 700, 0.35, pan, 0.5);
      setTimeout(() => pan.disconnect(), 1200);
    },
    // a looping music file (level 6's piano); returns a stop() function
    loopFile(url, vol = 0.8) {
      if (!ctx) return () => {};
      const g = ctx.createGain(); g.gain.value = vol; g.connect(master);
      let src = null, stopped = false;
      fetch(url).then((r) => r.arrayBuffer()).then((ab) => ctx.decodeAudioData(ab)).then((buf) => {
        if (stopped) return;
        src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; src.connect(g); src.start();
      }).catch(() => {});
      return () => { stopped = true; if (src) { try { src.stop(); } catch (e) { /* */ } } g.disconnect(); };
    },
    // play Darren's scream; near (or no pos) it is full blast, far away it still carries a long way
    screamClip(pos) {
      if (!ctx || !screamBuf) return false;
      const src = ctx.createBufferSource(); src.buffer = screamBuf;
      src.playbackRate.value = 0.96 + Math.random() * 0.08;
      if (pos) {
        const pan = panner(); pan.refDistance = 12; pan.rolloffFactor = 0.6; pan.maxDistance = 200;
        setPos(pan, pos); src.connect(pan); pan.connect(screamBus);
      } else src.connect(screamBus);
      src.start();
      return true;
    },
    scream() {
      if (!ctx) return;
      if (this.screamClip()) return;
      const t = ctx.currentTime, g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.32, t + 0.05);
      g.gain.setValueAtTime(0.32, t + 0.9); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
      g.connect(master);
      [310, 333, 467, 702].forEach((f) => {
        const o = ctx.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 2.6, t + 1.2);
        o.connect(g); o.start(t); o.stop(t + 1.7);
      });
      burst(t, 1.4, 3000, 0.5, g, 0.4);
    },
    // a long, ragged, human-sounding shriek (the black room's door). Three detuned buzzy voices sweep up into a
    // trembling high note, roughened, distorted and pushed through scream-like vowel formants, then crack and die.
    bloodScream(pos) {
      if (!ctx) return;
      if (this.screamClip(pos)) return;
      const t = ctx.currentTime, D = 2.9;
      const out = ctx.createGain();
      out.gain.setValueAtTime(0.0001, t);
      out.gain.exponentialRampToValueAtTime(0.9, t + 0.12);
      out.gain.setValueAtTime(0.9, t + D - 0.7);
      out.gain.exponentialRampToValueAtTime(0.0001, t + D);
      const pan = panner(); pan.refDistance = 2.5;
      if (pos) setPos(pan, pos);
      out.connect(pan); pan.connect(master); out.connect(wet);
      // vowel formants ("aaee") that slide a little as the mouth opens
      const formants = [[1050, 1350, 5], [2300, 2900, 7], [3500, 3700, 9]].map(([a, b, q]) => {
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q;
        f.frequency.setValueAtTime(a, t); f.frequency.linearRampToValueAtTime(b, t + 0.5);
        f.connect(out); return f;
      });
      const shaper = ctx.createWaveShaper();
      const curve = new Float32Array(1024);
      for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(x * 4); }
      shaper.curve = curve;
      const rough = ctx.createGain(); rough.gain.value = 0.6;            // throat roughness: fast wobble in loudness
      const am = ctx.createOscillator(); am.frequency.value = 62;
      const amDepth = ctx.createGain(); amDepth.gain.value = 0.4;
      am.connect(amDepth); amDepth.connect(rough.gain);
      rough.connect(shaper);
      formants.forEach((f) => shaper.connect(f));
      const vib = ctx.createOscillator(); vib.frequency.value = 7;         // shaky vibrato
      const vibDepth = ctx.createGain(); vibDepth.gain.value = 35;
      vib.connect(vibDepth);
      [1, 1.012, 0.991].forEach((k) => {
        const o = ctx.createOscillator(); o.type = 'sawtooth';
        const f = o.frequency;
        f.setValueAtTime(380 * k, t);
        f.exponentialRampToValueAtTime(980 * k, t + 0.28);               // the leap up
        f.linearRampToValueAtTime(1040 * k, t + 1.6);
        f.exponentialRampToValueAtTime(1250 * k, t + 1.75);              // voice cracks higher
        f.exponentialRampToValueAtTime(700 * k, t + D);                  // and falls apart
        vibDepth.connect(f);
        o.connect(rough); o.start(t); o.stop(t + D + 0.05);
      });
      am.start(t); vib.start(t); am.stop(t + D + 0.05); vib.stop(t + D + 0.05);
      burst(t, D * 0.9, 4200, 0.35, out, 0.6);                          // breath and rasp
    },
    win() {
      if (!ctx) return;
      [0, 4, 7, 11, 14, 19].forEach((n, i) => note(523 * Math.pow(2, n / 12), ctx.currentTime + i * 0.25, 0.22, wet));
    },
  };
})();


// ---------------------------------------------------------------- game state
let state = 'menu';
let found = 0, time = 0, stateTimer = 0, heartTimer = 0;
const hudEl = document.getElementById('hud');

function updateCount() {
  let txt = L && L.hudText !== undefined ? L.hudText : found < T.memories ? `music boxes ${found}/${T.memories}` : 'find the door';
  if (net && net.code) txt += `${txt ? '\n' : ''}room ${net.code} · ${net.remotes.size + 1} here`;
  for (const h of hands) if (h.hud) h.hud.set([txt]);
  if (desktop && bannerTimer <= 0) hudEl.textContent = txt;
}

function disposeTree(o) {
  o.traverse((c) => { if (c.geometry) c.geometry.dispose(); });
}

// shared-world bookkeeping: the seed each level was built from (so other players can build the same one),
// and how far the endless street has been shifted under us (local position = shared position + wrapOff)
let levelSeed = 0;
const wrapOff = new THREE.Vector3();
function loadLevel(name, withSeed) {
  if (L) { scene.remove(L.root); disposeTree(L.root); if (L.monster) L.monster.group.visible = false; if (L.dispose) L.dispose(); }
  colliders.length = 0;
  seed = withSeed !== undefined ? withSeed | 0 : (seed * 16807 + 12345) | 0;
  const mod = bare ? null : tryMod && tryMod.base === name ? tryMod : gameMods[name];
  if (mod || bare) seed = 20261222;                         // a changed level is laid out the same way every time, so the changes fit it
  levelSeed = seed;
  wrapOff.set(0, 0, 0);
  const added = /^map(\d+)$/.exec(name);                    // 'map0' is level 10
  L = added ? buildCustomLevel(gameMaps[added[1]], +added[1]) : name === 'custom' ? buildCustomLevel(customMap) : name === 'nursery' ? buildNurseryLevel() : name === 'party' ? buildPartyLevel() : name === 'hill' ? buildHillLevel() : name === 'bench' ? buildBenchLevel() : name === 'field' ? buildFieldLevel() : name === 'plain' ? buildPlainLevel() : name === 'tunnel' ? buildTunnel() : name === 'void' ? buildVoid() : buildNeighbourhood();
  if (mod) applyMod(L, mod);
  if (tryMod) L.onFinished = customDone;
  scene.add(L.root);
  groundAt = L.groundAt || null;
  L.env();
  flashlight.visible = !!L.flashlight;
  omen.visible = false;
  applyTvLook();
  if (L.monster) L.monster.group.visible = true;
  levelName = name;
}
let levelName = 'neighbourhood';
let levelTime = 0;

function resetGame() {
  found = 0;
  for (const m of L.memories) { m.taken = false; m.group.visible = true; m.group.position.copy(m.base); }
  rig.position.set(L.start.x, L.start.y + 0.2, L.start.z);
  if (skyDrop) { skyDrop = false; rig.position.y += 40; }
  if (L.startDrop) rig.position.y += L.startDrop;            // level 6: you drop into the ball pit   // caught on level 4: you fall back into level 1 from the sky
  yaw = L.startYaw;
  rig.rotation.set(0, L.startYaw, 0);
  velocity.set(0, 0, 0); velHist.length = 0;
  for (const h of hands) h.stuck = false;
  const M = L.monster;
  rig.updateMatrixWorld(true);
  levelTime = 0;
  if (M) { M.timer = T.watcherGrace; M.dist = 99; M.seen = false; L.placeMonsterFar(20); }
  L.exitGlow.opacity = 0;
  if (L.exitPanel) L.exitPanel.material.color.set(0xd8d0e0);
  fade.material.opacity = 0;
  state = 'playing'; stateTimer = 0;
  updateCount();
  say(L.intro, 7);
}

function nearestMemory(p) {
  let best = null, bd = Infinity;
  for (const m of L.memories) {
    if (m.taken) continue;
    const d = m.group.position.distanceToSquared(p);
    if (d < bd) { bd = d; best = m; }
  }
  return best;
}

const _wdir = new THREE.Vector3(), _fwd = new THREE.Vector3(), _wHead = new THREE.Vector3();
function stepMonster(dt) {
  if (L.stepMonster) return L.stepMonster(dt);
  const M = L.monster, w = M.group;
  camera.getWorldPosition(_head);
  _wHead.copy(w.position); _wHead.y = M.headY;
  M.dist = Math.hypot(_head.x - w.position.x, _head.z - w.position.z);

  camera.getWorldDirection(_fwd);
  _wdir.copy(_wHead).sub(_head).normalize();
  const inCone = _fwd.dot(_wdir) > Math.cos(0.75); // ~43° off-centre: roughly what a headset shows
  M.seen = inCone && M.dist < 40 && lineOfSight(_head, _wHead);

  // multiplayer (this player hosts): it hunts whoever is nearest, and freezes while ANYONE is looking at it
  let tx = _head.x, tz = _head.z, td = M.dist, seenByAny = M.seen, self = true;
  if (net) for (const r of net.remotes.values()) {
    if (!r.here) continue;
    const d = Math.hypot(r.head.x - w.position.x, r.head.z - w.position.z);
    if (r.sees) seenByAny = true;
    if (d < td) { td = d; tx = r.head.x; tz = r.head.z; self = false; }
  }
  const dx = tx - w.position.x, dz = tz - w.position.z;
  w.rotation.y = Math.atan2(dx, dz);

  if (M.timer > 0) { M.timer -= dt; return; }
  // Darren (2026-12-19): after 30 s on level 1 it becomes inescapable: looking at it no longer stops it, and it
  // comes at you faster than you can get away, faster and faster
  const relentless = L.name === 'neighbourhood' && levelTime > 30;
  if (!seenByAny || relentless) {
    let sp = T.watcherSpeed + found * T.watcherSpeedPer + Math.min(levelTime / 60, 2.5) * 0.6;
    // Darren (2026-12-19): it never teleports. When it has fallen far behind it just moves faster (only while unseen).
    if (td > 26) sp *= Math.min(4, 1 + (td - 26) / 12);
    if (relentless) sp = Math.max(sp, 8 + (levelTime - 30) * 0.15);
    if (td > 0.01) {
      w.position.x += (dx / td) * sp * dt;
      w.position.z += (dz / td) * sp * dt;
    }
    if (L.groundAt) w.position.y = L.groundAt(w.position.x, w.position.z);
    M.stepTimer -= dt;
    if (M.stepTimer <= 0) { M.stepTimer = 0.75; if (M.dist < 16) sfx.step(_wHead); }
  }
  if (M.dist < T.catchDist && _head.y < 4.6) caught();
}

// multiplayer (someone else hosts): the monster is wherever the host says; we only check if it got us
const _monT = new THREE.Vector3();
function stepMonsterRemote(dt) {
  const M = L.monster, w = M.group;
  camera.getWorldPosition(_head);
  const m = net.mons[levelName];
  const live = m && m.lv === levelName && performance.now() - m.at < 2000;
  if (live) {
    _monT.set(m.x + wrapOff.x, 0, m.z + wrapOff.z);
    wrapNear(_monT, keepRef(w.position, _head));
    if (L.groundAt) _monT.y = L.groundAt(_monT.x, _monT.z);
    if (_monT.distanceTo(w.position) > 3) w.position.copy(_monT); else w.position.lerp(_monT, Math.min(1, dt * 10));
    w.rotation.y = m.ry;
  }
  _wHead.copy(w.position); _wHead.y = M.headY;
  M.dist = Math.hypot(_head.x - w.position.x, _head.z - w.position.z);
  camera.getWorldDirection(_fwd);
  _wdir.copy(_wHead).sub(_head).normalize();
  M.seen = _fwd.dot(_wdir) > Math.cos(0.75) && M.dist < 40 && lineOfSight(_head, _wHead);
  if (live && levelTime > 1.5 && (!L.canCatch || L.canCatch()) && M.dist < T.catchDist && _head.y - w.position.y < 4.6) caught();
}

// in the endless street, pick which copy of a repeating position to show. Use the copy nearest to where the thing is
// already drawn (so it moves smoothly and never jumps a whole block), unless it is far off in the haze anyway.
function keepRef(shown, head) {
  return Math.hypot(shown.x - head.x, shown.z - head.z) < 60 ? shown : head;
}
// in the endless street, bring a shared position to the copy of it nearest `ref`
function wrapNear(v, ref) {
  const t = L && L.tile;
  if (!t) return v;
  v.x -= Math.round((v.x - ref.x) / t) * t;
  v.z -= Math.round((v.z - ref.z) / t) * t;
  return v;
}

// every player is their own person (Darren, 2026-12-19): getting caught or going through a door only happens to
// you; the others carry on where they are. Everyone in the same level shares the same world (same seed per room).
function caught() { if (state !== 'playing') return; doCaught(); }
function finishLevel() { if (state !== 'playing') return; doFinish(); }
function goToLevel(name) { loadLevel(name, net ? net.seedFor(name) : undefined); }

function doCaught() {
  if (state !== 'playing') return;
  const M = L.monster;
  state = 'caught'; stateTimer = 0;
  redWash.visible = false;
  camera.getWorldPosition(_head);
  camera.getWorldDirection(_fwd);
  _fwd.y = 0; _fwd.normalize();
  M.group.position.set(_head.x + _fwd.x * 0.6, _head.y - M.scareY, _head.z + _fwd.z * 0.6);
  M.group.rotation.y = Math.atan2(-_fwd.x, -_fwd.z);
  if (L.groundAt) M.group.position.y = _head.y - M.scareY;
  if (L.onCaught) L.onCaught(); else sfx.scream();
  for (const h of hands) haptic(h, 1, 900);
  say(['it found you.'], 4, '#a0304f');
}

function doFinish() {
  if (state !== 'playing') return;
  state = 'exiting'; stateTimer = 0;
  redWash.visible = false;
  if (L.name === 'void') sfx.heartbeat(1); else if (L.name !== 'field') sfx.win();
  if (L.next === 'end') say(['you woke up.', '...didn\'t you?'], 8);
  else if (L.name === 'tunnel') say([], 1);
  else if (L.name === 'void') say([], 1);
  else say(['the door opens onto somewhere else.'], 4);
}

const _hp = new THREE.Vector3();
function stepPickups() {
  const need = L.need !== undefined ? L.need : T.memories;   // your own maps can have any number of music boxes
  camera.getWorldPosition(_head);
  for (const m of L.memories) {
    if (m.taken) continue;
    m.group.position.y = m.base.y + Math.sin(time * 2 + m.base.x) * 0.06;
    m.group.rotation.y += 0.01;
    m.key.rotation.x += 0.05;
    let got = m.group.position.distanceTo(_head) < 0.7;
    for (const h of hands) if (h.has && handWorld(h, _hp).distanceTo(m.group.position) < 0.35) got = true;
    if (got) {
      m.taken = true; m.group.visible = false; found++;
      sfx.chime();
      for (const h of hands) haptic(h, 0.6, 120);
      updateCount();
      if (found === need) {
        say(L.exitText, 5);
        if (L.exitPanel) L.exitPanel.material.color.set(0xffffff);
      } else say([`${found} / ${need}`], 2);
    }
  }
  if (L.exitAlways || found === need) {
    L.exitGlow.opacity = L.exitMaxOpacity * (0.75 + Math.sin(time * 3) * 0.25);
    let at = L.exitPoint.distanceTo(_head) < 1.0;
    for (const h of hands) if (h.has && handWorld(h, _hp).distanceTo(L.exitPoint) < 0.6) at = true;
    if (at) finishLevel();
  }
}

// ---------------------------------------------------------------- main loop
const clock = new THREE.Clock();
function loop() {
  const dt = Math.min(clock.getDelta(), 1 / 30);
  time += dt;
  if (editor.isOpen) { editor.frame(dt, time); return; }
  staticMat.uniforms.time.value = time;
  stalker.anim(time);
  tvTint.uniforms.time.value = tvSnow.uniforms.time.value = time;

  if (state === 'playing') {
    const inXR = renderer.xr.isPresenting;
    rig.updateMatrixWorld(true);
    let contacts = 0;
    if (inXR) { stepTurn(); contacts = stepHands(dt); } else if (desktop) stepDesktop(dt);
    rig.updateMatrixWorld(true);
    resolveBody(dt, contacts > 0);
    L.wrap();
    if (rig.position.y < -15) { rig.position.set(L.start.x, L.start.y + 1, L.start.z); velocity.set(0, 0, 0); }
    levelTime += dt;
    const M = L.monster;
    if (M) { if (net && !net.ownsMonster()) stepMonsterRemote(dt); else stepMonster(dt); }
    if (L.update) L.update(dt, time);
    stepPickups();

    const threat = M && !(L.friendly && L.friendly()) ? clamp(1 - M.dist / 14, 0, 1) : 0;
    hemi.intensity = L.hemiBase * (1 - threat * 0.35 * (Math.random() < threat * 0.3 ? 1 : 0.3));
    sfx.threat(threat, M ? M.seen : false);
    sfx.hiss(M === stalker ? _wHead : null, threat);
    sfx.whisper(L.whisper ? L.whisper() : 0, _head);
    const nm = nearestMemory(_head);
    sfx.music(L.noMusic ? null : nm ? nm.group.position : (L.exitAlways || found === (L.need !== undefined ? L.need : T.memories) ? L.exitPoint : null), threat);
    heartTimer -= dt;
    if (threat > 0.25 && heartTimer <= 0) { sfx.heartbeat(threat * 0.6); heartTimer = 1.1 - threat * 0.6; }
  } else if (state === 'caught') {
    stateTimer += dt;
    if (L.stepCaught) L.stepCaught(stateTimer);
    else {
      fade.material.color.set(0x000000);
      fade.material.opacity = clamp((stateTimer - 0.9) / 0.5, 0, 1);
    }
    if (stateTimer > (L.caughtHold || 2.6)) {
      if (tryMod && L.onFinished && L.caughtNext && L.caughtNext !== levelName) { L.onFinished(); return; }
      if (L.caughtNext) goToLevel(L.caughtNext);   // level 1: being caught is the way out
      resetGame();
    }
  } else if (state === 'exiting') {
    stateTimer += dt;
    fade.material.color.set(0xffffff);
    if (L.stepExit) L.stepExit(stateTimer);
    fade.material.opacity = L.exitFadeAt !== undefined ? clamp((stateTimer - L.exitFadeAt) / 0.9, 0, 1) : clamp(stateTimer / 2.5, 0, 1);
    if (L.name === 'nursery' && gameMaps.length) L.next = 'map0';     // after level 9 come the maps Darren added
    const hold = L.exitHold || (L.next === 'end' ? 9 : 3.5);
    if (stateTimer > hold) {
      if (L.onFinished) { L.onFinished(); return; }
      const next = L.next === 'end' ? 'neighbourhood' : L.next;
      goToLevel(next); resetGame();
    }
  }
  stepOwnArms();
  if (net) net.tick(dt);

  if (bannerTimer > 0) { bannerTimer -= dt; if (bannerTimer <= 0) { banner.set([]); updateCount(); } }
  for (const c of clouds) { c.position.x += c.userData.v * dt; if (c.position.x > 28) c.position.x = -28; }
  if (L) L.root.traverse((o) => { if (o.userData.water) o.material.map.offset.set(time * 0.03, time * 0.017); });
  if (sun.castShadow) {
    camera.getWorldPosition(_head);
    sun.target.position.set(Math.round(_head.x), 0, Math.round(_head.z));
    const o = L.sunOffset || [-14, 26, 9];
    sun.position.set(sun.target.position.x + o[0], o[1], sun.target.position.z + o[2]);
  }
  sfx.listener(camera);
  renderer.render(scene, camera);
}

// ---------------------------------------------------------------- multiplayer
// Peer-to-peer over WebRTC with PeerJS. The free public PeerJS server only introduces the players
// to each other (no account, nothing to host); after that the game data goes straight between browsers.
// One player hosts: they own the monster and decide when everyone moves to the next level.
// Everyone else sends their head and hands; the host passes them on to the rest.
let net = null;
const NET_PREFIX = 'softhours-v1-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const AV_COLORS = [0xff9ec7, 0x9ecbff, 0xb6f2a8, 0xffd59e, 0xd2a8ff, 0x9ef2e8, 0xffb3a1];
const _np = new THREE.Vector3(), _nq = new THREE.Quaternion();
const arr3 = (v) => [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)];

function peerOptions() {
  const q = new URLSearchParams(location.search);
  const o = { debug: 0 };
  if (q.get('peerhost')) Object.assign(o, { host: q.get('peerhost'), port: Number(q.get('peerport') || 9000), path: '/', secure: false });
  return o;
}

// another player: a pale floating head with two black eyes, a faint body and two hands, in their own colour
// Other players look like a little furry monkey with no legs and thick arms (Darren, 2026-12-19): happy on level 1, sadder on every level after.
// The figure is sized for the push-yourself-along movement: eyes about 0.52 m off the ground (where the game
// already holds your head), no legs, thick long arms reaching to wherever that player's real hands are.
const MOOD_OF = { neighbourhood: 0, tunnel: 1, void: 2, plain: 3, field: 3, bench: 3, hill: 3, party: 0, nursery: 1 };
const monkeyFaces = [0, 1, 2, 3].map((mood) => canvasTex(256, (g, s) => {
  g.clearRect(0, 0, s, s);
  // tan face: two eye patches joined over a big muzzle
  g.fillStyle = '#e9c79c';
  g.beginPath(); g.ellipse(92, 104, 52, 50, 0, 0, 7); g.fill();
  g.beginPath(); g.ellipse(164, 104, 52, 50, 0, 0, 7); g.fill();
  g.beginPath(); g.ellipse(128, 172, 82, 62, 0, 0, 7); g.fill();
  // eyes: big and bright when happy, smaller and droopier as it gets sad
  const eh = [26, 23, 19, 16][mood];
  for (const x of [96, 160]) {
    g.fillStyle = '#1b120c';
    g.beginPath(); g.ellipse(x, 108, 17, eh, 0, 0, 7); g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath(); g.arc(x + 6, 108 - eh * 0.45, 5, 0, 7); g.fill();
    if (mood >= 2) {   // heavy upper eyelids
      g.fillStyle = '#e9c79c';
      g.fillRect(x - 20, 108 - eh - 4, 40, eh * (mood === 2 ? 0.55 : 0.8) + 4);
    }
  }
  // eyebrows: raised and round when happy, slanting into a worried shape when sad
  g.strokeStyle = '#5a3a22'; g.lineWidth = 7; g.lineCap = 'round';
  for (const [x, dir] of [[96, -1], [160, 1]]) {
    g.beginPath();
    if (mood === 0) { g.moveTo(x - 18, 70); g.quadraticCurveTo(x, 56, x + 18, 70); }
    else { const t = [0, 6, 12, 18][mood]; g.moveTo(x - 18, 68 + (dir < 0 ? t : -t)); g.lineTo(x + 18, 68 + (dir < 0 ? -t : t)); }
    g.stroke();
  }
  // nostrils
  g.fillStyle = '#7a5236';
  g.beginPath(); g.ellipse(118, 150, 5, 4, 0, 0, 7); g.fill();
  g.beginPath(); g.ellipse(138, 150, 5, 4, 0, 0, 7); g.fill();
  // mouth: a big open grin, then a smile, then flat, then a deep frown
  g.strokeStyle = '#5a2a1a'; g.lineWidth = 7;
  if (mood === 0) {
    g.fillStyle = '#6b1e1e';
    g.beginPath(); g.moveTo(84, 176); g.quadraticCurveTo(128, 236, 172, 176); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#ff8fa0'; g.beginPath(); g.ellipse(128, 206, 18, 9, 0, 0, 7); g.fill();
  } else {
    const c = [0, 20, 0, -26][mood];
    g.beginPath(); g.moveTo(96, 190 - c * 0.3); g.quadraticCurveTo(128, 190 + c, 160, 190 - c * 0.3); g.stroke();
  }
  // tears on the last level
  if (mood === 3) {
    g.fillStyle = '#7fc8ff';
    for (const x of [86, 170]) { g.beginPath(); g.moveTo(x, 122); g.quadraticCurveTo(x - 9, 146, x, 152); g.quadraticCurveTo(x + 9, 146, x, 122); g.fill(); }
  }
}, false));

// fur for the monkey (Darren): thousands of short wavy strands in browns, tiles seamlessly
const FUR_TEX = canvasTex(256, (g, s) => {
  g.fillStyle = '#6e4226'; g.fillRect(0, 0, s, s);
  const cols = ['#5a321b', '#4a2814', '#86553a', '#93613f', '#3d2010', '#7a4a2a'];
  g.lineCap = 'round';
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * s, y = Math.random() * s, len = 5 + Math.random() * 9;
    const a = Math.PI / 2 + (Math.random() - 0.5) * 0.9;
    g.strokeStyle = cols[i % cols.length]; g.lineWidth = 0.8 + Math.random() * 1.4;
    for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) {
      if (x + ox < -15 || x + ox > s + 15 || y + oy < -15 || y + oy > s + 15) continue;
      g.beginPath(); g.moveTo(x + ox, y + oy);
      g.quadraticCurveTo(x + ox + Math.cos(a + 0.4) * len * 0.5, y + oy + Math.sin(a + 0.4) * len * 0.5, x + ox + Math.cos(a) * len, y + oy + Math.sin(a) * len);
      g.stroke();
    }
  }
});

// A two-part monkey arm with an elbow (Darren): upper arm and forearm meet at a ball joint. Each frame set(S, H, pole)
// solves where the elbow goes (two-bone IK) so the hand lands on H, the elbow bending out towards `pole`.
const ARM_A = 0.3, ARM_B = 0.3;
function makeMonkeyArm(furMat, jointMat) {
  const g = new THREE.Group();
  const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.052, 1, 12), furMat);
  const fore = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.046, 1, 12), furMat);
  const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 9), jointMat);
  const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.066, 12, 9), jointMat);
  g.add(upper, fore, elbow, shoulder);
  g.visible = false;
  scene.add(g);
  const _d = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Vector3(), _m = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
  const bone = (mesh, a, b) => {
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.scale.set(1, Math.max(0.02, a.distanceTo(b)), 1);
    mesh.quaternion.setFromUnitVectors(_up, _m.copy(b).sub(a).normalize());
  };
  return {
    group: g,
    set(S, H, pole) {
      _d.copy(H).sub(S);
      const dist = _d.length();
      _d.divideScalar(dist || 1);
      if (dist >= ARM_A + ARM_B - 0.005) {            // fully reached out: a straight arm, stretched if it has to be
        _e.copy(S).addScaledVector(_d, dist * ARM_A / (ARM_A + ARM_B));
      } else {
        const dd = Math.max(dist, 0.05);
        const x = (ARM_A * ARM_A - ARM_B * ARM_B + dd * dd) / (2 * dd);
        const h = Math.sqrt(Math.max(0, ARM_A * ARM_A - x * x));
        _p.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize();
        _e.copy(S).addScaledVector(_d, x).addScaledVector(_p, h);
      }
      bone(upper, S, _e); bone(fore, _e, H);
      elbow.position.copy(_e); shoulder.position.copy(S);
    },
  };
}

// your own monkey arms (Darren: you can see them): shoulders just under and beside your head, elbows bending out
const ownFur = new THREE.MeshLambertMaterial({ map: FUR_TEX, color: 0xffffff });
const ownArmFur = new THREE.MeshLambertMaterial({ map: FUR_TEX.clone(), color: 0xffffff });
ownArmFur.map.repeat.set(1, 3); ownArmFur.map.needsUpdate = true;
const ownArms = [0, 1].map(() => makeMonkeyArm(ownArmFur, ownFur));
const _oc = new THREE.Vector3(), _of = new THREE.Vector3(), _os = new THREE.Vector3(), _oh = new THREE.Vector3(), _op = new THREE.Vector3();
function stepOwnArms() {
  const vr = renderer.xr.isPresenting && state !== 'menu';
  camera.getWorldPosition(_oc);
  camera.getWorldDirection(_of); _of.y = 0;
  if (_of.lengthSq() < 1e-6) _of.set(0, 0, -1);
  _of.normalize();
  const rx = -_of.z, rz = _of.x;                      // your right, flat on the ground
  for (const h of hands) {
    const arm = ownArms[hands.indexOf(h)];
    const show = !!((vr || h.forceShow) && h.has);   // (a bare null here left an arm standing at the origin on desktop)
    arm.group.visible = show;
    if (!show) continue;
    const side = h.handedness === 'left' ? -1 : h.handedness === 'right' ? 1 : (hands.indexOf(h) ? 1 : -1);
    _os.set(_oc.x + rx * 0.17 * side + _of.x * 0.02, _oc.y - 0.2, _oc.z + rz * 0.17 * side + _of.z * 0.02);
    h.mitt.getWorldPosition(_oh);
    _op.set(rx * side - _of.x * 0.3, -0.7, rz * side - _of.z * 0.3);
    arm.set(_os, _oh, _op);
  }
}

function makeAvatar(i) {
  const col = AV_COLORS[i % AV_COLORS.length];
  const fur = new THREE.MeshLambertMaterial({ map: FUR_TEX, color: 0xffffff });
  const furArm = new THREE.MeshLambertMaterial({ map: FUR_TEX.clone(), color: 0xffffff });
  furArm.map.repeat.set(1, 3); furArm.map.needsUpdate = true;
  const tan = new THREE.MeshLambertMaterial({ color: 0xe0b98c });
  // head (faces -z like the player's view)
  const head = new THREE.Group();
  head.add(new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 16), fur));
  const faceMat = new THREE.MeshLambertMaterial({ map: monkeyFaces[0], transparent: true, alphaTest: 0.3 });
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.1335, 24, 16, Math.PI * 1.5 - 0.95, 1.9, Math.PI / 2 - 0.85, 1.75), faceMat);
  head.add(face);
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 9), fur);
    ear.scale.set(0.5, 1, 1); ear.position.set(sx * 0.135, 0.01, 0);
    const inner = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), tan);
    inner.scale.set(0.4, 1, 1); inner.position.set(sx * 0.15, 0.01, 0);
    head.add(ear, inner);
  }
  // body: round furry torso with a tan belly, a collar in this player's colour
  const body = new THREE.Group();
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.17, 18, 14), fur);
  torso.scale.set(1, 1.05, 0.85); torso.position.y = -0.3;
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), tan);
  belly.scale.set(1, 1.1, 0.5); belly.position.set(0, -0.31, -0.1);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 8, 18),
    new THREE.MeshLambertMaterial({ color: col, emissive: col, emissiveIntensity: 0.35 }));
  collar.rotation.x = Math.PI / 2; collar.position.y = -0.14;
  body.add(torso, belly, collar);
  // no legs (Darren): it hangs off its long arms like a gorilla-tag style player
  const tail = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.018, 6, 16, Math.PI * 1.3), fur);
  tail.position.set(0, -0.36, 0.2); tail.rotation.y = Math.PI / 2;
  body.add(tail);
  // long arms, stretched each frame from the shoulders to the hands
  const hands = [0, 1].map(() => {
    const hnd = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 9), tan);
    hnd.scale.set(1, 0.75, 1.2);
    return hnd;
  });
  const armRigs = [0, 1].map(() => makeMonkeyArm(furArm, fur));      // thick arms with elbows (Darren)
  const arms = armRigs.map((r) => r.group);
  const all = [head, body, ...hands, ...arms];
  all.forEach((m) => { m.visible = false; scene.add(m); });
  let mood = -1;
  const _sh = new THREE.Vector3(), _pole = new THREE.Vector3();
  return {
    head, body, hands, arms,
    setMood(m) { if (m !== mood) { mood = m; faceMat.map = monkeyFaces[clamp(m, 0, 3)]; faceMat.needsUpdate = true; } },
    // stretch an arm from its shoulder to its hand (side: 0 left, 1 right)
    reach(side) {
      const arm = arms[side], hnd = hands[side];
      arm.visible = hnd.visible;
      if (!hnd.visible) return;
      _sh.set(side ? 0.16 : -0.16, -0.17, -0.02).applyEuler(body.rotation).add(body.position);
      _pole.set(side ? 1 : -1, -0.6, 0.5).applyEuler(body.rotation);   // elbows bend out, down and back
      armRigs[side].set(_sh, hnd.position, _pole);
    },
    remove() { all.forEach((m) => scene.remove(m)); },
  };
}

class Remote {
  constructor(id, index) {
    this.id = id; this.index = index; this.av = makeAvatar(index);
    this.abs = new THREE.Vector3(); this.q = new THREE.Quaternion();
    this.hAbs = [null, null]; this.lv = ''; this.sees = false; this.got = false;
    this.head = new THREE.Vector3();       // their head in our local coordinates
    this.here = false;                     // in the same level as us
  }
  take(m) {
    this.lv = m.lv; this.sees = !!m.s; this.got = true; this.at = performance.now(); this.ag = !!m.ag;
    this.abs.fromArray(m.h); this.q.fromArray(m.q);
    this.hAbs = [m.l ? new THREE.Vector3().fromArray(m.l) : null, m.r ? new THREE.Vector3().fromArray(m.r) : null];
  }
  update(dt) {
    const a = this.av;
    // on level 6 every player is alone (Darren): each gets their own empty bench field, nobody else in it
    this.here = this.got && this.lv === levelName && levelName !== 'bench' && performance.now() - this.at < 3000;
    for (const m of [a.head, a.body, ...a.hands, ...a.arms]) m.visible = this.here;
    if (!this.here) return;
    a.setMood(MOOD_OF[this.lv] || 0);
    camera.getWorldPosition(_head);
    this.head.copy(this.abs).add(wrapOff);
    wrapNear(this.head, keepRef(a.head.position, _head));
    const k = Math.min(1, dt * 12);
    if (a.head.position.distanceTo(this.head) > 3) a.head.position.copy(this.head); else a.head.position.lerp(this.head, k);
    a.head.quaternion.slerp(this.q, k);
    const e = new THREE.Euler().setFromQuaternion(a.head.quaternion, 'YXZ');
    a.body.position.copy(a.head.position);
    a.body.rotation.set(0, e.y, 0);
    this.hAbs.forEach((h, i) => {
      const m = a.hands[i];
      if (!h) {   // no tracked hands (desktop player): knuckles resting on the ground by its sides
        m.position.set(i ? 0.26 : -0.26, -0.47, -0.16).applyEuler(a.body.rotation).add(a.body.position);
        return;
      }
      _np.copy(h).add(wrapOff); wrapNear(_np, this.head);       // the copy of each hand nearest their head, so a loop never tears the arms off
      if (m.position.distanceTo(_np) > 2) m.position.copy(_np); else m.position.lerp(_np, k);
    });
    a.reach(0); a.reach(1);
  }
  shift(v) { const a = this.av; for (const m of [a.head, a.body, ...a.hands]) m.position.add(v); }
  remove() { this.av.remove(); }
}

class Net {
  constructor(isHost, onStatus) {
    this.host = isHost; this.onStatus = onStatus;
    this.code = ''; this.peer = null; this.conns = new Map(); this.hostConn = null;
    this.remotes = new Map(); this.mons = {}; this.sent = false; this.sendT = 0; this.count = 0; this.ready = false;
    this.heard = new Map(); this.beatT = 0;   // last time we heard from each connection; a heartbeat each second
  }
  status(t, ok) { this.onStatus(t, ok); }
  // everyone in a room builds a given level from the same seed, so players who meet there see the same world
  seedFor(name) {
    let h = 2166136261;
    for (const ch of this.code + ':' + name) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    return h | 0;
  }
  myId() { return this.host ? 'host' : (this.peer && this.peer.id) || '~'; }
  // the monster of a level is run by one of the players in it (the host first, then by id); the rest follow
  ownsMonster() {
    const me = this.myId();
    for (const r of this.remotes.values()) if (r.here && (r.id === 'host' || (me !== 'host' && r.id < me))) return false;
    return true;
  }
  addRemote(id) { if (!this.remotes.has(id)) this.remotes.set(id, new Remote(id, this.count++)); return this.remotes.get(id); }
  dropRemote(id) { const r = this.remotes.get(id); if (r) { r.remove(); this.remotes.delete(id); updateCount(); } }

  startHost() {
    this.code = Array.from({ length: 4 }, () => CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0]).join('');
    this.status('opening a room…');
    const peer = this.peer = new Peer(NET_PREFIX + this.code, peerOptions());
    peer.on('open', () => {
      this.ready = true; this.status(this.code, true);
      if (state === 'menu') goToLevel(levelName);    // rebuild the level from the room's seed
    });
    peer.on('error', (err) => {
      if (err.type === 'unavailable-id') { peer.destroy(); this.startHost(); return; }   // code taken: pick another
      this.status('could not open a room (' + err.type + ')');
    });
    peer.on('connection', (c) => {
      c.on('open', () => {
        this.conns.set(c.peer, c);
        this.addRemote(c.peer);
        c.send({ t: 'w', lv: levelName, s: levelSeed });
        this.status(this.code, true);
        updateCount();
        if (state === 'playing') say(['someone else is here now.'], 4);
      });
      c.on('data', (m) => { this.heard.set(c.peer, performance.now()); this.fromClient(c, m); });
      c.on('close', () => this.gone(c.peer));
      this.heard.set(c.peer, performance.now());
    });
  }
  fromClient(c, m) {
    if (m.t === 'p') {
      this.addRemote(c.peer).take(m);
      m.id = c.peer;
      this.broadcast(m, c.peer);                 // pass their pose on to everyone else
    } else if (m.t === 'm') {
      m.at = performance.now(); this.mons[m.lv] = m;
      this.broadcast(m, c.peer);                 // pass the monster on to everyone else
    }
  }
  gone(id) {
    if (!this.conns.has(id)) return;
    const c = this.conns.get(id);
    this.conns.delete(id); this.heard.delete(id);
    try { c.close(); } catch (e) { /* already closed */ }
    this.dropRemote(id); this.broadcast({ t: 'x', id }); this.status(this.code, true);
  }
  broadcast(m, except) { for (const [id, c] of this.conns) if (id !== except && c.open) c.send(m); }

  startJoin(code) {
    this.code = code;
    this.status('looking for ' + code + '…');
    const peer = this.peer = new Peer(peerOptions());
    peer.on('error', (err) => {
      this.status(err.type === 'peer-unavailable' ? 'no game found with code ' + code : 'could not connect (' + err.type + ')');
    });
    setTimeout(() => { if (!this.ready && net === this) this.status('no game found with code ' + code); }, 12000);
    peer.on('open', () => {
      const c = this.hostConn = peer.connect(NET_PREFIX + code, { reliable: true, serialization: 'json' });
      c.on('data', (m) => { this.heard.set('host', performance.now()); this.fromHost(m); });
      c.on('close', () => this.lost());
    });
  }
  fromHost(m) {
    if (m.t === 'w') {                            // welcome: build our level from the room's seed
      goToLevel(levelName);
      if (state !== 'menu') resetGame();
      this.ready = true;
      this.status('joined ' + this.code, true);
    } else if (m.t === 'p') {
      this.addRemote(m.id).take(m);
    } else if (m.t === 'm') {
      m.at = performance.now(); this.mons[m.lv] = m;
    } else if (m.t === 'x') this.dropRemote(m.id);
  }
  lost() {
    if (net !== this) return;
    for (const id of [...this.remotes.keys()]) this.dropRemote(id);
    net = null;
    if (state !== 'menu') say(['the others are gone.'], 4);
    this.status('lost the host. playing alone now.');
    updateCount();
  }

  tick(dt) {
    for (const r of this.remotes.values()) r.update(dt);
    // heartbeat: a dropped headset or closed tab can take a while to show up as a closed connection
    this.beatT += dt;
    if (this.beatT > 1) {
      this.beatT = 0;
      const now = performance.now();
      if (this.host) {
        this.broadcast({ t: 'k' });
        for (const [id, t] of [...this.heard]) if (now - t > 8000) this.gone(id);
      } else if (this.ready && this.hostConn) {
        if (this.hostConn.open) this.hostConn.send({ t: 'k' });
        if (now - (this.heard.get('host') || now) > 8000) { try { this.hostConn.close(); } catch (e) { /* */ } this.lost(); return; }
      }
    }
    this.sendT += dt;
    if (this.sendT < 1 / 15 || !this.ready || state === 'menu') return;   // in the menu you're not in the world yet
    this.sendT = 0;
    camera.getWorldPosition(_np); camera.getWorldQuaternion(_nq);
    const hand = (h) => h.has && renderer.xr.isPresenting ? arr3(handWorld(h, new THREE.Vector3()).sub(wrapOff)) : 0;
    const pose = { t: 'p', id: 'host', lv: levelName, h: arr3(_np.sub(wrapOff)), q: _nq.toArray().map((x) => +x.toFixed(4)),
      l: hand(hands[0]), r: hand(hands[1]), s: !!(L.monster && L.monster.seen), ag: !!(L.angry && L.angry()) };
    const M = L.monster;
    const mon = M && state === 'playing' && this.ownsMonster()
      ? { t: 'm', lv: levelName, x: +(M.group.position.x - wrapOff.x).toFixed(3), z: +(M.group.position.z - wrapOff.z).toFixed(3), ry: +M.group.rotation.y.toFixed(3) } : null;
    if (this.host) {
      this.broadcast(pose);
      if (mon) this.broadcast(mon);
    } else if (this.hostConn && this.hostConn.open) { this.hostConn.send(pose); if (mon) this.hostConn.send(mon); }
  }
}

// ---------------------------------------------------------------- startup
const params = new URLSearchParams(location.search);
loadLevel({ 2: 'tunnel', 3: 'void', 4: 'plain', 5: 'field', 6: 'bench', 7: 'hill', 8: 'party', 9: 'nursery' }[params.get('level')] || 'neighbourhood');
rig.position.set(L.start.x, L.start.y, L.start.z);
rig.rotation.y = L.startYaw;

const menu = document.getElementById('menu');
const vrBtn = document.getElementById('vrBtn');
const deskBtn = document.getElementById('deskBtn');
const $ = (id) => document.getElementById(id);

// main menu: pick single player, host (get a code to share) or join (type a friend's code), then start
function showPanel(name) {
  for (const p of ['modePanel', 'joinPanel', 'netPanel', 'playPanel', 'mapsPanel', 'getPanel', 'makerPanel', 'addPanel']) $(p).hidden = true;
  for (const p of name) $(p).hidden = false;
}
function netStatus(t, ok) {
  if (net && net.host && ok) {
    $('netMsg').innerHTML = 'your code';
    $('codeShow').textContent = t;
    $('codeShow').hidden = false;
    $('netSub').textContent = net.remotes.size ? `${net.remotes.size + 1} players in the room` : 'tell your friends this code, then start whenever you like';
  } else {
    $('netMsg').textContent = t;
    $('codeShow').hidden = true;
    $('netSub').textContent = ok ? 'you\'re in. start when you\'re ready.' : '';
  }
  $('playPanel').hidden = !ok;
}
$('soloBtn').addEventListener('click', () => showPanel(['playPanel']));
$('hostBtn').addEventListener('click', () => {
  if (typeof Peer === 'undefined') { showPanel(['netPanel']); netStatus('multiplayer could not load'); return; }
  showPanel(['netPanel']);
  net = new Net(true, netStatus);
  net.startHost();
});
$('joinBtn').addEventListener('click', () => { showPanel(['joinPanel']); $('codeIn').focus(); });
$('codeIn').addEventListener('input', () => { $('codeIn').value = $('codeIn').value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); });
function doJoin() {
  const code = $('codeIn').value.trim().toUpperCase();
  if (code.length !== 4) { $('joinMsg').textContent = 'codes are 4 letters'; return; }
  if (typeof Peer === 'undefined') { $('joinMsg').textContent = 'multiplayer could not load'; return; }
  if (net) { net.peer && net.peer.destroy(); net = null; }
  showPanel(['netPanel']);
  net = new Net(false, netStatus);
  net.startJoin(code);
}
$('joinGo').addEventListener('click', doJoin);
$('codeIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') doJoin(); });
for (const b of document.querySelectorAll('.backBtn')) b.addEventListener('click', () => {
  if (net) { location.reload(); return; }   // leaving a room: start clean
  if (customMap || tryMod || picked) { useMap(null); if (isMaker()) { showMaps(); return; } }
  showPanel(['modePanel']);
});

// ---------------------------------------------------------------- my maps
const editor = createEditor({ THREE, renderer, kit: mapKit, store, library, sendMap, encodeMap, peerOptions,
  openBase: (name) => { bare = true; loadLevel(name); bare = false; rig.visible = false; stalker.group.visible = watcher.group.visible = false; scene.fog = null; hemi.intensity = 2.4; return { scene, L }; },
  closeBase: () => { rig.visible = true; },
  play: (map) => { editor.hide(); useMap(map, () => { leavePlay(); editor.resume(); }); $('backPlay').textContent = '\u2190 BACK TO BUILDING (press Esc, then click here)'; startDesktop(true); renderer.domElement.requestPointerLock(); },
  exit: () => { applyTvLook(); useMap(null); menu.style.display = 'flex'; showMaps(); } });
let picked = false;        // a level was picked from the map maker's list
// load a saved map as the level to play (null: back to the normal game)
function useMap(map, done = null) {
  const m = map && cleanMap(map);
  customMap = m && !m.base ? m : null; tryMod = m && m.base ? m : null; customDone = done; picked = false;
  $('playName').textContent = map ? map.name : '';
  loadLevel(customMap ? 'custom' : tryMod ? tryMod.base : 'neighbourhood');
  rig.position.set(L.start.x, L.start.y, L.start.z); rig.rotation.y = L.startYaw;
}
// stop a desktop game and go quiet
function leavePlay() {
  state = 'menu'; desktop = false;
  if (document.pointerLockElement) document.exitPointerLock();
  hudEl.style.display = 'none'; $('cross').style.display = 'none'; $('backPlay').hidden = true;
  fade.material.opacity = 0; pitch = 0;
  camera.rotation.set(0, 0, 0);
  for (const h of hands) h.mitt.visible = true;
  sfx.threat(0, false); sfx.hiss(null, 0); sfx.whisper(0, _head); sfx.music(null, 0);
}
$('backPlay').addEventListener('click', () => { if (customDone) customDone(); else { leavePlay(); menu.style.display = 'flex'; } });
// Only Darren makes maps (2026-12-22). The password keeps the map maker out of other players' way, but this is a
// public page, so it is a curtain, not a vault. The real lock is GitHub: a map only becomes a level when someone
// who can write to the repository commits it to levels/.
const MAKER_KEY = 'softhours.maker', MAKER_HASH = '56c710a9593a7da723b663c8c64b227e8b1ead84fc8e682179245c76cfa551ab';
const isMaker = () => { try { return localStorage.getItem(MAKER_KEY) === MAKER_HASH; } catch (e) { return false; } };
async function hashOf(text) {
  const enc = new TextEncoder(), key = await crypto.subtle.importKey('raw', enc.encode(text), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('soft-hours-maker'), iterations: 300000 }, key, 256);
  return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
}
async function unlock() {
  $('makerMsg').textContent = 'checking\u2026';
  try {
    if (await hashOf($('makerIn').value.trim().toLowerCase()) !== MAKER_HASH) { $('makerMsg').textContent = 'that is not the password'; return; }
    localStorage.setItem(MAKER_KEY, MAKER_HASH);
    $('makerIn').value = ''; $('makerMsg').textContent = '';
    showMaps();
  } catch (e) { $('makerMsg').textContent = 'this browser cannot check the password'; }
}
$('makerGo').addEventListener('click', unlock);
$('makerIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') unlock(); });

// ---- adding a map to the game: a GitHub page with the new level file filled in, for Darren to commit
const REPO = 'Roach-crr1016/soft-hours-vr';
async function nextLevelFile() {
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/contents/levels`, { cache: 'no-store' });
    if (r.status === 404) return 1;
    if (r.ok) return Math.max(0, ...(await r.json()).map((f) => parseInt(f.name, 10) || 0)) + 1;
  } catch (e) { /* fall through */ }
  return (await readGameMaps()).last + 1;
}
async function publish(name, text, removing) {
  showPanel(['addPanel']);
  $('addTitle').textContent = removing ? `Take "${name}" out of the game` : `Add "${name}" to the game`;
  $('addLink').hidden = true; $('addMsg').textContent = 'getting it ready\u2026';
  const n = await nextLevelFile(), file = `levels/${n}.txt`, base = `https://github.com/${REPO}/new/main?filename=${encodeURIComponent(file)}`;
  const full = `${base}&value=${encodeURIComponent(text)}`, fits = full.length < 7000;
  $('addSave').hidden = true;
  let copied = true;
  try { await navigator.clipboard.writeText(text); } catch (e) { copied = false; }        // a spare copy, in case GitHub's box comes up empty
  if (text.length > 40000 || (!fits && !copied)) {                            // pictures make a map too big to paste: hand it over as a file
    if (($('addSave').getAttribute('href') || '').startsWith('blob:')) URL.revokeObjectURL($('addSave').href);
    $('addSave').href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); $('addSave').download = `${n}.txt`; $('addSave').hidden = false;
    $('addLink').href = `https://github.com/${REPO}/upload/main/levels`; $('addLink').hidden = false;
    $('addMsg').textContent = `First press SAVE THE MAP FILE. Then press OPEN GITHUB, drag the file ${n}.txt from your Downloads onto that page, and press the green "Commit changes" button. Keep the name ${n}.txt. Everyone gets the change a few minutes later.`;
    return;
  }
  $('addLink').href = fits ? full : base; $('addLink').hidden = false;
  $('addMsg').textContent = (copied ? 'If the big box on GitHub is empty, paste into it (your map is already copied). ' : '')
    + 'On GitHub, press the green "Commit changes" button, then press it again. Everyone gets the change a few minutes later.';
}
$('addBack').addEventListener('click', showMaps);

function showMaps() {
  if (!isMaker()) { showPanel(['makerPanel']); $('makerIn').focus(); return; }
  showPanel(['mapsPanel']); $('mapsMsg').textContent = '';
  const all = store.all(), same = (a, b) => JSON.stringify({ ...a, t: 0 }) === JSON.stringify({ ...b, t: 0 });
  const row = (box, label, ...acts) => {
    const r = document.createElement('div'), name = document.createElement('span');
    name.textContent = label; r.append(name);
    for (const a of acts) if (a) { const b = document.createElement('button'); b.textContent = a[0]; b.addEventListener('click', () => a[1](b)); r.append(b); }
    box.append(r);
  };
  // press twice, so a slip never loses a map
  const sure = (label, fn) => [label, (b) => {
    if (b.dataset.sure) { fn(); return; }
    b.dataset.sure = '1'; b.textContent = 'SURE?';
    setTimeout(() => { delete b.dataset.sure; b.textContent = label; }, 3000);
  }];
  const edit = (m) => { menu.style.display = 'none'; editor.open(m); };
  const put = (label, m) => [label, async () => publish(m.name, 'add ' + await encodeMap(m), false)];
  const playLevel = (name, label) => ['PLAY', () => { useMap(null); picked = true; goToLevel(name); $('playName').textContent = label; showPanel(['playPanel']); }];

  const list = $('mapList'), maps = all.filter((m) => !m.base); list.textContent = '';
  if (!maps.length) { const p = document.createElement('p'); p.className = 'small'; p.textContent = 'no maps yet'; list.append(p); }
  for (const m of maps) row(list, m.name, ['PLAY', () => { useMap(m); showPanel(['playPanel']); }], ['EDIT', () => edit(m)],
    put(gameMaps.some((g) => g.id === m.id) ? 'UPDATE LEVEL' : 'ADD TO GAME', m), sure('DELETE', () => { store.remove(m.id); showMaps(); }));

  const lv = $('levelList'); lv.textContent = '';
  Object.keys(BASES).forEach((base, i) => {
    const mine = all.find((m) => m.base === base), live = gameMods[base], now = mine || live;
    row(lv, `Level ${i + 1}: ${BASES[base]}`, now ? ['PLAY', () => { useMap(now); showPanel(['playPanel']); }] : playLevel(base, BASES[base]),
      ['EDIT', () => edit(now || newBaseMap(base))],
      mine && !(live && same(mine, live)) && put(live ? 'UPDATE LEVEL' : 'ADD TO GAME', mine),
      mine && !live && sure('UNDO EDITS', () => { store.remove(mine.id); showMaps(); }),
      live && sure('UNDO EDITS', () => { if (mine) store.remove(mine.id); publish(`${BASES[base]} changes`, 'remove ' + live.id, true); }));
  });
  gameMaps.forEach((m, i) => row(lv, `Level ${10 + i}: ${m.name}`, playLevel('map' + i, m.name),
    ['EDIT', () => edit(all.find((o) => o.id === m.id) || m)], ['TAKE OUT', () => publish(m.name, 'remove ' + m.id, true)]));
}
$('mapsBtn').addEventListener('click', showMaps);
$('newMapBtn').addEventListener('click', () => { menu.style.display = 'none'; editor.open(null); });
$('getBtn').addEventListener('click', () => { showPanel(['getPanel']); $('getMsg').textContent = ''; $('getIn').value = ''; $('getIn').focus(); });
$('getIn').addEventListener('input', () => { $('getIn').value = $('getIn').value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); });
async function fetchMap() {
  const code = $('getIn').value;
  if (code.length !== 4) { $('getMsg').textContent = 'codes are 4 letters'; return; }
  if (typeof Peer === 'undefined') { $('getMsg').textContent = 'sending could not load, check your internet'; return; }
  $('getGo').disabled = true; $('getMsg').textContent = 'getting the map\u2026';
  try { store.receive(await getMap(code, peerOptions())); showMaps(); } catch (e) { $('getMsg').textContent = e.message; }
  $('getGo').disabled = false;
}
$('getGo').addEventListener('click', fetchMap);
$('getIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') fetchMap(); });
$('getBack').addEventListener('click', showMaps);
// a map link: offer to play it (and keep it, if you're the map maker)
async function mapFromLink() {
  const m = /^#map=(.+)$/.exec(location.hash);
  if (!m || state !== 'menu' || editor.isOpen) return;
  history.replaceState(null, '', location.pathname + location.search);
  try { let map = await decodeMap(m[1]); if (isMaker()) map = store.receive(map); useMap(map); showPanel(['playPanel']); } catch (e) { if (isMaker()) { showMaps(); $('mapsMsg').textContent = 'that map link is broken or cut short'; } }
}
addEventListener('hashchange', mapFromLink);

function startXR() {
  sfx.init();
  navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] })
    .then(async (session) => {
      renderer.shadowMap.enabled = false;   // keep VR frame rate up
      scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
      await renderer.xr.setSession(session);
      desktop = false;
      camera.position.set(0, 0, 0); camera.rotation.set(0, 0, 0);
      menu.style.display = 'none';
      resetGame();
      session.addEventListener('end', () => { state = 'menu'; menu.style.display = 'flex'; });
    })
    .catch((err) => { vrBtn.textContent = 'VR FAILED: ' + err.message; });
}

if (navigator.xr && window.isSecureContext) {
  navigator.xr.isSessionSupported('immersive-vr').then((ok) => {
    vrBtn.disabled = !ok;
    vrBtn.textContent = ok ? 'ENTER VR' : 'NO VR HEADSET FOUND';
  }).catch(() => { vrBtn.textContent = 'NO VR HEADSET FOUND'; });
} else {
  vrBtn.textContent = window.isSecureContext ? 'WEBXR NOT AVAILABLE' : 'VR NEEDS HTTPS';
}
vrBtn.addEventListener('click', startXR);

function startDesktop(withAudio = true) {
  if (withAudio) sfx.init();
  desktop = true;
  for (const h of hands) h.mitt.visible = false;
  camera.position.set(0, 0.95, 0);
  menu.style.display = 'none';
  hudEl.style.display = 'block';
  document.getElementById('cross').style.display = 'block';
  // old black-and-white picture (CSS only reaches the desktop window; in VR the tv layers' sepia tint and static do the job)
  applyTvLook();
  $('backPlay').hidden = !customMap && !tryMod && !picked;
  resetGame();
}
deskBtn.addEventListener('click', () => { $('backPlay').textContent = '\u2190 BACK TO THE MENU (press Esc, then click here)'; startDesktop(true); });
mapFromLink();
readGameMaps().then((r) => {
  gameMaps = r.maps; gameMods = r.mods;
  if (gameMods[levelName] && state === 'menu' && !customMap && !tryMod && !editor.isOpen) goToLevel(levelName);     // built before his changes arrived
  const n = Number(params.get('level')) - 10;                        // ?level=10 and up
  if (gameMaps[n] && state === 'menu' && !customMap && !editor.isOpen) goToLevel('map' + n);
});
// an error in one frame must never stop the game for good (three.js stops drawing if the loop throws)
let lastError = '';
renderer.setAnimationLoop(() => {
  try { loop(); } catch (e) { if (String(e) !== lastError) { lastError = String(e); console.error(e); } }
});

// test hooks (used by the automated check; harmless in play)
window.__game = { sfx, THREE, rig, camera, hands, velocity, stepHands, resolveBody, colliders, T, startDesktop, renderer, scene,
  stalker, watcher, loadLevel, resetGame, wrapOff, loop, setLevelTime: (t) => { levelTime = t; }, makeAvatar, stepOwnArms, getState: () => state, redWash, fade,
  get net() { return net; }, get levelSeed() { return levelSeed; }, setView: (y, p) => { yaw = y; pitch = p; },
  editor, useMap, get gameMods() { return gameMods; }, goToLevel, showMaps, get gameMaps() { return gameMaps; }, store, cleanMap, mapKit, get L() { return L; }, get state() { return state; }, get found() { return found; } };
if (params.has('autostart')) startDesktop(false);
