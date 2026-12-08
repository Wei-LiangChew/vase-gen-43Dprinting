// UI, 3D view, layer view, checks and export for the vase-mode generator.
import { makeModel, RES, plen } from './geometry.js';
import { circlePts } from './sketch.js';
import { stlBytes, download } from './export.js';
import { initEditor } from './editor.js';

const $ = id => document.getElementById(id);
const r1 = p => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10];
const lobes = (r, n, a, k = 30) => Array.from({ length: k }, (_, i) => { const t = 2 * Math.PI * i / k, rr = r * (1 + a * Math.cos(n * t)); return r1([rr * Math.cos(t), rr * Math.sin(t)]); });

const DEF = { shape: 'petal', sides: 6, round: 0.3, petals: 7, depth: 0.06, aspect: 1, height: 120, radius: 38, p0: 0.85, p1: 1.05, p2: 1, p3: 0.78, p4: 0.92, twist: 60, ripA: 0, ripN: 12, walls: 2, lw: 0.45, lh: 0.2, slit: 0.02, bed: { id: 'a1mini', w: 180, d: 180, h: 180 }, slitPos: 0, slitMode: 'fixed', fuzzSpan: 360, slitSeed: 1, slitTwist: 0, slitWav: 0, slitWavN: 2, base: 1, quality: 1, color: '#ff4a1c', sketch: null };
const FLAT = { p0: 1, p1: 1, p2: 1, p3: 1, p4: 1 };
const PRESETS = {
  'Petal vase, double wall': {},
  'Bud vase, single wall': { shape: 'circle', height: 150, radius: 30, p0: 0.9, p1: 1.2, p2: 0.85, p3: 0.45, p4: 0.55, twist: 0, walls: 1, lw: 0.6, color: '#2f7de1' },
  'Twisted hexagon, double wall': { shape: 'poly', sides: 6, round: 0.28, height: 110, radius: 42, p0: 0.95, p1: 1, p2: 1, p3: 1, p4: 1.05, twist: 120, walls: 2, color: '#1f9e6e' },
  'Pen cup, quad wall': { shape: 'poly', sides: 8, round: 0.3, height: 100, radius: 38, p0: 1, p1: 1, p2: 1, p3: 1, p4: 1.02, twist: 45, walls: 4, slitPos: 22.5, color: '#ff4a1c' },
  'Rippled shade, single wall': { shape: 'circle', height: 140, radius: 60, p0: 1.25, p1: 1.1, p2: 1, p3: 0.9, p4: 0.8, twist: 0, ripA: 0.02, ripN: 20, walls: 1, lw: 0.5, color: '#e3b505' },
  'Drawn: round foot to five-lobed rim': { shape: 'sketch', ...FLAT, height: 130, twist: 36, walls: 2, color: '#d94f9b', sketch: { smooth: true, keys: [{ h: 0, pts: circlePts(30, 16).map(r1) }, { h: 0.45, pts: circlePts(42, 16).map(r1) }, { h: 1, pts: lobes(36, 5, 0.18) }] } },
  'Drawn: square base to round lip': { shape: 'sketch', ...FLAT, height: 100, twist: 0, walls: 2, color: '#2f7de1', sketch: { smooth: true, keys: [{ h: 0, pts: [[-32, -32], [0, -34], [32, -32], [34, 0], [32, 32], [0, 34], [-32, 32], [-34, 0]] }, { h: 1, pts: circlePts(34, 16).map(r1) }] } },
};
// Build volumes (W × D × H, mm), from each maker's spec sheet.
const BEDS = [
  ['a1mini', 'Bambu Lab A1 mini', 180, 180, 180], ['a1', 'Bambu Lab A1', 256, 256, 256], ['p1', 'Bambu Lab P1S / P1P / X1C', 256, 256, 256],
  ['mk4', 'Prusa MK4 / MK4S', 250, 210, 220], ['mini', 'Prusa MINI', 180, 180, 180], ['ender3', 'Creality Ender-3 V2', 220, 220, 250], ['custom', 'Custom size', 0, 0, 0]];
