// MAKE YOUR OWN MAP: what a map is, the things you can put in one, and how maps are saved and shared.
// The builder screen is in editor.js; game.js turns a map into a playable level (buildCustomLevel).
import * as THREE from 'three';

export const WALL_T = 0.2;                       // wall thickness
export const WALL_H = [1, 3, 6];                 // low, normal, tall
export const CEILING = 3;
export const DOOR_W = 1.5;                       // how much of a wall a doorway cuts out
export const SIZES = [20, 40, 60];
export const MAX_ITEMS = 600;
export const SPEEDS = { slow: 1.3, normal: 2.4, fast: 4.5 };

export const LOOKS = {   // wall looks: [label, metres per texture repeat]
  concrete: ['Concrete', 2], brick: ['Brick', 1.5], stucco: ['White plaster', 1.5], yellow: ['Yellow wallpaper', 1],
  stripes: ['Red stripes', 1.2], clouds: ['Painted clouds', 4], tile: ['Blue tiles', 0.6], hedge: ['Hedge', 1.5], black: ['Black', 1],
};
export const FLOORS = {
  grass: ['Grass', 3], concrete: ['Concrete', 2], asphalt: ['Road', 4], dirt: ['Dirt', 3], wood: ['Wood', 2],
  carpet: ['Yellow carpet', 2], checker: ['Checkers', 2], tile: ['Pink tiles', 0.6],
};
export const SKIES = {
  sunset: ['Sunset'], day: ['Blue sky'], pink: ['Pink dream'], fog: ['Thick fog'], night: ['Pitch dark (with a torch)'],
};
// everything you can place. only: there can be just one. face: a flat picture that turns to face you.
export const KINDS = {
  wall: { label: 'Wall', group: 'Walls' },
  room: { label: 'Room', group: 'Walls', tool: true },
  doorway: { label: 'Doorway', group: 'Walls' },
  start: { label: 'Start', group: 'Game', only: true },
  exit: { label: 'Exit door', group: 'Game', only: true },
  eye: { label: 'Winged eye', group: 'Game', only: true, monster: true },
  tall: { label: 'Tall figure', group: 'Game', only: true, monster: true },
  box: { label: 'Music box', group: 'Game' },
  crate: { label: 'Crate', group: 'Props' },
  block: { label: 'Block', group: 'Props' },
  steps: { label: 'Steps', group: 'Props' },
  pillar: { label: 'Pillar', group: 'Props' },
  table: { label: 'Table', group: 'Props' },
  chair: { label: 'Chair', group: 'Props' },
  bed: { label: 'Bed', group: 'Props' },
  bench: { label: 'Bench', group: 'Props' },
  lamp: { label: 'Street lamp', group: 'Props' },
  fence: { label: 'Fence', group: 'Props' },
  tree: { label: 'Tree', group: 'Props' },
  bush: { label: 'Bush', group: 'Props' },
  house: { label: 'House', group: 'Props' },
  balloon: { label: 'Balloon', group: 'Weird' },
  daisy: { label: 'Eye daisy', group: 'Weird' },
  blueflower: { label: 'Eye flower', group: 'Weird' },
  mushroom: { label: 'Mushroom', group: 'Weird' },
  floateye: { label: 'Floating eye', group: 'Weird' },
  bigeye: { label: 'Giant eye', group: 'Weird' },
  cloud: { label: 'Cloud', group: 'Weird' },
  smile: { label: 'Smiley sun', group: 'Weird' },
};

// ---------------------------------------------------------------- map data
const num = (v, a, b, d) => (Number.isFinite(+v) ? Math.max(a, Math.min(b, Math.round(+v * 1000) / 1000)) : d);
const oneOf = (v, table, d) => (typeof v === 'string' && Object.hasOwn(table, v) ? v : d);
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');

export function newMap(name = 'My map') {
  return { v: 1, id: newId(), t: Date.now(), name, size: 40, floor: 'grass', sky: 'sunset', edge: 'brick', ceiling: false, bw: false,
    speed: 'normal', rule: 'look', items: [{ k: 'start', x: 0, y: 0, z: 10, r: 0 }] };
}

