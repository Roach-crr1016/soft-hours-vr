// Two small windows of the map maker: draw a texture (or bring in a picture), and make your own thing to place.
import { LOOKS, SHAPES, cleanAssets, newId } from './maps.js';

const HTML = `
<div class="mk" id="mkPic" hidden><div role="dialog" aria-labelledby="mkPicH">
  <h2 id="mkPicH">Make a texture</h2>
  <div class="two">
    <canvas id="mkCanvas" width="256" height="256"></canvas>
    <div>
      <div class="row"><button id="mkBrush">Brush</button><button id="mkFill">Fill</button><button id="mkRub">Rubber</button><button id="mkUndo">Undo</button></div>
      <label for="mkCol">Colour</label><input type="color" id="mkCol" value="#b8323a">
      <label for="mkSize">Brush size</label><input type="range" id="mkSize" min="2" max="80" value="18">
      <div class="row"><button id="mkClear">Start again</button><button id="mkCut">Cut out background</button></div>
      <label for="mkFile">Or use a picture from your computer</label><input type="file" id="mkFile" accept="image/*">
    </div>
  </div>
  <label for="mkName">Name</label><input id="mkName" maxlength="40">
  <label for="mkTile">Size on walls and floors: <span id="mkTileT"></span></label><input type="range" id="mkTile" min="0.5" max="10" step="0.5" value="2">
  <p id="mkPicMsg" role="status"></p>
  <button id="mkPicOk" class="go">Save texture</button> <button data-close>Cancel</button>
</div></div>
<div class="mk" id="mkThing" hidden><div role="dialog" aria-labelledby="mkThingH">
  <h2 id="mkThingH">Make a thing</h2>
  <div class="two">
    <canvas id="mkLook" width="304" height="232"></canvas>
    <div>
      <label for="mkThingName">Name</label><input id="mkThingName" maxlength="40">
      <label for="mkShape">Shape</label><select id="mkShape"></select>
      <label for="mkPicSel">Texture</label><select id="mkPicSel"></select>
      <button id="mkThingPic">+ Make a texture for it</button>
    </div>
  </div>
  <label for="mkW">Wide: <span></span></label><input type="range" id="mkW" min="0.1" max="10" step="0.1">
  <label for="mkH">Tall: <span></span></label><input type="range" id="mkH" min="0.1" max="10" step="0.1">
  <label for="mkD">Deep: <span></span></label><input type="range" id="mkD" min="0.1" max="10" step="0.1">
  <label class="tick"><input type="checkbox" id="mkSolid" checked> Solid (you can stand on it and bump into it)</label>
  <p id="mkThingMsg" role="status"></p>
  <button id="mkThingOk" class="go">Save thing</button> <button data-close>Cancel</button>
</div></div>
<div class="mk" id="mkList" hidden><div role="dialog" aria-labelledby="mkListH">
  <h2 id="mkListH">My textures and things</h2>
  <div id="mkRows"></div>
  <p id="mkListMsg" role="status"></p>
  <button data-close>Close</button>
</div></div>`;
const CSS = `
.mk { position: absolute; inset: 0; background: #3c2f4999; display: flex; align-items: safe center; justify-content: center; overflow-y: auto; }
.mk > div { background: #fbf1fa; border-radius: 20px; padding: 20px 26px; width: 560px; max-width: 92vw; box-sizing: border-box; }
.mk h2 { margin: 0 0 12px; font-weight: normal; color: #8a6fa0; }
.mk label { display: block; margin: 10px 0 3px; }
.mk label.tick { display: flex; gap: 8px; align-items: center; }
.mk input:not([type=checkbox]):not([type=color]), .mk select { width: 100%; }
.mk input[type=color] { width: 70px; height: 36px; padding: 2px; }
.mk .two { display: flex; gap: 18px; } .mk .two > div { flex: 1; min-width: 0; }
.mk .row { display: flex; gap: 6px; flex-wrap: wrap; margin: 8px 0; }
.mk p { min-height: 18px; margin: 10px 0; color: #a0304f; }
#mkCanvas { width: 256px; height: 256px; object-fit: contain; border-radius: 10px; cursor: crosshair; touch-action: none; background: repeating-conic-gradient(#d9d2de 0 25%, #fff 0 50%) 0 0 / 24px 24px; }
#mkLook { width: 256px; height: 195px; border-radius: 10px; }
#mkRows > div { display: flex; gap: 8px; align-items: center; margin: 6px 0; } #mkRows span { flex: 1; overflow: hidden; text-overflow: ellipsis; }
#mkRows { max-height: 50vh; overflow-y: auto; } #mkRows img { width: 44px; height: 44px; object-fit: contain; border-radius: 6px; }
`;