const COLORS = ['#ff4a1c', '#2f7de1', '#1f9e6e', '#e3b505', '#d94f9b', '#e9e9ec', '#3a3a3f'];
const pct = v => Math.round(v * 100) + '%', mm = d => v => v.toFixed(d) + ' mm';
const unitOf = c => (c.f === pct ? ['%', 100] : c.f ? [String(c.f(1)).replace(/^[±\d.\s-]+/, '').trim(), 1] : ['', 1]);
const notSk = p => p.shape !== 'sketch';
const CTL = [
  { g: 'Printer' }, { bed: true },
  { g: 'Cross-section' }, { id: 'shape', seg: [['circle', 'Circle'], ['poly', 'Polygon'], ['petal', 'Petals'], ['sketch', 'Draw']] },
  { note: 'Draw your sections on the board under the 3D view.', show: p => p.shape === 'sketch' },
  { id: 'sides', l: 'Sides', min: 3, max: 12, step: 1, show: p => p.shape == 'poly' },
  { id: 'round', l: 'Corner rounding', min: 0.04, max: 0.6, step: 0.01, f: pct, show: p => p.shape == 'poly' },
  { id: 'petals', l: 'Petals', min: 3, max: 16, step: 1, show: p => p.shape == 'petal' },
  { id: 'depth', l: 'Petal depth', min: 0.01, max: 0.2, step: 0.005, f: pct, show: p => p.shape == 'petal' },
  { id: 'aspect', l: 'Stretch (width ÷ depth)', min: 0.5, max: 1.5, step: 0.01, f: v => v.toFixed(2), show: notSk },
  { g: 'Profile' }, { id: 'height', l: 'Height', min: 30, max: 180, step: 1, f: mm(0) }, { id: 'radius', l: 'Radius', min: 10, max: 85, step: 0.5, f: mm(1), show: notSk },
  { note: 'With drawn sections these widths scale the drawing; leave them at 100% to print it as drawn.', show: p => p.shape === 'sketch' },
  { id: 'p0', l: 'Width at base', min: 0.3, max: 1.6, step: 0.01, f: pct }, { id: 'p1', l: 'Width at 25%', min: 0.3, max: 1.6, step: 0.01, f: pct }, { id: 'p2', l: 'Width at 50%', min: 0.3, max: 1.6, step: 0.01, f: pct }, { id: 'p3', l: 'Width at 75%', min: 0.3, max: 1.6, step: 0.01, f: pct }, { id: 'p4', l: 'Width at rim', min: 0.3, max: 1.6, step: 0.01, f: pct },
  { g: 'Surface' }, { id: 'twist', l: 'Twist over height', min: -360, max: 360, step: 1, f: v => v + '°' }, { id: 'ripA', l: 'Horizontal ripples', min: 0, max: 0.06, step: 0.002, f: pct }, { id: 'ripN', l: 'Ripple count', min: 2, max: 40, step: 1, show: p => p.ripA > 0 },
  { g: 'Walls' }, { id: 'walls', seg: [[1, '1 wall'], [2, '2 walls'], [4, '4 walls']] },
  { id: 'lw', l: 'Line width (slicer outer wall)', min: 0.3, max: 1, step: 0.01, f: mm(2) }, { id: 'lh', l: 'Layer height', min: 0.08, max: 0.32, step: 0.01, f: mm(2) },
  { id: 'slit', l: 'Slit width', min: 0.005, max: 0.2, step: 0.005, f: mm(3), show: p => p.walls > 1 },
  { id: 'slitPos', l: 'Slit position (round the outline)', min: 0, max: 359, step: 0.5, f: v => v + '°', show: p => p.walls > 1 },
  { id: 'slitMode', seg: [['fixed', 'Steady slit'], ['fuzzy', 'Fuzzy slit']], show: p => p.walls > 1 },
  { note: 'Fuzzy: the slit lands somewhere new on every layer, so no seam line forms. The STL is a stack of one-layer slices (large file; the 3D view uses Draft detail).', show: p => p.walls > 1 && p.slitMode === 'fuzzy' },
  { id: 'fuzzSpan', l: 'Fuzzy spread (around the base angle)', min: 10, max: 360, step: 5, f: v => v + '°', show: p => p.walls > 1 && p.slitMode === 'fuzzy' },
  { id: 'slitSeed', l: 'Shuffle (random seed)', min: 1, max: 99, step: 1, show: p => p.walls > 1 && p.slitMode === 'fuzzy' },
  { id: 'slitTwist', l: 'Slit twist over height', min: -720, max: 720, step: 5, f: v => v + '°', show: p => p.walls > 1 && p.slitMode !== 'fuzzy' },
  { id: 'slitWav', l: 'Slit wander (swing either way)', min: 0, max: 90, step: 1, f: v => '±' + v + '°', show: p => p.walls > 1 && p.slitMode !== 'fuzzy' },
  { id: 'slitWavN', l: 'Wander cycles over height', min: 0.5, max: 12, step: 0.5, f: v => v + '×', show: p => p.walls > 1 && p.slitMode !== 'fuzzy' && p.slitWav > 0 },
  { id: 'base', l: 'Solid base thickness', min: 0.4, max: 4, step: 0.1, f: mm(1), show: p => p.walls > 1 },
  { g: 'Mesh & colour' }, { id: 'quality', seg: [[0, 'Draft'], [1, 'Normal'], [2, 'Fine']] }, { id: 'color', sw: COLORS }];

