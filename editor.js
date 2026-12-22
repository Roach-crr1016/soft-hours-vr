// THE MAP MAKER: build your own map with a mouse and keyboard, then play it or send it to a headset.
import { KINDS, LOOKS, FLOORS, SKIES, SIZES, REACH, DOOR_W, maxItems, newMap, cleanMap, cutWalls, usedAssets } from './maps.js';
import { createMakers } from './makers.js';

const SNAP = 0.5;
const CSS = `
#ed { position: fixed; inset: 0; z-index: 12; pointer-events: none; color: #6b5a7a; font: 14px "Trebuchet MS", system-ui, sans-serif; }
#ed[hidden], #ed [hidden] { display: none !important; }
#ed > * { pointer-events: auto; }
#ed button { font: inherit; color: #7a5f92; background: #fff6fb; border: 2px solid #d9c6e6; border-radius: 12px; padding: 7px 12px; cursor: pointer; }
#ed button:hover { border-color: #a884c4; }
#ed button:disabled { opacity: 0.4; cursor: default; }
#ed button:focus-visible, #ed input:focus-visible, #ed select:focus-visible { outline: 3px solid #7d4fb0; outline-offset: 1px; }
#ed button.on { background: #8a6fa0; color: #fff; border-color: #6d5385; }
#ed button.go { background: #3f9c62; border-color: #2f7d4c; color: #fff; }
#ed input, #ed select { font: inherit; color: #5b4a6a; background: #fff; border: 2px solid #d9c6e6; border-radius: 10px; padding: 6px 8px; box-sizing: border-box; }
#edTop { position: absolute; left: 0; right: 0; top: 0; display: flex; gap: 8px; align-items: center; padding: 8px 10px; background: #f6e8f6ee; }
#edTop .gap { flex: 1; }
#edName { width: 190px; font-size: 16px; }
#edLeft { position: absolute; left: 0; top: 54px; bottom: 0; width: 212px; overflow-y: auto; background: #f6e8f6ee; padding: 8px 10px; box-sizing: border-box; }
#edRight { position: absolute; right: 0; top: 54px; width: 206px; max-height: calc(100% - 126px); overflow-y: auto; background: #f6e8f6ee; padding: 8px 12px 12px; box-sizing: border-box; border-radius: 0 0 0 14px; }
#ed h3 { margin: 12px 0 6px; font-size: 14px; font-weight: bold; color: #7a5f92; }
#ed h3:first-child { margin-top: 2px; }
#edLeft .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
#edLeft .grid button { padding: 4px; display: flex; flex-direction: column; align-items: center; font-size: 12px; gap: 2px; }
#edLeft canvas { width: 76px; height: 58px; border-radius: 8px; }
#edRight label { display: block; margin: 8px 0 3px; }
#edRight select, #edRight input[type=range] { width: 100%; }
#ed button.wide { width: 100%; margin-top: 6px; }
#edLeft .grid { margin-bottom: 4px; }
#edRight label.tick { display: flex; gap: 8px; align-items: center; }
#edBar { position: absolute; bottom: 16px; left: 50%; transform: translateX(-50%); display: flex; gap: 8px; align-items: center; background: #f6e8f6ee; padding: 8px 12px; border-radius: 16px; }
#edHint { position: absolute; bottom: 74px; left: 50%; transform: translateX(-50%); background: #3c2f49dd; color: #fff; padding: 6px 14px; border-radius: 12px; white-space: nowrap; pointer-events: none; }
#edView { position: absolute; right: 14px; bottom: 16px; display: flex; gap: 6px; }
#edSend { position: absolute; inset: 0; background: #3c2f4999; display: flex; align-items: center; justify-content: center; }
#edSend > div { background: #fbf1fa; border-radius: 20px; padding: 22px 30px; width: 460px; max-width: 90vw; font-size: 16px; line-height: 1.5; box-sizing: border-box; }
#edSend h2 { margin: 0 0 8px; font-weight: normal; color: #8a6fa0; }
#edCode { font-size: 60px; letter-spacing: 16px; color: #8a6fa0; text-align: center; min-height: 80px; line-height: 80px; }
#edSend ol { padding-left: 22px; margin: 8px 0; }
`;
const HTML = `
<div id="edTop">
  <button id="edBack">&larr; Menu</button>
  <input id="edName" maxlength="40" aria-label="Map name">
  <button id="edUndo">Undo</button><button id="edRedo">Redo</button>
  <button id="edSave">Save</button><span id="edSaved" role="status"></span>
  <span class="gap"></span>
  <button id="edSendBtn">Send to headset</button>
  <button id="edPlay" class="go">&#9654; Play</button>
</div>
<div id="edLeft">
  <div class="grid"><button id="edMove">Move things</button><button id="edErase">Erase</button><button id="edPaint">Paint</button><button id="edWipe">Unpaint</button></div>
  <div id="edKinds"></div>
  <h3>My things</h3>
  <div class="grid" id="edOwn"></div>
  <button id="edNewThing" class="wide">+ Make a thing</button>
</div>
<div id="edRight">
  <h3>Texture</h3>
  <label for="edLook">For walls and Paint</label><select id="edLook"></select>
  <button id="edUpload" class="wide">+ Upload a picture</button>
  <button id="edNewPic" class="wide">+ Draw a texture</button>
  <button id="edPics" class="wide">Change my textures and things</button>
  <label for="edTall">Wall height</label><select id="edTall"><option value="0">Low</option><option value="1">Normal</option><option value="2">Tall</option></select>
  <div id="edCut"><label for="edClip">Hide everything above</label><input id="edClip" type="range" min="0.5" max="40" step="0.5"></div>
  <div id="edOwnMap">
  <h3>Whole map</h3>
  <label for="edSize">Size</label><select id="edSize"></select>
  <label for="edFloor">Floor</label><select id="edFloor"></select>
  <label for="edSky">Sky</label><select id="edSky"></select>
  <label for="edEdge">Edge of the map</label><select id="edEdge"><option value="open">Open, fades away</option></select>
  <label class="tick"><input type="checkbox" id="edCeil"> Ceiling (shows when you play)</label>
  <label class="tick"><input type="checkbox" id="edBw"> Black and white</label>
  <h3>Monster</h3>
  <label for="edSpeed">Speed</label><select id="edSpeed"><option value="slow">Slow</option><option value="normal">Normal</option><option value="fast">Fast</option></select>
  <label for="edRule">It moves</label><select id="edRule"><option value="look">Only when you look away</option><option value="always">All the time</option></select>
  </div>
</div>
<div id="edHint" role="status"></div>
<div id="edBar" hidden>
  <b id="edSel"></b>
  <button id="edTurn">Turn (R)</button><button id="edUp">Up</button><button id="edDown">Down</button><button id="edCopy">Copy</button><button id="edDel">Delete</button>
</div>
<div id="edView">
  <button id="edL" aria-label="Turn view left">&#8634;</button><button id="edR" aria-label="Turn view right">&#8635;</button>
  <button id="edIn" aria-label="Zoom in">+</button><button id="edOut" aria-label="Zoom out">&minus;</button><button id="edTopV">From above</button>
</div>
<div id="edSend" hidden><div role="dialog" aria-labelledby="edSendH">
  <h2 id="edSendH">Send to headset</h2>
  <ol><li>Open the game in your headset.</li><li>Press "map maker" (type your password the first time), then "get a map with a code".</li><li>Type these letters:</li></ol>
  <div id="edCode"></div>
  <p id="edSendMsg" role="status"></p>
  <button id="edLink">Copy a link instead</button> <button id="edSendX">Close</button>
</div></div>`;