export function createMakers({ ui, lib, map, changed, preview, usedAssets, pickLook, pickThing }) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);
  const holder = document.createElement('div'); holder.innerHTML = HTML;
  const boxes = [...holder.children]; ui.append(...boxes);
  const $ = (id) => document.getElementById(id);
  const canvas = $('mkCanvas'), g = canvas.getContext('2d', { willReadFrequently: true });
  let mode = 'brush', past = [], editing = null, then = null, draft = null;

  const show = (id) => { for (const b of boxes) b.hidden = b.id !== id; };
  const close = () => show('');
  for (const b of ui.querySelectorAll('[data-close]')) b.addEventListener('click', () => { if (then) back(null); else close(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && boxes.some((b) => !b.hidden)) { if (then) back(null); else close(); } });

  // ---- textures
  const remember = () => { past.push(g.getImageData(0, 0, canvas.width, canvas.height)); if (past.length > 15) past.shift(); };
  const setMode = (m) => { mode = m; for (const [id, k] of [['mkBrush', 'brush'], ['mkFill', 'fill'], ['mkRub', 'rub']]) $(id).classList.toggle('on', k === m); };
  const blank = () => { canvas.width = canvas.height = 256; g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 256); };
  const spot = (e) => {                      // the picture is shown fitted inside a square, so allow for the empty strips
    const r = canvas.getBoundingClientRect(), k = Math.max(canvas.width, canvas.height) / r.width;
    return [(e.clientX - r.left - r.width / 2) * k + canvas.width / 2, (e.clientY - r.top - r.height / 2) * k + canvas.height / 2, k];
  };
  // flood from some starting pixels over everything of about the same colour; paint is [r, g, b, a]
  function flood(starts, paint, slack) {
    const w = canvas.width, h = canvas.height, im = g.getImageData(0, 0, w, h), d = im.data, done = new Uint8Array(w * h);
    for (const s of starts) {
      if (done[s]) continue;
      const c = [d[s * 4], d[s * 4 + 1], d[s * 4 + 2], d[s * 4 + 3]], stack = [s]; done[s] = 1;
      while (stack.length) {
        const p = stack.pop(), x = p % w;
        for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) {
          if (q < 0 || q >= w * h || done[q]) continue;
          if (Math.abs(d[q * 4] - c[0]) + Math.abs(d[q * 4 + 1] - c[1]) + Math.abs(d[q * 4 + 2] - c[2]) + Math.abs(d[q * 4 + 3] - c[3]) > slack) continue;
          done[q] = 1; stack.push(q);
        }
      }
    }
    for (let p = 0; p < w * h; p++) if (done[p]) d.set(paint, p * 4);
    g.putImageData(im, 0, 0);
  }
  let from = null;
  canvas.addEventListener('pointerdown', (e) => {
    const [x, y] = spot(e); remember();
    if (mode === 'fill') {
      const px = Math.floor(x), py = Math.floor(y), n = parseInt($('mkCol').value.slice(1), 16);
      if (px >= 0 && py >= 0 && px < canvas.width && py < canvas.height) flood([py * canvas.width + px], [n >> 16, (n >> 8) & 255, n & 255, 255], 60);
      return;
    }
    canvas.setPointerCapture(e.pointerId); from = [x, y]; stroke(e);
  });
  function stroke(e) {
    const [x, y, k] = spot(e);
    g.globalCompositeOperation = mode === 'rub' ? 'destination-out' : 'source-over';
    g.strokeStyle = $('mkCol').value; g.lineWidth = $('mkSize').value * k; g.lineCap = 'round';
    g.beginPath(); g.moveTo(...from); g.lineTo(x + 0.01, y); g.stroke();
    g.globalCompositeOperation = 'source-over'; from = [x, y];
  }
  canvas.addEventListener('pointermove', (e) => { if (from) stroke(e); });
  for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, () => { from = null; });
  $('mkBrush').addEventListener('click', () => setMode('brush')); $('mkFill').addEventListener('click', () => setMode('fill')); $('mkRub').addEventListener('click', () => setMode('rub'));
  $('mkUndo').addEventListener('click', () => { const im = past.pop(); if (im) { canvas.width = im.width; canvas.height = im.height; g.putImageData(im, 0, 0); } });
  $('mkClear').addEventListener('click', () => { remember(); blank(); });
  $('mkCut').addEventListener('click', () => {
    remember();
    const w = canvas.width, h = canvas.height;
    flood([0, w - 1, (h - 1) * w, h * w - 1], [0, 0, 0, 0], 90);
  });
  function drawPicture(src, keep) {
    return new Promise((ok, fail) => {
      const im = new Image();
      im.onload = () => {
        const k = Math.min(1, 512 / Math.max(im.naturalWidth, im.naturalHeight));
        if (keep) remember();
        canvas.width = Math.max(1, Math.round(im.naturalWidth * k)); canvas.height = Math.max(1, Math.round(im.naturalHeight * k));
        g.drawImage(im, 0, 0, canvas.width, canvas.height); ok();
      };
      im.onerror = fail; im.src = src;
    });
  }
  $('mkFile').addEventListener('change', async () => {
    const f = $('mkFile').files[0]; $('mkFile').value = '';
    if (!f) return;
    const url = URL.createObjectURL(f);
    try {
      await drawPicture(url, true); $('mkPicMsg').textContent = '';
      if (!$('mkName').value || /^Texture \d+$/.test($('mkName').value)) $('mkName').value = f.name.replace(/\.\w+$/, '').slice(0, 40);
    } catch (e) { $('mkPicMsg').textContent = 'That picture could not be opened. Try a PNG or JPG.'; }
    URL.revokeObjectURL(url);
  });
  const tileText = () => { $('mkTileT').textContent = `repeats every ${$('mkTile').value} m`; };
  $('mkTile').addEventListener('input', tileText);
  // small enough to save and send: lower the quality, then the size
  function squeeze() {
    let c = canvas;
    for (let i = 0; i < 6; i++) {
      for (const q of [0.88, 0.7]) { const d = c.toDataURL('image/webp', q); if (d.length < 90000) return d; }
      const n = document.createElement('canvas'); n.width = Math.max(1, Math.round(c.width * 0.7)); n.height = Math.max(1, Math.round(c.height * 0.7));
      n.getContext('2d').drawImage(c, 0, 0, n.width, n.height); c = n;
    }
    return c.toDataURL('image/png');
  }
  async function texture(old = null, after = null) {
    editing = old; then = after; past = []; setMode('brush'); blank();
    let n = 1; while (lib().pics.some((p) => p.n === 'Texture ' + n)) n++;
    $('mkPicH').textContent = old ? 'Change a texture' : 'Make a texture';
    $('mkName').value = old ? old.n : 'Texture ' + n; $('mkTile').value = old ? old.t : 2; tileText(); $('mkPicMsg').textContent = '';
    show('mkPic');
    if (old) await drawPicture(old.d, false).catch(() => {});
  }
  function back(id) { const f = then; then = null; f(id); }
  $('mkPicOk').addEventListener('click', () => {
    const p = { id: editing ? editing.id : 'p' + newId(), n: $('mkName').value, d: squeeze(), t: +$('mkTile').value };
    const ok = cleanAssets({ pics: [p] }).pics[0];
    if (!ok) { $('mkPicMsg').textContent = 'This texture could not be saved. Try a smaller picture.'; return; }
    const L = lib(), at = L.pics.findIndex((o) => o.id === ok.id);
    if (at < 0) L.pics.push(ok); else L.pics[at] = ok;
    pickLook(ok.id); changed(); pickLook(ok.id);
    if (then) back(ok.id); else close();
  });

  // ---- things
  const SLIDE = [['mkW', 'w'], ['mkH', 'h'], ['mkD', 'd']];
  function fillPics(sel, value) {
    sel.textContent = '';
    for (const [label, list] of [['My textures', lib().pics.map((p) => [p.id, p.n])], ['From the game', Object.entries(LOOKS).map(([k, v]) => [k, v[0]])]]) {
      if (!list.length) continue;
      const og = document.createElement('optgroup'); og.label = label;
      for (const [v, t] of list) { const o = document.createElement('option'); o.value = v; o.textContent = t; og.append(o); }
      sel.append(og);
    }
    sel.value = value;
  }
  function readThing() {
    draft.n = $('mkThingName').value; draft.s = $('mkShape').value; draft.p = $('mkPicSel').value; draft.solid = $('mkSolid').checked;
    for (const [id, k] of SLIDE) { draft[k] = +$(id).value; document.querySelector(`label[for=${id}] span`).textContent = draft[k] + ' m'; }
    const flat = draft.s === 'card' || draft.s === 'sign';
    $('mkD').hidden = document.querySelector('label[for=mkD]').hidden = flat;
    $('mkSolid').parentElement.hidden = draft.s === 'card';
    preview($('mkLook'), draft);
    setTimeout(() => { if (!$('mkThing').hidden) preview($('mkLook'), draft); }, 250);       // again once a new picture has loaded
  }
  // flat pictures keep the shape of the drawing
  function fit() {
    const p = lib().pics.find((o) => o.id === $('mkPicSel').value);
    if (!p || !/card|sign/.test($('mkShape').value)) { readThing(); return; }
    const im = new Image(); im.onload = () => { $('mkW').value = Math.min(10, +$('mkH').value * im.width / im.height); readThing(); }; im.src = p.d;
  }
  function openThing() {
    fillPics($('mkPicSel'), draft.p); $('mkShape').value = draft.s; $('mkThingName').value = draft.n; $('mkSolid').checked = draft.solid;
    for (const [id, k] of SLIDE) $(id).value = draft[k];
    show('mkThing'); fit();
  }
  function thing(old = null) {
    let n = 1; while (lib().things.some((a) => a.n === 'Thing ' + n)) n++;
    const pics = lib().pics;
    draft = old ? { ...old } : { id: 'a' + newId(), n: 'Thing ' + n, s: pics.length ? 'card' : 'box', p: pics.length ? pics[pics.length - 1].id : 'brick', w: 1, h: 1, d: 1, solid: true };
    $('mkThingH').textContent = old ? 'Change a thing' : 'Make a thing'; $('mkThingMsg').textContent = '';
    openThing();
  }
  for (const [k, t] of Object.entries(SHAPES)) { const o = document.createElement('option'); o.value = k; o.textContent = t; $('mkShape').append(o); }
  for (const id of ['mkShape', 'mkPicSel']) $(id).addEventListener('change', fit);
  for (const id of ['mkW', 'mkH', 'mkD', 'mkSolid', 'mkThingName']) $(id).addEventListener('input', readThing);
  $('mkThingPic').addEventListener('click', () => { readThing(); texture(null, (id) => { if (id) draft.p = id; openThing(); }); });
  $('mkThingOk').addEventListener('click', () => {
    readThing();
    const L = lib(), ok = cleanAssets({ pics: L.pics, things: [draft] }).things[0], at = L.things.findIndex((o) => o.id === ok.id);
    if (at < 0) L.things.push(ok); else L.things[at] = ok;
    changed(); close(); pickThing(ok.id);
  });

  // ---- the collection
  function list() {
    const L = lib(), rows = $('mkRows'); rows.textContent = ''; $('mkListMsg').textContent = '';
    const used = usedAssets(map(), L);
    const add = (o, change, remove, busy) => {
      const r = document.createElement('div'), im = document.createElement('img'), n = document.createElement('span'), a = document.createElement('button'), b = document.createElement('button');
      im.alt = ''; if (o.d && typeof o.d === 'string') im.src = o.d; else im.hidden = true;
      n.textContent = o.n; a.textContent = 'Change'; b.textContent = 'Delete';
      a.addEventListener('click', change);
      b.addEventListener('click', () => {
        if (busy) { $('mkListMsg').textContent = `"${o.n}" is used ${busy}, so it can't be deleted yet.`; return; }
        if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Sure?'; return; }
        remove(); changed(); list();
      });
      r.append(im, n, a, b); rows.append(r);
    };
    for (const p of L.pics) add(p, () => texture(p), () => { L.pics.splice(L.pics.indexOf(p), 1); }, used.pics.includes(p) ? 'in this map' : L.things.some((a) => a.p === p.id) ? 'by one of your things' : '');
    for (const a of L.things) add(a, () => thing(a), () => { L.things.splice(L.things.indexOf(a), 1); }, used.things.includes(a) ? 'in this map' : '');
    show('mkList');
  }
  // straight to choosing a picture
  function upload() { texture(); $('mkFile').click(); }
  return { upload, texture: () => texture(), thing: () => thing(), list, close: () => { then = null; close(); }, get isOpen() { return boxes.some((b) => !b.hidden); } };
}