// Maps arrive from links and other people's computers, so never trust one: keep only known fields, in range.
export function cleanMap(m) {
  if (!m || typeof m !== 'object' || !Array.isArray(m.items)) throw new Error('not a map');
  const size = SIZES.includes(+m.size) ? +m.size : 40, H = size / 2;
  const out = {
    v: 1, id: /^[0-9a-f]{16}$/.test(m.id) ? m.id : newId(), t: num(m.t, 0, 1e14, 0),
    name: (typeof m.name === 'string' ? m.name : '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40) || 'My map',
    size, floor: oneOf(m.floor, FLOORS, 'grass'), sky: oneOf(m.sky, SKIES, 'sunset'),
    edge: m.edge === 'open' ? 'open' : oneOf(m.edge, LOOKS, 'brick'), ceiling: !!m.ceiling, bw: !!m.bw,
    speed: oneOf(m.speed, SPEEDS, 'normal'), rule: m.rule === 'always' ? 'always' : 'look', items: [],
  };
  const once = new Set();
  for (const i of m.items.slice(0, MAX_ITEMS)) {
    if (!i || typeof i.k !== 'string' || !Object.hasOwn(KINDS, i.k) || KINDS[i.k].tool) continue;
    const kind = KINDS[i.k], slot = kind.monster ? 'monster' : i.k;
    if (kind.only) { if (once.has(slot)) continue; once.add(slot); }
    const o = { k: i.k, x: num(i.x, -H, H, 0), y: num(i.y, 0, 30, 0), z: num(i.z, -H, H, 0), r: num(i.r, 0, 3, 0) | 0 };
    if (i.k === 'wall') o.l = num(i.l, 0.25, 60, 1);
    if (i.k === 'wall' || i.k === 'doorway') { o.h = num(i.h, 0, 2, 1) | 0; o.m = oneOf(i.m, LOOKS, 'concrete'); }
    out.items.push(o);
  }
  if (!once.has('start')) out.items.unshift({ k: 'start', x: 0, y: 0, z: 0, r: 0 });
  return out;
}

// cut a doorway-sized hole in every wall that runs through the doorway
export function cutWalls(items, door) {
  const along = door.r % 2 ? 'z' : 'x', across = door.r % 2 ? 'x' : 'z';
  return items.flatMap((w) => {
    if (w.k !== 'wall' || w.r % 2 !== door.r % 2 || Math.abs(w[across] - door[across]) > 0.05 || Math.abs(w.y - door.y) > 0.05) return [w];
    const a = w[along] - w.l / 2, b = w[along] + w.l / 2, c0 = door[along] - DOOR_W / 2, c1 = door[along] + DOOR_W / 2;
    if (c1 <= a || c0 >= b) return [w];
    return [[a, c0], [c1, b]].filter(([p, q]) => q - p >= 0.25).map(([p, q]) => ({ ...w, l: q - p, [along]: (p + q) / 2 }));
  });
}

// ---------------------------------------------------------------- saving (this browser only)
const KEY = 'softhours.maps';
export const store = {
  all() {
    try {
      return Object.values(JSON.parse(localStorage.getItem(KEY) || '{}')).flatMap((m) => { try { return [cleanMap(m)]; } catch (e) { return []; } })
        .sort((a, b) => b.t - a.t);
    } catch (e) { return []; }
  },
  write(maps) { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(maps.map((m) => [m.id, m])))); },
  save(m) { this.write([m, ...this.all().filter((o) => o.id !== m.id)]); },       // throws if the browser won't store it
  remove(id) { this.write(this.all().filter((o) => o.id !== id)); },
  // a map that came from somewhere else: replaces an older copy of itself, but never one you've changed since
  receive(m) {
    const mine = this.all().find((o) => o.id === m.id);
    if (mine && mine.t > m.t) m = { ...m, id: newId(), name: (m.name + ' (sent)').slice(0, 40) };
    this.save(m);
    return m;
  },
};

// ---------------------------------------------------------------- map <-> short text (used by links and by sending)
const MAX_TEXT = 200000, MAX_JSON = 1000000;
async function pump(bytes, stream, max) {
  const parts = []; let n = 0;
  const rd = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    n += value.length;
    if (n > max) { rd.cancel(); throw new Error('map too big'); }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}