let P = { ...DEF };
try { Object.assign(P, JSON.parse(localStorage.getItem('vasegen1') || '{}')); } catch (e) { /* first visit */ }

// ---------- sidebar ----------
const ctl = $('ctl'), pre = $('preset');
pre.innerHTML = '<option value="">Presets…</option>' + Object.keys(PRESETS).map(k => `<option>${k}</option>`).join('');
$('symN').innerHTML = [2, 3, 4, 5, 6, 7, 8, 10, 12].map(n => `<option value="${n}"${n === 5 ? ' selected' : ''}>${n}-fold</option>`).join('');
CTL.forEach((c, ci) => {
  const d = document.createElement('div');
  if (c.g) { d.className = 'g'; d.textContent = c.g; }
  else if (c.bed) {
    d.id = 'w_bed'; c.id = 'bed'; c.isNote = true;
    d.innerHTML = `<select id="bedSel" aria-label="Printer">${BEDS.map(b => `<option value="${b[0]}">${b[1]}${b[2] ? ` (${b[2]}×${b[3]}×${b[4]})` : ''}</option>`).join('')}</select>
      <div class="bedc" id="bedC"><label>Width<input type="number" id="bedW" min="50" max="1000" step="1"></label><label>Depth<input type="number" id="bedD" min="50" max="1000" step="1"></label><label>Height<input type="number" id="bedH" min="30" max="1000" step="1"></label></div>`;
    d.addEventListener('change', e => {
      if (e.target.id === 'bedSel') { const b = BEDS.find(x => x[0] === e.target.value); P.bed = b[0] === 'custom' ? { ...P.bed, id: 'custom' } : { id: b[0], w: b[2], d: b[3], h: b[4] }; }
      else { const v = Math.max(+e.target.min, Math.min(+e.target.max, +e.target.value || 0)); P.bed = { ...P.bed, id: 'custom', [{ bedW: 'w', bedD: 'd', bedH: 'h' }[e.target.id]]: v }; }
      if (P.height > P.bed.h) P.height = P.bed.h;
      setBed(); changed();
    });
  }
  else if (c.note) { d.className = 'note'; d.textContent = c.note; d.id = 'w_note' + ci; c.id = 'note' + ci; c.isNote = true; }
  else if (c.seg) { d.className = 'seg'; d.id = 'w_' + c.id; d.innerHTML = c.seg.map(([v, n]) => `<button type="button" data-v="${v}">${n}</button>`).join(''); d.onclick = e => { const b = e.target.closest('button'); if (!b) return; const v = b.dataset.v; if (c.id === 'shape' && v === 'sketch' && !P.sketch) P.sketch = fromAnalytic(); P[c.id] = isNaN(+v) ? v : +v; if (c.id === 'shape') editor.resetSel(); changed(); if (c.id === 'shape' && v === 'sketch') { editor.fitView(); } }; }
  else if (c.sw) { d.className = 'sw'; d.id = 'w_' + c.id; d.innerHTML = c.sw.map(v => `<button type="button" data-v="${v}" style="background:${v}" aria-label="Colour ${v}"></button>`).join(''); d.onclick = e => { const b = e.target.closest('button'); if (!b) return; P.color = b.dataset.v; colour(); }; }
  else {
    // Slider plus a typed box for exact values (shown in the slider's display unit, e.g. % for fractions).
    const [u, k] = unitOf(c); c.k = k; c.dp = Math.max(0, -Math.floor(Math.log10(c.step * k) + 1e-9));
    d.className = 'row'; d.id = 'w_' + c.id;
    d.innerHTML = `<label for="${c.id}">${c.l}</label><span class="num"><input type="number" id="n_${c.id}" step="any" aria-label="${c.l}${u ? ', ' + u : ''}"><span>${u}</span></span><input type="range" id="${c.id}" min="${c.min}" max="${c.max}" step="${c.step}" aria-label="${c.l}">`;
    d.querySelector('input[type=range]').oninput = e => { P[c.id] = +e.target.value; changed(); };
    const box = d.querySelector('input[type=number]');
    box.onchange = () => { const r = $(c.id), v = +box.value / k; if (box.value === '' || !Number.isFinite(v)) { syncUI(); return; } P[c.id] = Math.min(+r.max, Math.max(+r.min, v)); changed(); };
    box.onkeydown = e => { if (e.key === 'Enter') box.blur(); };
  }
  ctl.appendChild(d);
});
// When switching to Draw: start from the current analytic shape (two identical sections, bottom and top).
function fromAnalytic() {
  const m = makeModel({ ...P, shape: P.shape === 'sketch' ? 'circle' : P.shape, twist: 0, ripA: 0, ...FLAT }), g = m.geom(0);
  const pts = Array.from({ length: 24 }, (_, i) => r1(g.at(i / 24, 0)));
  return { smooth: true, keys: [{ h: 0, pts }, { h: 1, pts: pts.map(p => [...p]) }] };
}
pre.onchange = () => { if (!pre.value) return; P = { ...DEF, ...JSON.parse(JSON.stringify(PRESETS[pre.value])), bed: P.bed }; if (!P.sketch) P.sketch = null; pre.value = ''; editor.resetSel(); changed(); setTimeout(() => { fit(); editor.fitView(); editor.refresh(); }, 60); };
function syncUI() {
  for (const c of CTL) {
    if (!c.id) continue; const w = $('w_' + c.id);
    if (c.show) w.style.display = c.show(P) ? '' : 'none';
    if (c.isNote) continue;
    if (c.seg || c.sw) w.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v == String(P[c.id])));
    else { $(c.id).value = P[c.id]; const n = $('n_' + c.id); if (document.activeElement !== n) n.value = +(P[c.id] * c.k).toFixed(c.dp + 1); }
  }
  document.documentElement.style.setProperty('--fil', P.color);
  $('bedSel').value = P.bed.id; $('bedC').hidden = P.bed.id !== 'custom';
  $('bedW').value = P.bed.w; $('bedD').value = P.bed.d; $('bedH').value = P.bed.h;
  $('height').max = Math.max(30, P.bed.h); $('radius').max = Math.max(20, Math.min(P.bed.w, P.bed.d) / 2 - 2);
  $('sk').hidden = P.shape !== 'sketch';
}