export function createEditor({ THREE, renderer, kit: getKit, store, library, openBase, closeBase, sendMap, encodeMap, peerOptions, play, exit }) {
  let kit, root = null, map = null, open = false, tool = 'move', turn = 0, selected = -1, look = 'brick', tall = 1;
  let lib = { pics: [], things: [] }, back = null, repainted = null, clipY = 30, hoverAt = 0, makers = null;
  let undo = [], redo = [], last = '', stopSend = null, dirtyThumbs = false, thumbsAt = -9, hintT = 0;
  const $ = (id) => document.getElementById(id);

  // ---- 3D view
  const ownScene = new THREE.Scene();
  let scene = ownScene;                       // or the game's scene, while changing one of its levels
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 600);
  const hemi = new THREE.HemisphereLight(0xffffff, 0xb8b0c0, 2.2), sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(12, 30, 18); ownScene.add(hemi, sun);
  const clip = [new THREE.Plane(new THREE.Vector3(0, -1, 0), 30)];
  const view = { x: 0, y: 0, z: 4, yaw: 0, pitch: 0.95, dist: 32 };
  let things = [], floor = null, grid = null, cards = [];
  const ghost = new THREE.Group(); ownScene.add(ghost);
  const frame = new THREE.Box3Helper(new THREE.Box3(), 0x7d2fd0); frame.visible = false; ownScene.add(frame);
  frame.material.depthTest = false;
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), flat = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitP = new THREE.Vector3();

  const drop = (g) => { scene.remove(g); g.traverse((m) => { if (m.geometry) m.geometry.dispose(); }); };
  // one mesh per material instead of one per plank and post
  function light(group) {
    const back2 = group.matrixWorld.clone().invert(), solid = group.children.filter((m) => !m.userData.face);
    for (const m of kit.merge([group])) { m.geometry.applyMatrix4(back2); group.add(m); }
    for (const m of solid) { group.remove(m); m.geometry.dispose(); }
    return group;
  }
  const forget = () => { for (const t of things) drop(t.group); things = []; cards = []; };
  function rebuild() {
    // things that didn't change are kept as they are, so a big map stays quick to work on
    const kept = new Map();
    for (const t of things) { if (kept.has(t.key)) kept.get(t.key).push(t); else kept.set(t.key, [t]); }
    if (floor) { drop(floor); drop(grid); floor = grid = null; }
    things = map.items.map((item, i) => {
      const key = JSON.stringify(item), t = kept.get(key)?.pop() || { key, group: light(kit.build(item).group) };
      t.group.traverse((m) => { m.userData.thing = i; });
      scene.add(t.group);
      return t;
    });
    for (const old of kept.values()) for (const t of old) drop(t.group);
    cards = things.flatMap((t) => t.group.children.filter((m) => m.userData.face));
    if (repainted) { repainted(); repainted = null; }
    if (selected >= map.items.length) selected = -1;
    if (map.base) { repainted = kit.repaint(back.found, map.paint); showSelected(); return; }
    const S = map.size, geo = new THREE.PlaneGeometry(S, S); geo.rotateX(-Math.PI / 2);
    const uv = geo.attributes.uv, tile = kit.tileOf(map.floor, FLOORS);
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * S / tile, uv.getY(i) * S / tile);
    floor = new THREE.Mesh(geo, kit.floorMat(map.floor)); scene.add(floor);
    grid = new THREE.GridHelper(S, S, 0x6a4a8a, 0x8a7a9a); grid.position.y = 0.012; grid.material.transparent = true; grid.material.opacity = 0.28; scene.add(grid);
    const sky = kit.skies[map.sky];
    scene.background = map.sky === 'night' ? new THREE.Color(0x4a4a66) : sky.bg();        // night is drawn lighter here so you can see what you build
    showSelected();
  }
  function showSelected() {
    const it = map.items[selected];
    frame.visible = !!it;
    $('edBar').hidden = !it;
    if (!it) return;
    things[selected].group.updateMatrixWorld(true);
    frame.box.setFromObject(things[selected].group).expandByScalar(0.06);
    $('edSel').textContent = it.k === 'own' && kit.thing(it.a) ? kit.thing(it.a).n : KINDS[it.k].label;
    $('edCopy').disabled = !!KINDS[it.k].only; $('edDel').disabled = it.k === 'start';
    $('edUp').disabled = $('edDown').disabled = !!KINDS[it.k].monster;
  }

  // ---- history and saving. Every change is saved straight away, so nothing is lost if the page closes.
  function save(shout) {
    Object.assign(map, usedAssets(map, lib));
    try { store.save(map); $('edSaved').textContent = shout ? 'Saved!' : 'saved'; }
    catch (e) { $('edSaved').textContent = 'NOT saved: this browser is out of space or blocks saving'; }
  }
  const pack = () => JSON.stringify({ ...map, t: 0, pics: 0, things: 0 });
  function commit() {
    const now = pack();
    if (now === last) return;
    undo.push(last); if (undo.length > 100) undo.shift();
    redo = []; last = now;
    map.t = Date.now();
    save(); rebuild(); buttons();
  }
  function travel(from, to) {
    if (!from.length) return;
    to.push(last); last = from.pop();
    map = { ...JSON.parse(last), t: Date.now() };
    Object.assign(map, usedAssets(map, lib));
    selected = -1; fillForm(); save(); rebuild(); buttons();
  }
  const buttons = () => { $('edUndo').disabled = !undo.length; $('edRedo').disabled = !redo.length; };

  function hint(text, secs = 0) { $('edHint').textContent = text; $('edHint').hidden = !text; hintT = secs; }
  const HINTS = {
    move: 'Click a thing to pick it, drag to move it. Right-drag turns the view, the wheel zooms, WASD moves around.',
    erase: 'Click a thing to erase it.', paint: 'Pick a texture on the right, then click what to paint.', wipe: 'Click something you painted to get its old look back.', wall: 'Press and drag to draw a wall.', room: 'Press and drag to draw four walls.',
    doorway: 'Click on a wall to cut a doorway in it.', exit: 'Click a wall or the ground. Touching this door is how you escape.',
    start: 'Click where you begin. The arrow is the way you face.', box: 'Click to place. The exit opens once every music box is found.',
    eye: 'Click where the monster begins. A map has one monster.', tall: 'Click where the monster begins. A map has one monster.',
  };
  function setTool(t) {
    tool = t; selected = t === 'move' ? selected : -1; clearGhost(); showSelected();
    for (const b of $('ed').querySelectorAll('[data-tool]')) { b.classList.toggle('on', b.dataset.tool === t); b.setAttribute('aria-pressed', b.dataset.tool === t); }
    hint(HINTS[t] || 'Click to place. R turns it. You can stack things on top of each other.');
  }

  // ---- pointing at the map
  const edge = () => (map.base ? REACH : map.size / 2);
  const clampIn = (v) => Math.max(-edge(), Math.min(edge(), v));
  const snap = (v) => clampIn(Math.round(v / SNAP) * SNAP);
  function aim(e) {
    const r = renderer.domElement.getBoundingClientRect();
    mouse.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2);
    ray.setFromCamera(mouse, camera);
  }
  const seen = (h) => !map.base || h.point.y <= clipY;
  const thingAt = () => { const h = ray.intersectObjects(things.map((t) => t.group), true).find(seen); return h ? { i: h.object.userData.thing, h } : null; };
  const level = (y) => { flat.constant = -y; return ray.ray.intersectPlane(flat, hitP) ? hitP.clone() : null; };     // where the pointer meets a flat height
  // the part of the game's level under the pointer (the sky doesn't count)
  const backAt = () => ray.intersectObject(back.L.root, true).find((h) => h.object.isMesh && h.object.visible && h.face && back.found.keys.has([].concat(h.object.material)[h.face.materialIndex || 0] || h.object.material) && seen(h));
  const ground = () => { if (map.base) { const h = backAt(); if (h) return h.point.clone(); } return level(view.y); };
  // the wall under the pointer (or right next to it on the ground), for doors
  function wallNear(p, hit) {
    let i = hit ? hit.i : -1;
    if (hit && map.items[i].k === 'wall') p = hit.h.point;
    else i = p ? map.items.findIndex((w) => w.k === 'wall' && Math.abs((w.r % 2 ? p.x : p.z) - (w.r % 2 ? w.x : w.z)) < 0.4 && Math.abs((w.r % 2 ? p.z : p.x) - (w.r % 2 ? w.z : w.x)) <= w.l / 2) : -1;
    return i < 0 ? null : { w: map.items[i], a: map.items[i].r % 2 ? p.z : p.x };
  }
  // what would be placed if you clicked now
  function candidate() {
    const own = tool.startsWith('own:'), k = own ? 'own' : tool, extra = own ? { a: tool.slice(4) } : {};
    const hit = thingAt(), p = ground();
    if (k === 'doorway' || k === 'exit') {
      const n = wallNear(p, hit);
      if (n) {
        const { w } = n, c = w.r % 2 ? w.z : w.x, half = Math.max(0, w.l / 2 - (k === 'doorway' ? DOOR_W / 2 : 0.6));
        const a = Math.max(c - half, Math.min(c + half, Math.round(n.a / 0.25) * 0.25));
        const flip = k === 'exit' && turn > 1 ? 2 : 0;
        return { k, x: w.r % 2 ? w.x : a, y: w.y, z: w.r % 2 ? a : w.z, r: w.r % 2 + flip, ...(k === 'doorway' ? { h: w.h, m: w.m } : {}) };
      }
    }
    let at = p, y = map.base && p ? Math.round(p.y * 1000) / 1000 : 0;
    if (hit && !KINDS[k].monster && hit.h.face && !hit.h.object.userData.face) {
      const top = hit.h.face.normal.clone().transformDirection(hit.h.object.matrixWorld).y > 0.7;
      if (top && map.items[hit.i].k !== 'start') { at = hit.h.point; y = Math.min(map.base ? 200 : 30, Math.round(at.y * 1000) / 1000); }
    }
    if (!at || Math.abs(at.x) > edge() + 1 || Math.abs(at.z) > edge() + 1) return null;
    return { k, x: snap(at.x), y, z: snap(at.z), r: turn, ...extra, ...(k === 'doorway' ? { h: tall, m: look } : {}) };
  }
  function clearGhost() { for (const c of [...ghost.children]) { ghost.remove(c); c.traverse((m) => { if (m.geometry) m.geometry.dispose(); }); } }
  function showGhost(items) { clearGhost(); for (const i of items) ghost.add(kit.build(i).group); }
  function room4() {
    if (map.items.length < maxItems(map)) return true;
    hint('This map is full. Erase something first.', 4); return false;
  }
  const wall = (x0, z0, x1, z1, y = drag && drag.a ? drag.a.y : 0) => {
    const alongX = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
    if (alongX) z1 = z0; else x1 = x0;
    const l = Math.abs(x1 - x0) + Math.abs(z1 - z0);
    return l < SNAP ? [] : [{ k: 'wall', x: (x0 + x1) / 2, y, z: (z0 + z1) / 2, r: alongX ? 0 : 1, l, h: tall, m: look }];
  };
  const drawn = (a, b) => (tool === 'wall' ? wall(a.x, a.z, b.x, b.z)
    : Math.abs(a.x - b.x) < 1 || Math.abs(a.z - b.z) < 1 ? []
      : [...wall(a.x, a.z, b.x, a.z), ...wall(a.x, b.z, b.x, b.z), ...wall(a.x, a.z, a.x, b.z), ...wall(b.x, a.z, b.x, b.z)]);

  function place(it) {
    if (!it || !room4()) return;
    const kind = KINDS[it.k];
    if (kind.only) map.items = map.items.filter((o) => (kind.monster ? !KINDS[o.k].monster : o.k !== it.k));
    if (it.k === 'doorway') map.items = cutWalls(map.items, it);
    map.items.push(it);
    clearGhost(); commit();
  }
  function erase(i) {
    if (map.items[i].k === 'start') { hint('Every map needs a start. You can move it instead.', 4); return; }
    map.items.splice(i, 1); selected = -1; commit();
  }

  // paint whatever is under the pointer (m = null: take the paint off)
  function paint(m) {
    const h = thingAt(), b = map.base ? backAt() : null;
    if (h && !(b && b.distance < h.h.distance)) {
      const it = map.items[h.i];
      if (it.k === 'wall' || it.k === 'doorway') { it.m = m || 'concrete'; commit(); } else hint('Only walls, floors and the game\'s own levels can be painted. For other shapes, make a thing.', 5);
      return;
    }
    if (b) {
      const key = back.found.keys.get([].concat(b.object.material)[b.face.materialIndex || 0] || b.object.material);
      map.paint = map.paint.filter((p) => p.i !== key);
      if (m) map.paint.push({ i: key, m });
      commit(); return;
    }
    if (!map.base && ground()) { map.floor = m && (kit.floorHas(m) || FLOORS[m]) ? m : m ? map.floor : 'grass'; if (m && map.floor !== m) hint('For the floor, use one of your own textures or the Floor menu.', 5); fillForm(); commit(); }
  }

  function hover() {
    if (tool === 'wall' || tool === 'room') { const p = ground(); if (p) { const x = snap(p.x), z = snap(p.z); showGhost([{ k: 'wall', x, y: map.base ? p.y : 0, z, r: 0, l: 0.25, h: tall, m: look }]); } return; }
    const c = candidate(); if (c) showGhost([c]); else clearGhost();
  }

  let drag = null;       // { mode: 'view' | 'pan' | 'draw' | 'thing', ... }
  const el = renderer.domElement;
  el.addEventListener('contextmenu', (e) => { if (open) e.preventDefault(); });
  el.addEventListener('pointerdown', (e) => {
    if (!open) return;
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    el.setPointerCapture(e.pointerId);
    if (e.button === 2) { drag = { mode: 'view' }; return; }
    if (e.button === 1) { e.preventDefault(); drag = { mode: 'pan' }; return; }
    aim(e);
    if (tool === 'wall' || tool === 'room') { const p = ground(); if (p) drag = { mode: 'draw', a: { x: snap(p.x), y: map.base ? Math.round(p.y * 1000) / 1000 : 0, z: snap(p.z) } }; return; }
    if (tool === 'paint' || tool === 'wipe') { paint(tool === 'paint' ? look : null); return; }
    if (tool === 'erase') { const h = thingAt(); if (h) erase(h.i); return; }
    if (tool === 'move') {
      const h = thingAt(); selected = h ? h.i : -1; showSelected();
      if (h) {
        const it = map.items[h.i], p = level(it.y);
        if (p) drag = { mode: 'thing', dx: it.x - p.x, dz: it.z - p.z };
      } else drag = { mode: 'pan' };
      return;
    }
    place(candidate());
  });
  el.addEventListener('pointermove', (e) => {
    if (!open) return;
    aim(e);
    if (!drag) {
      if (tool === 'move' || tool === 'erase' || tool === 'paint' || tool === 'wipe') return;
      const now = performance.now();
      if (now < hoverAt) return;                                // looking things up in a whole level is slow, so leave room to draw
      hover(); hoverAt = performance.now() + Math.max(30, (performance.now() - now) * 4);
      return;
    }
    if (drag.mode === 'view') { view.yaw -= e.movementX * 0.006; view.pitch = Math.max(0.15, Math.min(1.55, view.pitch + e.movementY * 0.006)); }
    if (drag.mode === 'pan') pan(-e.movementX * view.dist * 0.0013, -e.movementY * view.dist * 0.0013);
    if (drag.mode === 'draw') {
      const p = level(drag.a.y); if (!p) return;
      const w = drag.items = drawn(drag.a, { x: snap(p.x), z: snap(p.z) });
      showGhost(w);
      if (w.length) hint(tool === 'wall' ? `${w[0].l} m long` : `${w[0].l} m by ${w[2].l} m`);
    }
    if (drag.mode === 'thing') {
      const it = map.items[selected], p = level(it.y);
      if (!p) return;
      const fine = it.k === 'wall' || it.k === 'doorway' || it.k === 'exit' ? 0.25 : SNAP;
      const nx = clampIn(Math.round((p.x + drag.dx) / fine) * fine), nz = clampIn(Math.round((p.z + drag.dz) / fine) * fine);
      if (nx === it.x && nz === it.z) return;
      it.x = nx; it.z = nz;
      things[selected].group.position.set(nx, it.y, nz); showSelected();
    }
  });
  const done = () => {
    if (!drag) return;
    const d = drag; drag = null;
    if (d.mode === 'draw') {
      clearGhost(); hint(HINTS[tool]);
      if (d.items && d.items.length && map.items.length + d.items.length <= maxItems(map)) { map.items.push(...d.items); commit(); } else if (d.items && d.items.length) room4() && hint('Not enough room left in this map for that.', 4);
    }
    if (d.mode === 'thing') commit();
  };
  el.addEventListener('pointerup', () => { if (open) done(); });
  el.addEventListener('pointercancel', () => { if (open) done(); });
  el.addEventListener('wheel', (e) => { if (open) { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.001)); } }, { passive: false });
  const zoom = (k) => { view.dist = Math.max(4, Math.min(110, view.dist * k)); };
  function pan(right, toward) {
    const c = Math.cos(view.yaw), s = Math.sin(view.yaw);
    if (back && back.L.groundAt) { const y = back.L.groundAt(view.x, view.z); if (Number.isFinite(y) && y > -20) view.y = y; }
    view.x = clampIn(view.x + c * right + s * toward); view.z = clampIn(view.z - s * right + c * toward);
  }

  // ---- things you can do to the picked thing
  function act(what) {
    const it = map.items[selected];
    if (what === 'turn') {
      if (it) { it.r = (it.r + 1) % 4; commit(); } else { turn = (turn + 1) % 4; clearGhost(); if (last2) { aim(last2); const c = (KINDS[tool] || tool.startsWith('own:')) && tool !== 'wall' && tool !== 'room' && candidate(); if (c) showGhost([c]); } }
      return;
    }
    if (!it) return;
    if (what === 'up' && !KINDS[it.k].monster) it.y = Math.min(map.base ? 200 : 30, it.y + 0.25);
    if (what === 'down' && !KINDS[it.k].monster) it.y = Math.max(map.base ? -60 : 0, it.y - 0.25);
    if (what === 'del') { erase(selected); return; }
    if (what === 'copy') {
      if (KINDS[it.k].only || !room4()) return;
      map.items.push({ ...it, x: clampIn(it.x + 1), z: clampIn(it.z + 1) }); selected = map.items.length - 1;
    }
    commit();
  }
  let last2 = null; el.addEventListener('pointermove', (e) => { last2 = { clientX: e.clientX, clientY: e.clientY }; });
  const held = new Set();
  addEventListener('keyup', (e) => held.delete(e.code));
  addEventListener('blur', () => held.clear());
  addEventListener('keydown', (e) => {
    if (!open) return;
    if (makers.isOpen) return;
    if (!$('edSend').hidden) { if (e.key === 'Escape') closeSend(); return; }
    if (/^(INPUT|SELECT)$/.test(e.target.tagName)) return;
    if (e.ctrlKey || e.metaKey) {
      const k = e.key.toLowerCase();
      if (k === 'z') { e.preventDefault(); if (e.shiftKey) travel(redo, undo); else travel(undo, redo); }
      if (k === 'y') { e.preventDefault(); travel(redo, undo); }
      if (k === 's') { e.preventDefault(); save(true); }
      return;
    }
    held.add(e.code);
    if (e.code === 'KeyR') act('turn');
    if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); act('del'); }
    if (e.code === 'Escape') setTool('move');
  });

  // ---- panels
  function fill(sel, entries) { for (const [v, t] of entries) { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.append(o); } }
  const FORM = [['edSize', 'size', Number], ['edFloor', 'floor'], ['edSky', 'sky'], ['edEdge', 'edge'], ['edSpeed', 'speed'], ['edRule', 'rule']];
  function fillForm() {
    $('edName').value = map.name;
    menus();
    $('edOwnMap').hidden = !!map.base; $('edCut').hidden = !map.base; $('edClip').value = clipY; $('edName').disabled = !!map.base;
    for (const b of $('edKinds').querySelectorAll('[data-tool]')) b.hidden = !!map.base && KINDS[b.dataset.tool].group === 'Game';
    for (const h of $('edKinds').querySelectorAll('h3')) h.hidden = !!map.base && h.textContent === 'Game';
    if (!map.base) { for (const [id, key] of FORM) $(id).value = map[key]; $('edCeil').checked = map.ceiling; $('edBw').checked = map.bw; }
    $('edLook').value = look; $('edTall').value = tall;
  }
  // your own textures go in every texture menu, under "My textures"
  function menus() {
    for (const id of ['edLook', 'edFloor', 'edEdge']) {
      const sel = $(id), was = sel.value;
      sel.querySelector('optgroup')?.remove();
      if (lib.pics.length) { const g = document.createElement('optgroup'); g.label = 'My textures'; fill(g, lib.pics.map((p) => [p.id, p.n])); sel.append(g); }
      sel.value = was;
    }
    if (!LOOKS[look] && !lib.pics.some((p) => p.id === look)) look = 'brick';
    $('edPics').hidden = !lib.pics.length && !lib.things.length;
    $('edOwn').textContent = '';
    for (const a of lib.things) {
      const b = document.createElement('button'), c = document.createElement('canvas');
      b.dataset.tool = 'own:' + a.id; c.width = 152; c.height = 116; b.append(c, a.n);
      b.addEventListener('click', () => { setTool(b.dataset.tool); b.blur(); });
      b.classList.toggle('on', tool === b.dataset.tool);
      $('edOwn').append(b);
    }
  }
  // something in your collection changed: keep it, and show it everywhere
  function libChanged() {
    kit.setAssets(lib); forget();
    try { library.save(lib); } catch (e) { hint('This browser has no room left. Delete some textures first.', 8); }
    Object.assign(map, usedAssets(map, lib));
    fillForm(); map.t = Date.now(); save(); rebuild(); thumbs();
  }
  function init() {
    const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);
    const ui = document.createElement('div'); ui.id = 'ed'; ui.hidden = true; ui.innerHTML = HTML; document.body.append(ui);
    $('edMove').dataset.tool = 'move'; $('edErase').dataset.tool = 'erase'; $('edPaint').dataset.tool = 'paint'; $('edWipe').dataset.tool = 'wipe';
    makers = createMakers({ THREE, ui, lib: () => lib, map: () => map, changed: libChanged, preview: snapThing, usedAssets,
      pickLook: (id) => { look = id; $('edLook').value = id; }, pickThing: (id) => setTool('own:' + id) });
    const groups = {};
    for (const [k, kind] of Object.entries(KINDS)) {
      if (kind.hidden) continue;
      if (!groups[kind.group]) {
        const h = document.createElement('h3'), d = document.createElement('div');
        h.textContent = kind.group; d.className = 'grid'; $('edKinds').append(h, d); groups[kind.group] = d;
      }
      const b = document.createElement('button'), c = document.createElement('canvas');
      b.dataset.tool = k; c.width = 152; c.height = 116; b.append(c, kind.label); groups[kind.group].append(b);
    }
    for (const b of ui.querySelectorAll('[data-tool]')) b.addEventListener('click', () => { setTool(b.dataset.tool); b.blur(); });
    fill($('edLook'), Object.entries(LOOKS).map(([k, v]) => [k, v[0]]));
    fill($('edEdge'), Object.entries(LOOKS).map(([k, v]) => [k, v[0] + ' wall']));
    fill($('edFloor'), Object.entries(FLOORS).map(([k, v]) => [k, v[0]]));
    fill($('edSky'), Object.entries(SKIES).map(([k, v]) => [k, v[0]]));
    fill($('edSize'), SIZES.map((s, i) => [s, `${['Small', 'Medium', 'Big'][i]} (${s} m)`]));
    for (const [id, key, f] of FORM) $(id).addEventListener('change', () => {
      map[key] = f ? f($(id).value) : $(id).value;
      if (key === 'size') map.items = cleanMap(map).items;                 // pulls things back inside a smaller map
      commit();
    });
    $('edCeil').addEventListener('change', () => { map.ceiling = $('edCeil').checked; commit(); });
    $('edBw').addEventListener('change', () => { map.bw = $('edBw').checked; commit(); });
    $('edName').addEventListener('change', () => { map.name = $('edName').value.trim() || 'My map'; $('edName').value = map.name; commit(); });
    // with a wall picked, the wall menus change that wall; otherwise they set the next one you draw
    const wallMenu = () => {
      look = $('edLook').value; tall = +$('edTall').value; thumbs();
      const it = map.items[selected];
      if (it && (it.k === 'wall' || it.k === 'doorway')) { it.m = look; it.h = tall; commit(); }
    };
    $('edLook').addEventListener('change', wallMenu); $('edTall').addEventListener('change', wallMenu);
    const on = (id, f) => $(id).addEventListener('click', () => { f(); $(id).blur(); });
    on('edUndo', () => travel(undo, redo)); on('edRedo', () => travel(redo, undo)); on('edSave', () => save(true));
    on('edTurn', () => act('turn')); on('edUp', () => act('up')); on('edDown', () => act('down')); on('edCopy', () => act('copy')); on('edDel', () => act('del'));
    on('edL', () => { view.yaw += Math.PI / 8; }); on('edR', () => { view.yaw -= Math.PI / 8; });
    on('edIn', () => zoom(0.8)); on('edOut', () => zoom(1.25));
    on('edTopV', () => { const above = view.pitch > 1.5; view.pitch = above ? 0.95 : 1.55; $('edTopV').textContent = above ? 'From above' : 'From the side'; });
    on('edUpload', () => makers.upload()); on('edNewPic', () => makers.texture()); on('edPics', () => makers.list()); on('edNewThing', () => makers.thing());
    $('edClip').addEventListener('input', () => { clipY = +$('edClip').value; });
    on('edBack', () => { save(); hide(); map = null; exit(); });
    on('edPlay', () => { save(); play(map); });
    on('edSendBtn', openSend); on('edSendX', closeSend);
    $('edLink').addEventListener('click', async () => {
      try {
        const code = await encodeMap(map);
        if (code.length > 30000) { $('edSendMsg').textContent = 'This map has too many pictures for a link. Use the 4 letters instead.'; return; }
        const url = location.origin + location.pathname + '#map=' + code;
        await navigator.clipboard.writeText(url);
        $('edSendMsg').textContent = 'Link copied. Anyone who opens it can play this map.';
      } catch (e) { $('edSendMsg').textContent = 'The link could not be copied.'; }
    });
    THREE.DefaultLoadingManager.onLoad = () => { dirtyThumbs = true; };
  }
  function openSend() {
    save();
    $('edSend').hidden = false; $('edCode').textContent = ''; $('edSendMsg').textContent = 'getting a code…';
    if (typeof Peer === 'undefined') { $('edSendMsg').textContent = 'Sending could not load. Check your internet, or copy a link instead.'; return; }
    stopSend = sendMap(cleanMap(map), peerOptions(), {
      code: (c) => { $('edCode').textContent = c; $('edSendMsg').textContent = 'Keep this open until the map arrives.'; },
      sent: () => { $('edSendMsg').textContent = 'Sent! Your map is on the headset now.'; },
      error: (t) => { $('edCode').textContent = ''; $('edSendMsg').textContent = t + '. You can copy a link instead.'; },
    });
  }
  function closeSend() { if (stopSend) stopSend(); stopSend = null; $('edSend').hidden = true; }

  // little pictures on the buttons, drawn with the real models
  function studio(run) {
    const s2 = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 152 / 116, 0.1, 100), box = new THREE.Box3(), c = new THREE.Vector3(), size = new THREE.Vector3();
    s2.background = new THREE.Color(0xe9dcef); s2.add(new THREE.HemisphereLight(0xffffff, 0xb8b0c0, 2.2));
    const l = new THREE.DirectionalLight(0xffffff, 1.5); l.position.set(4, 8, 6); s2.add(l);
    const buf = new THREE.Vector2(); renderer.getSize(buf);
    const pr = renderer.getPixelRatio(), tone = renderer.toneMapping, cut = renderer.clippingPlanes;
    renderer.toneMapping = THREE.NoToneMapping; renderer.clippingPlanes = [];
    renderer.setPixelRatio(1); renderer.setSize(152, 116, false);
    run((canvas, items, near = 1.9, up = 0.3) => {
      const g = new THREE.Group();
      for (const i of items) g.add(kit.build(i).group);
      s2.add(g); box.setFromObject(g); box.getCenter(c); box.getSize(size);
      const d = size.length() * near;
      cam.position.set(c.x + d * 0.45, c.y + d * up, c.z + d * 0.85); cam.lookAt(c);
      kit.faceViewer(g.children.flatMap((q) => q.children.filter((m) => m.userData.face)), cam.position, 0);
      renderer.render(s2, cam);
      canvas.getContext('2d').drawImage(renderer.domElement, 0, 0, canvas.width, canvas.height);
      s2.remove(g); g.traverse((m) => { if (m.geometry) m.geometry.dispose(); });
    });
    renderer.toneMapping = tone; renderer.clippingPlanes = cut; renderer.setPixelRatio(pr); renderer.setSize(buf.x, buf.y);
  }
  function thumbs() {
    studio((shoot) => {
      const W = (x, z, r, l) => ({ k: 'wall', x, y: 0, z, r, l, h: 1, m: look });
      for (const b of $('ed').querySelectorAll('#edKinds button, #edOwn button')) {
        const k = b.dataset.tool, one = { k, x: 0, y: 0, z: 0, r: 0 };
        const items = k === 'wall' ? [W(0, 0, 0, 4)] : k === 'room' ? [W(0, -2, 0, 4), W(-2, 0, 1, 4), W(2, 0, 1, 4), W(0, 2, 0, 4)]
          : k === 'doorway' ? cutWalls([W(0, 0, 0, 4)], one).concat({ ...one, h: 1, m: look }) : k.startsWith('own:') ? [{ ...one, k: 'own', a: k.slice(4) }] : [one];
        shoot(b.querySelector('canvas'), items, k === 'box' ? 1.1 : 1.9, k === 'room' ? 0.9 : 0.3);
      }
    });
  }
  // a picture of a thing that isn't in the collection yet
  function snapThing(canvas, a) { kit.setAssets({ pics: lib.pics, things: [a] }); studio((shoot) => shoot(canvas, [{ k: 'own', a: a.id, x: 0, y: 0, z: 0, r: 0 }])); }

  function hide() {
    if (map && map.base) {                     // leave the game's own scene as we found it
      forget();
      if (repainted) { repainted(); repainted = null; }
      scene.remove(ghost, frame); scene = ownScene; scene.add(ghost, frame);
      back = null; renderer.clippingPlanes = []; closeBase();
    }
    makers.close(); closeSend(); open = false; $('ed').hidden = true; held.clear(); drag = null; clearGhost();
  }
  function show() {
    if (map.base) {
      const b = openBase(map.base); back = { L: b.L, found: kit.surfaces(b.L.root) };
      if (floor) { drop(floor); drop(grid); floor = grid = null; }
      forget();
      scene = b.scene; scene.add(ghost, frame);
    } else view.y = 0;
    open = true; $('ed').hidden = false;
    renderer.toneMapping = THREE.NoToneMapping; el.style.filter = '';
    fillForm(); rebuild(); buttons(); setTool(tool); thumbs();
  }
  function openMap(m) {
    if (!kit) { kit = getKit(); init(); }
    if (!m) { const names = new Set(store.all().map((o) => o.name)); let n = 1; while (names.has('My map ' + n)) n++; m = newMap('My map ' + n); }
    map = cleanMap(m);
    // your collection, plus anything this map brought with it
    lib = library.load();
    for (const key of ['pics', 'things']) for (const a of map[key]) if (!lib[key].some((o) => o.id === a.id)) lib[key].push(a);
    kit.setAssets(lib); forget(); try { library.save(lib); } catch (e) { /* the map still has its own copy */ }
    undo = []; redo = []; last = pack(); selected = -1; tool = 'move';
    Object.assign(view, { x: 0, z: 2, yaw: 0, pitch: 0.95, dist: (map.size || 34) * 0.95 });
    if (map.base) clipY = { tunnel: 2, nursery: 4, plain: 20 }[map.base] || 40;
    $('edSaved').textContent = '';
    show();
    if (map.base) { const p = back.L.start; Object.assign(view, { x: p.x, y: p.y, z: p.z - 4 }); pan(0, 0); if (clipY < 5) view.dist = 16; }
  }
  const eye = new THREE.Vector3();
  return {
    get isOpen() { return open; }, get map() { return map; }, get lib() { return lib; }, get back() { return back; }, setClip: (y) => { clipY = y; }, view, camera, thumbs,
    open: openMap, hide, resume: show,
    frame(dt, t) {
      if (hintT > 0) { hintT -= dt; if (hintT <= 0) hint(HINTS[tool] || ''); }
      const sp = view.dist * 0.7 * dt, k = (a, b) => (held.has(a) || held.has(b) ? sp : 0);
      pan(k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft'), k('KeyS', 'ArrowDown') - k('KeyW', 'ArrowUp'));
      const c = Math.cos(view.pitch) * view.dist;
      eye.set(view.x + Math.sin(view.yaw) * c, view.y + Math.sin(view.pitch) * view.dist, view.z + Math.cos(view.yaw) * c);
      camera.position.copy(eye); camera.lookAt(view.x, view.y, view.z);
      camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
      if (dirtyThumbs && t > thumbsAt + 1) { dirtyThumbs = false; thumbsAt = t; thumbs(); }
      kit.faceViewer(cards, eye, t);
      kit.faceViewer(ghost.children.flatMap((g) => g.children.filter((m) => m.userData.face)), eye, t);
      clip[0].constant = clipY; renderer.clippingPlanes = map.base ? clip : [];
      renderer.render(scene, camera);
    },
  };
}