export async function encodeMap(m) {
  const b = await pump(new TextEncoder().encode(JSON.stringify(m)), new CompressionStream('deflate-raw'), MAX_TEXT);
  let s = ''; for (const c of b) s += String.fromCharCode(c);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function decodeMap(text) {
  if (typeof text !== 'string' || text.length > MAX_TEXT || !/^[\w-]+$/.test(text)) throw new Error('not a map');
  const b = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  return cleanMap(JSON.parse(new TextDecoder().decode(await pump(b, new DecompressionStream('deflate-raw'), MAX_JSON))));
}

// ---------------------------------------------------------------- Darren's maps that are part of the game
// levels/1.txt, 2.txt, ... are read in order. Each says "add <map>" (a map already in keeps its place and is
// replaced) or "remove <map id>". Files are only ever added, so two changes can never clash.
export async function readGameMaps() {
  const maps = []; let last = 0;
  for (let from = 1; from < 500; from += 4) {
    const texts = await Promise.all([0, 1, 2, 3].map((k) => fetch(`./levels/${from + k}.txt`, { cache: 'no-cache' }).then((r) => (r.ok ? r.text() : null)).catch(() => null)));
    for (const [k, t] of texts.entries()) {
      if (t === null) continue;
      last = from + k;
      const [what, data] = t.trim().split(/\s+/);
      try {
        if (what === 'remove') { const i = maps.findIndex((m) => m.id === data); if (i >= 0) maps.splice(i, 1); }
        if (what === 'add') { const m = await decodeMap(data), i = maps.findIndex((o) => o.id === m.id); if (i >= 0) maps[i] = m; else maps.push(m); }
      } catch (e) { /* a damaged file never stops the game */ }
    }
    if (texts.every((t) => t === null)) break;
  }
  return { maps, last };
}

// ---------------------------------------------------------------- sending a map to the headset with a 4-letter code
// Same free PeerJS introduction service as multiplayer. The map goes straight from one browser to the other.
const PREFIX = 'softhours-map-v1-', LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ', CHUNK = 8000;
export function sendMap(map, peerOptions, on) {       // on.code(text), on.sent(), on.error(text); returns stop()
  let peer = null, stopped = false;
  const text = encodeMap(map);
  text.catch(() => on.error('this map could not be packed up'));
  const open = () => {
    const code = Array.from({ length: 4 }, () => LETTERS[(Math.random() * LETTERS.length) | 0]).join('');
    const p = peer = new Peer(PREFIX + code, peerOptions);
    p.on('open', () => { if (!stopped) on.code(code); });
    p.on('error', (e) => {
      if (stopped) return;
      if (e.type === 'unavailable-id') { p.destroy(); open(); } else on.error('could not connect (' + e.type + ')');
    });
    p.on('connection', (c) => {
      c.on('open', async () => {
        const s = await text, n = Math.ceil(s.length / CHUNK);
        for (let i = 0; i < n; i++) c.send({ t: 'map', i, n, d: s.slice(i * CHUNK, (i + 1) * CHUNK) });
      });
      c.on('data', (m) => { if (m && m.t === 'got' && !stopped) on.sent(); });
    });
  };
  open();
  return () => { stopped = true; if (peer) peer.destroy(); };
}
export function getMap(code, peerOptions) {           // resolves with the map
  return new Promise((ok, fail) => {
    const peer = new Peer(peerOptions), parts = [];
    let timer = 0;
    const end = (f, v) => { clearTimeout(timer); setTimeout(() => peer.destroy(), 500); f(v); };
    timer = setTimeout(() => end(fail, new Error('no map found with code ' + code)), 20000);
    peer.on('error', (e) => end(fail, new Error(e.type === 'peer-unavailable' ? 'no map found with code ' + code : 'could not connect (' + e.type + ')')));
    peer.on('open', () => {
      const c = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
      c.on('data', async (m) => {
        if (!m || m.t !== 'map' || !(m.n > 0 && m.n <= MAX_TEXT / CHUNK) || !(m.i >= 0 && m.i < m.n) || typeof m.d !== 'string') return;
        parts[m.i] = m.d;
        if (Object.keys(parts).length < m.n) return;
        try { const map = await decodeMap(parts.join('')); c.send({ t: 'got' }); end(ok, map); } catch (e) { end(fail, new Error('that map did not arrive properly, try again')); }
      });
    });
  });
}

// ---------------------------------------------------------------- building the things in a map
// `g` hands over the bits of game.js this needs (textures, house parts).
export function createKit(g) {
  const { PHOTO, TEX, photoMat, canvasTex, boxGeo, photo, houseParts, HOUSE_BOXES, HOUSE_COLORS, EYE_TEX, glowTex } = g;
  const cache = {};
  const once = (key, make) => cache[key] || (cache[key] = make());
  const lam = (o) => new THREE.MeshLambertMaterial(o);
  const speckled = (base, dark, n = 2500) => canvasTex(256, (c, s) => {
    c.fillStyle = base; c.fillRect(0, 0, s, s);
    for (let i = 0; i < n; i++) { c.fillStyle = `rgba(${dark},${Math.random() * 0.12})`; c.fillRect(Math.random() * s, Math.random() * s, 2, 2); }
  });
  const paint = {
    yellow: () => lam({ map: canvasTex(256, (c, s) => {
      c.fillStyle = '#d8c46a'; c.fillRect(0, 0, s, s);
      for (let x = 0; x < s; x += 32) { c.fillStyle = 'rgba(120,95,20,0.16)'; c.fillRect(x, 0, 12, s); }
      for (let i = 0; i < 1500; i++) { c.fillStyle = `rgba(90,70,10,${Math.random() * 0.07})`; c.fillRect(Math.random() * s, Math.random() * s, 3, 3); }
    }) }),
    stripes: () => lam({ map: canvasTex(256, (c, s) => { c.fillStyle = '#f3e6dd'; c.fillRect(0, 0, s, s); c.fillStyle = '#b8323a'; for (let x = 0; x < s; x += 64) c.fillRect(x, 0, 32, s); }) }),
    clouds: () => lam({ map: canvasTex(512, (c, s) => {
      c.fillStyle = '#7d9bb4'; c.fillRect(0, 0, s, s); c.fillStyle = 'rgba(232,240,246,0.95)';
      for (const [x, y, k] of [[110, 90, 1], [370, 170, 0.8], [200, 330, 0.95], [420, 430, 0.7]])
        for (const [dx, dy, r] of [[-34, 2, 16], [-20, -8, 20], [4, -16, 26], [28, -6, 20], [42, 3, 14], [0, 4, 18]]) { c.beginPath(); c.arc(x + dx * k, y + dy * k, r * k, 0, 7); c.fill(); }
    }) }),
    tile: () => lam({ map: TEX.wallBlue }), black: () => lam({ color: 0x0b0a0d }),
    hedge: () => lam({ map: PHOTO.grass, color: 0x6f9a58 }),
  };
  const wallMat = (m) => once('wall ' + m, paint[m] || (() => photoMat(m)));
  const floorPaint = {
    grass: () => photoMat('grass', { color: 0xc8e0a8 }), dirt: () => photoMat('culvert_floor'),
    wood: () => lam({ map: canvasTex(256, (c, s) => {
      for (let i = 0; i < 8; i++) {
        c.fillStyle = ['#8d6a48', '#96724e', '#846243', '#9b7752'][i % 4]; c.fillRect(0, i * 32, s, 32);
        for (let k = 0; k < 14; k++) { c.fillStyle = 'rgba(50,30,15,0.12)'; c.fillRect(0, i * 32 + Math.random() * 32, s, 1); }
        c.fillStyle = 'rgba(30,18,8,0.7)'; c.fillRect(0, i * 32, s, 2); c.fillRect((i * 97) % s, i * 32, 2, 32);
      }
    }) }),
    carpet: () => lam({ map: speckled('#b9a45a', '70,55,10', 6000) }),
    checker: () => lam({ map: canvasTex(128, (c) => { c.fillStyle = '#eeeae6'; c.fillRect(0, 0, 128, 128); c.fillStyle = '#17151a'; c.fillRect(0, 0, 64, 64); c.fillRect(64, 64, 64, 64); }) }),
    tile: () => lam({ map: TEX.floor }),
  };
  const floorMat = (f) => once('floor ' + f, floorPaint[f] || (() => photoMat(f)));
  const col = (hex) => once('col ' + hex, () => lam({ color: hex }));
  const wood = () => floorMat('wood');
  const image = (file) => once('img ' + file, () => { const t = photo(file); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; });
  const card = (file, extra = {}) => once('card ' + file, () => new THREE.MeshBasicMaterial({ map: file === 'tunnel_eye.png' ? EYE_TEX : image(file), transparent: true, alphaTest: 0.1, side: THREE.DoubleSide, ...extra }));

  // Each builder adds meshes to `o.group` and collision boxes [cx, y0, cz, w, h, d] to `o.boxes`, in the thing's own space.
  const add = (o, geo, m, x, y, z) => { const k = new THREE.Mesh(geo, m); k.position.set(x, y, z); o.group.add(k); return k; };
  const bx = (o, w, h, d, m, x, y0, z, solid = true) => {
    if (solid) o.boxes.push([x, y0, z, w, h, d]);
    return add(o, boxGeo(w, h, d, 1), m, x, y0 + h / 2, z);
  };
  const cyl = (o, r0, r1, h, m, x, y0, z, n = 12) => add(o, new THREE.CylinderGeometry(r0, r1, h, n), m, x, y0 + h / 2, z);
  const pic = (o, file, w, h, y, opt = {}) => { const m = add(o, new THREE.PlaneGeometry(w, h), opt.material || card(file, opt.mat), 0, y, 0); m.userData.face = opt.face || 'turn'; m.userData.bob = opt.bob || 0; m.userData.baseY = y; return m; };

  const make = {
    wall(o, i) {
      const h = WALL_H[i.h], m = bx(o, i.l + WALL_T, h, WALL_T, wallMat(i.m), 0, 0, 0);
      m.userData.tile = LOOKS[i.m][1];
    },
    doorway(o, i) {
      const h = WALL_H[i.h], top = 2.2, trim = col(0xf4efe8), open = DOOR_W - WALL_T;
      if (h > top) bx(o, DOOR_W - WALL_T, h - top, WALL_T, wallMat(i.m), 0, top, 0).userData.tile = LOOKS[i.m][1];
      for (const s of [-1, 1]) bx(o, 0.08, top, WALL_T + 0.06, trim, s * (open / 2 - 0.04), 0, 0);
      bx(o, open, 0.08, WALL_T + 0.06, trim, 0, top - 0.08, 0);
    },
    start(o) {     // only drawn in the builder
      const m = once('startMat', () => new THREE.MeshBasicMaterial({ color: 0x3fc46a }));
      add(o, new THREE.CylinderGeometry(0.6, 0.6, 0.05, 28), m, 0, 0.03, 0);
      const a = add(o, new THREE.ConeGeometry(0.32, 0.8, 4), m, 0, 0.35, -0.75); a.rotation.x = -Math.PI / 2;
      cyl(o, 0.12, 0.2, 0.7, m, 0, 0.05, 0);
    },
    exit(o) {
      const frame = col(0x4a3524), door = once('exitMat', () => new THREE.MeshBasicMaterial({ map: image('tunnel_door.jpg') }));
      bx(o, 1.0, 2.05, 0.26, frame, 0, 0, 0);
      for (const s of [-1, 1]) bx(o, 0.1, 2.15, 0.34, frame, s * 0.55, 0, 0);
      bx(o, 1.2, 0.1, 0.34, frame, 0, 2.05, 0);
      for (const s of [-1, 1]) { const p = add(o, new THREE.PlaneGeometry(1, 2.05), door, 0, 1.025, s * 0.135); if (s < 0) p.rotation.y = Math.PI; }
    },
    eye(o) {       // builder only: the real monster is the game's own
      const S = 2.2 / 1373, y = 2;
      const w = (file, pw, ph, s, x, dy) => { const m = pic(o, file, pw * S * s, ph * S * s, y + dy); m.geometry.translate(x, 0, 0); };
      w('angel_wing_l.png', 656, 726, 1.6, -0.9, 0.05); w('angel_wing_r.png', 616, 711, 1.6, 0.9, 0.05); w('angel_eye.png', 637, 314, 1.15, 0, 0);
    },
    tall(o) { pic(o, 'plain_monster.png', 0.98, 3, 1.5, { mat: { color: 0xff6fb5 } }); },
    box(o) {       // builder only
      bx(o, 0.3, 0.22, 0.22, once('mb', () => new THREE.MeshBasicMaterial({ color: 0xfff1a8 })), 0, 0.3, 0);
      bx(o, 0.33, 0.05, 0.25, once('ml', () => new THREE.MeshBasicMaterial({ color: 0xffb8d9 })), 0, 0.52, 0);
      pic(o, '', 1.2, 1.2, 0.42, { material: once('mglow', () => new THREE.MeshBasicMaterial({ map: glowTex('rgba(255,225,120,0.9)'), transparent: true, depthWrite: false })) });
    },
    crate(o) {
      bx(o, 0.96, 0.96, 0.96, wood(), 0, 0.02, 0);
      const e = col(0x5d4229);
      for (const x of [-1, 1]) for (const z of [-1, 1]) bx(o, 0.12, 1, 0.12, e, x * 0.44, 0, z * 0.44, false);
      for (const y of [0, 0.88]) for (const s of [-1, 1]) { bx(o, 0.76, 0.12, 0.12, e, 0, y, s * 0.44, false); bx(o, 0.12, 0.12, 0.76, e, s * 0.44, y, 0, false); }
    },
    block(o) { bx(o, 2, 1, 2, wallMat('concrete'), 0, 0, 0); },
    steps(o) { for (let k = 0; k < 4; k++) bx(o, 2, 0.25 * (k + 1), 0.5, wallMat('concrete'), 0, 0, 0.75 - k * 0.5); },
    pillar(o) {
      const m = col(0xe9e4ea);
      cyl(o, 0.35, 0.35, 3, m, 0, 0, 0, 24); bx(o, 0.95, 0.18, 0.95, m, 0, 0, 0); bx(o, 0.95, 0.18, 0.95, m, 0, 2.82, 0);
      o.boxes.push([0, 0, 0, 0.62, 3, 0.62]);
    },
    table(o) {
      bx(o, 1.5, 0.08, 0.9, wood(), 0, 0.68, 0);
      for (const x of [-1, 1]) for (const z of [-1, 1]) bx(o, 0.08, 0.68, 0.08, wood(), x * 0.66, 0, z * 0.36);
    },
    chair(o) {
      const m = wood();
      bx(o, 0.45, 0.06, 0.45, m, 0, 0.42, 0); bx(o, 0.45, 0.5, 0.05, m, 0, 0.48, -0.2);
      for (const x of [-1, 1]) for (const z of [-1, 1]) bx(o, 0.05, 0.42, 0.05, m, x * 0.19, 0, z * 0.19);
    },
    bed(o) {
      bx(o, 1.1, 0.3, 2.1, wood(), 0, 0.05, 0); bx(o, 1.02, 0.22, 2, col(0xf3eef2), 0, 0.35, 0);
      bx(o, 1.06, 0.06, 1.3, col(0xd98fb0), 0, 0.54, 0.34); bx(o, 0.7, 0.12, 0.35, col(0xffffff), 0, 0.57, -0.72, false); bx(o, 1.1, 1, 0.08, wood(), 0, 0, -1.06);
    },
    bench(o) {
      const m = col(0x3a2b22), f = col(0x1d1d20);
      for (let k = 0; k < 3; k++) { bx(o, 1.8, 0.05, 0.13, m, 0, 0.42, -0.1 + k * 0.16, false); bx(o, 1.8, 0.12, 0.04, m, 0, 0.55 + k * 0.17, -0.22, false); }
      for (const s of [-1, 1]) { bx(o, 0.06, 0.42, 0.5, f, s * 0.75, 0, 0, false); bx(o, 0.06, 1.0, 0.06, f, s * 0.75, 0, -0.25, false); }
      o.boxes.push([0, 0, 0.05, 1.8, 0.47, 0.5], [0, 0.47, -0.22, 1.8, 0.55, 0.08]);
    },
    lamp(o) {
      const m = col(0x2c2c33);
      cyl(o, 0.06, 0.1, 3.6, m, 0, 0, 0); cyl(o, 0.2, 0.24, 0.15, m, 0, 0, 0); cyl(o, 0.03, 0.26, 0.2, m, 0, 3.98, 0);
      add(o, new THREE.SphereGeometry(0.2, 16, 12), once('bulb', () => new THREE.MeshBasicMaterial({ color: 0xffe9b0 })), 0, 3.78, 0);
      pic(o, '', 2.2, 2.2, 3.78, { material: once('lglow', () => new THREE.MeshBasicMaterial({ map: glowTex('rgba(255,225,150,0.6)'), transparent: true, depthWrite: false })) });
      o.boxes.push([0, 0, 0, 0.22, 4.1, 0.22]);
    },
    fence(o) {
      const m = col(0xf6f3ee);
      for (let k = 0; k < 8; k++) bx(o, 0.14, 0.95, 0.03, m, -0.875 + k * 0.25, 0.05, 0.03, false);
      for (const y of [0.25, 0.7]) bx(o, 2, 0.08, 0.04, m, 0, y, 0, false);
      o.boxes.push([0, 0, 0.02, 2, 1, 0.1]);
    },
    tree(o) {
      cyl(o, 0.14, 0.22, 2.4, col(0x5e4a3a), 0, 0, 0, 9);
      const leaf = once('leaf', () => lam({ map: PHOTO.grass, color: 0x93b77a }));
      for (const [x, y, z, r] of [[0, 3, 0, 1.25], [0.8, 3.5, 0.3, 0.85], [-0.7, 3.4, -0.4, 0.9], [0.1, 4, -0.2, 0.8]]) add(o, new THREE.IcosahedronGeometry(r, 2), leaf, x, y, z);
      o.boxes.push([0, 0, 0, 0.36, 2.1, 0.36], [0, 2.1, 0, 1.9, 2.3, 1.9]);
    },
    bush(o) {
      const leaf = once('bush', () => lam({ map: PHOTO.grass, color: 0x7fa86a }));
      for (const [x, y, z, r] of [[0, 0.4, 0, 0.5], [0.4, 0.3, 0.1, 0.36], [-0.4, 0.32, -0.05, 0.38]]) add(o, new THREE.IcosahedronGeometry(r, 2), leaf, x, y, z);
      o.boxes.push([0, 0, 0, 1.3, 0.75, 0.7]);
    },
    house(o, i) {
      const n = Math.abs(Math.round(i.x * 7 + i.z * 13)) % HOUSE_COLORS.length;
      const all = once('house', houseParts);
      for (const [geo, m, locals, tinted] of [...all.slice(0, 14), ...all.slice(16, 18)])       // the house itself, without its garden
        for (const lm of locals) {
          const k = add(o, geo.clone(), tinted ? once('house' + n, () => { const c = m.clone(); c.color.set(HOUSE_COLORS[n]); return c; }) : m, 0, 0, 0);
          k.applyMatrix4(lm);
        }
      o.boxes.push(...HOUSE_BOXES.slice(0, 6));
    },
    balloon(o) { pic(o, 'party_balloon.png', 0.6, 0.7, 1.7, { bob: 0.08 }); bx(o, 0.008, 1.35, 0.008, col(0xffffff), 0, 0, 0, false); },
    daisy(o) { pic(o, 'bench_daisy.png', 0.94, 1, 0.5); },
    blueflower(o) { pic(o, 'bench_blueflower.png', 0.9, 0.9, 0.45); },
    mushroom(o) { pic(o, 'bench_mushroom.png', 0.76, 0.7, 0.35); },
    floateye(o) { pic(o, 'tunnel_eye.png', 0.7, 0.4, 1.3, { face: 'stare', bob: 0.1, mat: { fog: false } }); },
    bigeye(o) { pic(o, 'field_eye.png', 4.4, 3, 3, { face: 'stare' }); },
    cloud(o) { pic(o, 'plain_cloud1.png', 4.2, 2, 5, { bob: 0.2 }); },
    smile(o) { pic(o, 'hill_sun.png', 6, 6, 9, { bob: 0.15 }); },
  };

  const V = new THREE.Vector3(), N = new THREE.Vector3();
  // tile textures by where a wall is in the world, so walls that meet or overlap line up
  function worldUV(mesh, tile) {
    const p = mesh.geometry.attributes.position, n = mesh.geometry.attributes.normal, uv = mesh.geometry.attributes.uv;
    for (let k = 0; k < p.count; k++) {
      V.fromBufferAttribute(p, k).applyMatrix4(mesh.matrixWorld); N.fromBufferAttribute(n, k).transformDirection(mesh.matrixWorld);
      if (Math.abs(N.y) > 0.5) uv.setXY(k, V.x / tile, V.z / tile);
      else if (Math.abs(N.x) > 0.5) uv.setXY(k, V.z / tile, V.y / tile);
      else uv.setXY(k, V.x / tile, V.y / tile);
    }
  }
  // -> { group, boxes: THREE.Box3[] in world space }
  function build(item) {
    const o = { group: new THREE.Group(), boxes: [] };
    make[item.k](o, item);
    o.group.position.set(item.x, item.y, item.z);
    o.group.rotation.y = item.r * Math.PI / 2;
    o.group.updateMatrixWorld(true);
    for (const m of o.group.children) if (m.userData.tile) worldUV(m, m.userData.tile);
    const boxes = o.boxes.map(([x, y0, z, w, h, d]) =>
      new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(x, y0 + h / 2, z), new THREE.Vector3(w, h, d)).applyMatrix4(o.group.matrixWorld));
    return { group: o.group, boxes };
  }

  // flat pictures turn to face the viewer; some bob up and down
  const Q = new THREE.Quaternion();
  function faceViewer(meshes, eye, t) {
    for (const m of meshes) {
      const p = m.parent, u = m.userData;
      if (u.bob) m.position.y = u.baseY + Math.sin(t * 1.3 + p.position.x * 2 + p.position.z) * u.bob;
      if (u.face === 'stare') m.lookAt(eye);
      else { m.rotation.set(0, Math.atan2(eye.x - p.position.x, eye.z - p.position.z) - p.rotation.y, 0); }
    }
  }

  // join everything that never moves into one mesh per material, so a big map still runs smoothly on a Quest
  function merge(groups) {
    const by = new Map(), out = [], nm = new THREE.Matrix3();
    for (const g2 of groups) for (const m of g2.children) {
      if (m.userData.face) continue;
      m.updateMatrixWorld(true);
      if (!by.has(m.material)) by.set(m.material, []);
      by.get(m.material).push(m);
    }
    for (const [material, meshes] of by) {
      const pos = [], nor = [], uvs = [];
      for (const m of meshes) {
        const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
        const { position: p, normal: n, uv } = geo.attributes;
        nm.getNormalMatrix(m.matrixWorld);
        for (let k = 0; k < p.count; k++) {
          V.fromBufferAttribute(p, k).applyMatrix4(m.matrixWorld); N.fromBufferAttribute(n, k).applyMatrix3(nm).normalize();
          pos.push(V.x, V.y, V.z); nor.push(N.x, N.y, N.z); uvs.push(uv ? uv.getX(k) : 0, uv ? uv.getY(k) : 0);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      const mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = mesh.receiveShadow = true;
      out.push(mesh);
    }
    return out;
  }

  const skies = {
    sunset: { bg: () => TEX.goldenSky, fog: [0xf0caa4, 14, 70], hemi: [0xdcd6ec, 0x8a7d55, 1.4], sun: [0xffc58f, 2.6, [26, 14, -14]], tone: 1.2 },
    day: { bg: () => once('dayBg', () => new THREE.Color(0x86c5f2)), fog: [0xb9defa, 30, 110], hemi: [0xeaf5ff, 0x9fb58a, 1.9], sun: [0xfff4dc, 2.0, [14, 26, 9]], tone: 0 },
    pink: { bg: () => TEX.pinkSky, fog: [0xf6dcea, 14, 70], hemi: [0xfff0fa, 0xe6c8f0, 2.2], sun: [0xffeef6, 0.9, [-8, 26, 9]], tone: 0 },
    fog: { bg: () => once('fogBg', () => new THREE.Color(0xc4c8cd)), fog: [0xc4c8cd, 1, 13], hemi: [0xe8ecf0, 0x9a9da0, 1.7], sun: [0xffffff, 0.2, [5, 26, 9]], tone: 0 },
    night: { bg: () => once('nightBg', () => new THREE.Color(0x020206)), fog: [0x020206, 4, 34], hemi: [0x6a78a8, 0x151820, 0.12], sun: [0x8090c0, 0.02, [5, 26, 9]], tone: 0, torch: true },
  };

  return { build, merge, faceViewer, wallMat, floorMat, skies };
}