// ---------- 3D view ----------
const cv = $('cv'), ren = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
ren.setPixelRatio(Math.min(2, devicePixelRatio)); ren.setClearColor(0x1d1e22);
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, 1, 1, 4000);
scene.add(new THREE.HemisphereLight(0xffffff, 0x3a3b40, 0.75));
const dl1 = new THREE.DirectionalLight(0xffffff, 0.85); dl1.position.set(200, 320, 260); scene.add(dl1);
const dl2 = new THREE.DirectionalLight(0xbfd4ff, 0.35); dl2.position.set(-260, 120, -180); scene.add(dl2);
const plate = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0x2c2d33, roughness: 0.9 })); plate.rotation.x = -Math.PI / 2; plate.position.y = -0.3; scene.add(plate);
let grid = null;
// Plate + 10 mm grid sized to the chosen printer, centred under the model.
function setBed() {
  const { w, d } = P.bed; plate.scale.set(w, d, 1);
  if (grid) { scene.remove(grid); grid.geometry.dispose(); }
  const v = [];
  for (let x = -Math.floor(w / 20) * 10; x <= w / 2; x += 10) v.push(x, 0, -d / 2, x, 0, d / 2);
  for (let z = -Math.floor(d / 20) * 10; z <= d / 2; z += 10) v.push(-w / 2, 0, z, w / 2, 0, z);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  grid = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x3f4047 })); grid.position.y = -0.2; scene.add(grid);
}
const grp = new THREE.Group(); grp.rotation.x = -Math.PI / 2; scene.add(grp);
const mat = new THREE.MeshStandardMaterial({ color: P.color, roughness: 0.5, metalness: 0, side: THREE.DoubleSide });
const secPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false })); secPlane.rotation.x = -Math.PI / 2; scene.add(secPlane);
let mesh = null, cur = null, M = null, spin = !matchMedia('(prefers-reduced-motion: reduce)').matches;
const orb = { az: 0.7, el: 0.42, dist: 400, ty: 60 };
function fit() { const D = Math.max(cur.bx[1] - cur.bx[0], cur.bx[3] - cur.bx[2], 0.6 * Math.max(P.bed.w, P.bed.d)); orb.ty = P.height * 0.45; orb.dist = Math.max(P.height, D) * 2.3 + 40; draw3(); }
function draw3() { const ce = Math.cos(orb.el); cam.position.set(orb.dist * ce * Math.sin(orb.az), orb.ty + orb.dist * Math.sin(orb.el), orb.dist * ce * Math.cos(orb.az)); cam.lookAt(0, orb.ty, 0); ren.render(scene, cam); }
const vro = new ResizeObserver(() => { const r = cv.getBoundingClientRect(); ren.setSize(r.width, r.height, false); cam.aspect = r.width / Math.max(1, r.height); cam.updateProjectionMatrix(); draw3(); }); vro.observe(cv);
function show(m) {
  if (mesh) { grp.remove(mesh); mesh.children.forEach(c => c.geometry.dispose()); }
  const pos = new THREE.BufferAttribute(m.V, 3); mesh = new THREE.Group();
  const mk = idx => { const g = new THREE.BufferGeometry(); g.setAttribute('position', pos); g.setIndex(idx); g.computeVertexNormals(); return new THREE.Mesh(g, mat); };
  mesh.add(mk(m.side), mk(m.capB)); if (P.walls > 1) mesh.add(mk(m.capT)); grp.add(mesh); mat.color.set(P.color);
}
const ptr = new Map(); let pinch = 0;
cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); spin = false; });
cv.addEventListener('pointermove', e => {
  if (!ptr.has(e.pointerId)) return; const p = ptr.get(e.pointerId);
  if (ptr.size == 1) { orb.az -= (e.clientX - p[0]) * 0.008; orb.el = Math.min(1.45, Math.max(-0.2, orb.el + (e.clientY - p[1]) * 0.006)); }
  ptr.set(e.pointerId, [e.clientX, e.clientY]);
  if (ptr.size == 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) orb.dist = Math.min(2000, Math.max(40, orb.dist * pinch / d)); pinch = d; }
  draw3();
});
const up = e => { ptr.delete(e.pointerId); pinch = 0; }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
cv.addEventListener('wheel', e => { e.preventDefault(); orb.dist = Math.min(2000, Math.max(40, orb.dist * Math.exp(e.deltaY * 0.001))); spin = false; draw3(); }, { passive: false });
$('reset').onclick = () => { orb.az = 0.7; orb.el = 0.42; fit(); };
(function loop() { if (spin) { orb.az += 0.004; draw3(); } requestAnimationFrame(loop); })();

// ---------- layer view ----------
function canvasCtx(c) { const r = c.getBoundingClientRect(), d = Math.min(2, devicePixelRatio); c.width = r.width * d; c.height = r.height * d; const x = c.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); return [x, r.width, r.height]; }
function drawSec() {
  const H = P.height, b = M.baseZ, z = Math.min(H, Math.max(b + 0.01, $('secZ').value * H));
  $('secZ').step = Math.min(0.01, P.lh / H); // one print layer per step
  $('zl').textContent = `${z.toFixed(1)} mm · layer ${Math.floor(z / P.lh + 1e-6) + 1}`; $('secZo').textContent = z.toFixed(1) + ' mm';
  secPlane.position.y = z; const D = (cur.bx[1] - cur.bx[0]) * 1.15 + 10; secPlane.scale.set(D, D, 1); draw3();
  const matL = M.section(z).loop, pth = M.section(z, true).loop, ink = getComputedStyle(document.body).color, fill = getComputedStyle($('probe')).color;
  const paint = (c, tf, sc, label) => {
    const [x, W, Hh] = canvasCtx(c); x.clearRect(0, 0, W, Hh); const T = p => tf(p, W, Hh);
    const poly = L => { x.beginPath(); L.forEach((p, i) => { const q = T(p); i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]); }); x.closePath(); };
    x.fillStyle = fill; poly(matL); x.fill();
    x.globalAlpha = 0.85; x.strokeStyle = P.color; x.lineJoin = 'round'; x.lineWidth = Math.max(1, P.lw * sc(W, Hh)); poly(pth); x.stroke();
    x.globalAlpha = 1; x.strokeStyle = ink; x.lineWidth = 1; x.setLineDash([3, 3]); poly(pth); x.stroke(); x.setLineDash([]);
    x.fillStyle = ink; x.font = '13px "Instrument Sans",sans-serif'; x.fillText(label, 10, 20);
    return [x, T];
  };
  let mx = 1e9, Mx = -1e9, my = 1e9, My = -1e9; for (const p of matL) { mx = Math.min(mx, p[0]); Mx = Math.max(Mx, p[0]); my = Math.min(my, p[1]); My = Math.max(My, p[1]); }
  const cx = (mx + Mx) / 2, cy = (my + My) / 2, sz = Math.max(Mx - mx, My - my), s1 = (W, Hh) => Math.min(W, Hh - 30) * 0.9 / sz;
  const g = M.geom(z), u0 = P.walls > 1 ? M.slitU(z) : 0;
  const [x1, T1] = paint($('s1'), (p, W, Hh) => [W / 2 + (p[0] - cx) * s1(W, Hh), Hh / 2 + 12 - (p[1] - cy) * s1(W, Hh)], s1, 'Whole layer');
  if (P.walls > 1) { // mark where this layer's slit is
    const q = T1(g.at(u0, 0)), c = T1([cx, cy]), dx = q[0] - c[0], dy = q[1] - c[1], l = Math.hypot(dx, dy) || 1;
    x1.strokeStyle = getComputedStyle(document.body).color; x1.lineWidth = 2; x1.beginPath(); x1.moveTo(q[0] + dx / l * 4, q[1] + dy / l * 4); x1.lineTo(q[0] + dx / l * 16, q[1] + dy / l * 16); x1.stroke();
    x1.fillStyle = x1.strokeStyle; x1.textAlign = dx < 0 ? 'right' : 'left'; x1.fillText('slit', q[0] + dx / l * 20, q[1] + dy / l * 20 + 4); x1.textAlign = 'left';
  }
  const t = M.wallT, c0 = g.at(u0, t / 2), o = g.at(u0, 0), nx = o[0] - c0[0], ny = o[1] - c0[1], nl = Math.hypot(nx, ny) || 1, ux = nx / nl, uy = ny / nl;
  const win = Math.max(2.5, t * 3.5), s2 = (W, Hh) => Math.min(W, Hh) / win;
  paint($('s2'), (p, W, Hh) => { const dx = p[0] - c0[0], dy = p[1] - c0[1], a = dx * uy - dy * ux, r = dx * ux + dy * uy; return [W / 2 + a * s2(W, Hh), Hh / 2 - r * s2(W, Hh)]; }, s2, P.walls > 1 ? `At the slit, ${win.toFixed(1)} mm across, outside up` : `Wall close-up, ${win.toFixed(1)} mm across, outside up`);
}
$('secZ').oninput = () => { drawSec(); editor.refresh(); };

// ---------- checks, figures, settings ----------
// Triangle count of the STL the download will produce (fuzzy: one slab per layer, each 2n side + 2(n-2) cap tris).
function exportTris() {
  if (!M.fuzzy) return cur.tris;
  const n = (P.walls == 4 ? 4 : 2) * RES[P.quality].M, nL = Math.round((P.height - M.baseZ) / P.lh);
  return nL * (4 * n - 4) + 4 * RES[P.quality].M;
}
function report() {
  const m = cur, e = M.estimate(), W = m.bx[1] - m.bx[0], Dp = m.bx[3] - m.bx[2], bl = Math.round(M.baseZ / P.lh), list = [];
  const B = P.bed, bn = B.id === 'custom' ? 'your printer' : 'the ' + BEDS.find(b => b[0] === B.id)[1], vol = `${B.w} × ${B.d} × ${B.h} mm`;
  // 2 mm margin each side for the plate edge and skirt; rotating the model 90° is allowed.
  const fitXY = (W <= B.w - 4 && Dp <= B.d - 4) || (Dp <= B.w - 4 && W <= B.d - 4), fits = fitXY && P.height <= B.h;
  list.push(fits ? ['ok', `Fits ${bn} (${vol}): model is ${W.toFixed(0)} × ${Dp.toFixed(0)} × ${P.height} mm.`] : ['bad', `Too big for ${bn} (${vol}): model is ${W.toFixed(0)} × ${Dp.toFixed(0)} × ${P.height} mm.`]);
  const oh = m.maxOH;
  list.push(oh > 55 ? ['bad', `Steepest outward lean is ${oh.toFixed(0)}° from vertical. Above about 50° a single spiral wall droops or fails.`] : oh > 42 ? ['cau', `Steepest outward lean is ${oh.toFixed(0)}°. Fine with good cooling; keep it under about 50°.`] : ['ok', `Steepest outward lean is ${Math.max(0, oh).toFixed(0)}°, comfortably printable.`]);
  if (M.sketch) { const bad = M.shaper.problems(); if (bad.length) list.push(['bad', `The outline crosses itself near ${[...new Set(bad.map(h => Math.round(h * 100) + '%'))].slice(0, 4).join(', ')} of the height. Untangle that section, or space sections further apart.`]); }
  if (m.flips) list.push(['bad', `On ${m.flips} layers the inner wall folds over itself at tight convex curves. Round those curves more, or use fewer walls.`]);
  if (M.fuzzy) list.push(['ok', `Fuzzy slit: one slit per layer at a new spot each time (${Math.round((P.height - M.baseZ) / P.lh)} layers). In the slicer keep first layer height = layer height and variable layer height off. In Orca turn "Smooth spiral" off.`]);
  else if (P.walls > 1 && (P.slitTwist || P.slitWav)) list.push(['ok', 'The slit moves between layers, so the mesh uses extra rows to follow it (bigger STL). The slicer handles a moving slit fine; check the preview shows two passes all the way up.']);
  if (m.capErr) list.push(['cau', 'A cap did not triangulate cleanly. Nudge the slit position or change mesh quality.']);
  if (P.walls > 1 && P.slit > 0.08) list.push(['cau', `A ${P.slit} mm slit is wide: the two beads either side may not touch, leaving a visible seam. 0.01 to 0.03 mm fuses best.`]);
  if (P.walls == 1 && P.lw < 0.55) list.push(['cau', `One ${P.lw} mm wall is fragile. A 0.4 mm nozzle can lay 0.6 to 0.8 mm lines in vase mode for a much stiffer part.`]);
  if (P.lw > 0.85) list.push(['cau', 'Lines over about 2× the nozzle size (0.8 mm for a 0.4 mm nozzle) get ragged; check your nozzle.']);
  if (e.slowLayers) list.push(['ok', 'Some layers are short, so the printer slows down to give each layer about 4 s to cool. Expected, just slower.']);
  if (P.walls > 1) list.push(['ok', `Walls are ${M.wallT.toFixed(2)} mm: ${P.walls} beads at ${M.sp.toFixed(3)} mm spacing${P.walls == 4 ? ', with a ' + P.slit + ' mm fold slit in the middle' : ''}.`]);
  $('warn').innerHTML = list.map(([k, t]) => `<li class="${k}">${t}</li>`).join('');
  const h = Math.floor(e.min / 60), mi = Math.round(e.min % 60);
  const F = [[`${P.height} mm`, 'height'], [`${W.toFixed(0)} mm`, 'widest'], [`${M.wallT.toFixed(2)} mm`, `wall, ${P.walls} bead${P.walls > 1 ? 's' : ''}`], [`${Math.max(0, oh).toFixed(0)}°`, 'max lean'], [`${e.g.toFixed(0)} g`, 'PLA, about'], [h ? `${h} h ${mi} m` : `${mi} min`, 'print, rough'], [`${(exportTris() / 1000).toFixed(0)}k`, M.fuzzy ? 'triangles in STL' : 'triangles']];
  $('figs').innerHTML = F.map(([b, s]) => `<div><b>${b}</b><span>${s}</span></div>`).join('');
  const S = ['Bambu Studio / OrcaSlicer (PrusaSlicer names in brackets)', '',
    `Layer height: ${P.lh} mm (first layer too, so the base matches)`,
    'Others > Spiral vase: ON  [Print settings > Layers and perimeters > Spiral vase]',
    `Line width > Outer wall: ${P.lw} mm  [Extrusion width > External perimeters]`,
    `Bottom shell layers: ${P.walls == 1 ? Math.max(3, Math.round(0.8 / P.lh)) : bl}${P.walls > 1 ? '  (matches the ' + M.baseZ.toFixed(2) + ' mm solid base)' : ''}`];
  if (P.walls > 1) S.push(`Slice gap closing radius: 0  (search "gap closing"; [Advanced > Slicing]). Required: the default 0.049 mm closes the ${P.slit} mm slit and you get one wall.`);
  S.push(`Speed: about ${Math.round(e.v)} mm/s outer wall is within a 21 mm³/s hotend at this bead`, 'Cooling: fan 100%, keep "slow down for layer cooling" on');
  if (P.walls > 1) S.push('If a faint line shows at the slit: flow ratio +3 to 5%, or move the slit into a valley/corner');
  S.push('', `Estimate assumes PLA (1.24 g/cm³), ${Math.round(e.v)} mm/s and at least 4 s per layer.`);
  $('set').textContent = S.join('\n');
}

// ---------- export, save/open ----------
const fname = () => `vase-${P.shape}-${P.walls}w${P.walls > 1 && P.slitMode === 'fuzzy' ? '-fuzzy' : ''}-${P.height}mm`;
$('dl').onclick = () => {
  $('msg').textContent = 'Building the STL…'; $('dl').disabled = true;
  setTimeout(() => { // let the message paint first: a fuzzy-slit build takes a few seconds
    try { const full = makeModel(P).build(); download(stlBytes(full), fname() + '.stl', 'model/stl'); $('msg').textContent = `Saved ${fname()}.stl (${(full.tris / 1000).toFixed(0)}k triangles).`; }
    catch (err) { $('msg').textContent = 'Could not build the STL: ' + err.message; }
    $('dl').disabled = false;
  }, 30);
};
$('cp').onclick = () => { navigator.clipboard.writeText($('set').textContent).then(() => { $('msg').textContent = 'Slicer settings copied.'; }, () => { const r = document.createRange(); r.selectNodeContents($('set')); getSelection().removeAllRanges(); getSelection().addRange(r); $('msg').textContent = 'Selected: press Ctrl+C to copy.'; }); };
$('save').onclick = () => { download(JSON.stringify({ app: 'vase-gen', v: 2, params: P }, null, 1), fname() + '.json', 'application/json'); $('msg').textContent = 'Design saved as ' + fname() + '.json.'; };
$('open').onclick = () => $('file').click();
$('file').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try { const j = JSON.parse(await f.text()); if (!j.params) throw new Error('not a vase-gen design'); P = { ...DEF, bed: P.bed, ...j.params }; editor.resetSel(); setBed(); changed(); setTimeout(() => { fit(); editor.fitView(); editor.refresh(); }, 60); $('msg').textContent = 'Opened ' + f.name + '.'; }
  catch (err) { $('msg').textContent = 'Could not open that file: ' + err.message; }
  e.target.value = '';
};

// ---------- update loop ----------
let tmr = 0, liveTmr = 0;
function rebuild(q) {
  const PP = q == null ? P : { ...P, quality: Math.min(P.quality, q) };
  M = makeModel(PP);
  // A fuzzy slit is a stack of one-layer slices (slow, huge). The 0.02 mm slit can't be seen in 3D anyway, so the
  // 3D view shows the steady-slit model; the layer view and the download use the real fuzzy geometry.
  cur = M.fuzzy ? makeModel({ ...PP, slitMode: 'fixed', slitTwist: 0, slitWav: 0 }).build() : M.build();
  show(cur); report(); drawSec(); editor.refresh();
}
function changed() {
  syncUI(); try { localStorage.setItem('vasegen1', JSON.stringify(P)); } catch (e) { /* storage off */ }
  clearTimeout(tmr);
  tmr = setTimeout(() => rebuild(), 40);
}
function colour() { syncUI(); try { localStorage.setItem('vasegen1', JSON.stringify(P)); } catch (e) { /* storage off */ } mat.color.set(P.color); drawSec(); editor.refresh(); }
const editor = initEditor({
  P: () => P,
  model: () => M,
  bed: () => P.bed,
  secT: () => +$('secZ').value,
  setSecT: t => { $('secZ').value = t; drawSec(); },
  msg: t => { $('skmsg').textContent = t; clearTimeout(window.__skm); window.__skm = setTimeout(() => { $('skmsg').textContent = ''; }, 5000); },
  changed: live => {
    syncUI(); try { localStorage.setItem('vasegen1', JSON.stringify(P)); } catch (e) { /* storage off */ }
    if (live) { editor.refresh(); clearTimeout(liveTmr); liveTmr = setTimeout(() => rebuild(0), 30); }
    else { clearTimeout(liveTmr); clearTimeout(tmr); rebuild(); }
  },
});

if (P.shape === 'sketch' && !P.sketch) P.sketch = fromAnalytic();
if (!P.bed || !P.bed.w) P.bed = { ...DEF.bed };
syncUI(); setBed(); rebuild(); fit(); if (P.shape === 'sketch') { editor.fitView(); editor.refresh(); }
const sro = new ResizeObserver(() => drawSec()); sro.observe($('s1'));
window.__vase = { P: () => P, ed: () => editor, set: o => { Object.assign(P, o); syncUI(); rebuild(); return cur; }, build: () => makeModel(P).build(), stl: m => stlBytes(m), plen };
