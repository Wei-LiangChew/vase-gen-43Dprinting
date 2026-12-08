// Section editor: draw/edit closed cross-sections at several heights (P.sketch.keys).
import { ctrlCurve, circlePts, symmetrize, ccw, resample, plen, stamp } from './sketch.js';
import { compileCad, cadEnd, tangentArc, moveCad, stampToCad, transformCad, SEG_FIELDS, SEG_NAMES, SEG_DEFAULT, CAD_TEMPLATES } from './cad.js';

const $ = id => document.getElementById(id);
const r1 = p => (p[2] ? [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10, 1] : [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]);

export function initEditor(api) {
  // api: { P(), changed(live), model(), secT(), setSecT(t), msg(text) }
  const cv = $('skcv');
  let sel = 0, selS = new Set(), tool = 'edit', drag = null, stroke = null, box = null, view = 60, preview = null;
  const vis = { others: true, blend: true };
  try { Object.assign(vis, JSON.parse(localStorage.getItem('vasegen-vis') || '{}')); } catch (e) { /* defaults */ }
  const undo = [], redo = [];
  let cadSel = -1, cadSig = '', cadPending = false, cadTool = 'select', cadNeedStart = false, cadHover = null, cadFree = false, cadDown = null, cadDrag = null;
  const cadCache = new WeakMap();
  // CAD sections keep key.pts in step with key.cad, so the shaper and everything downstream just see points.
  const r3 = v => Math.round(v * 1000) / 1000;
  function syncCad(k) { const o = compileCad(k.cad); cadCache.set(k, { sig: JSON.stringify(k.cad), o }); if (o.pts.length >= 3) k.pts = o.pts.map(p => [r3(p[0]), r3(p[1]), 1]); return o; }
  const cadOut = k => { const c = cadCache.get(k); return c && c.sig === JSON.stringify(k.cad) ? c.o : syncCad(k); };
  const isCad = () => !!key().cad;
  const sk = () => api.P().sketch;
  const keysSorted = () => sk().keys.slice().sort((a, b) => a.h - b.h);
  const key = () => keysSorted()[Math.min(sel, sk().keys.length - 1)];
  const snap = () => { undo.push(JSON.stringify(sk())); if (undo.length > 60) undo.shift(); redo.length = 0; };
  const clearSel = () => selS.clear();
  const restore = (from, to) => { if (!from.length) return; to.push(JSON.stringify(sk())); api.P().sketch = JSON.parse(from.pop()); clearSel(); sel = Math.min(sel, sk().keys.length - 1); api.changed(false); };

  // ---- view transform ----
  let W = 0, H = 0, sc = 1;
  const toS = p => [W / 2 + p[0] * sc, H / 2 - p[1] * sc];
  const toW = (x, y) => [(x - W / 2) / sc, (H / 2 - y) / sc];
  function fitView() {
    let m = 20; for (const k of sk().keys) for (const p of k.pts) m = Math.max(m, Math.abs(p[0]), Math.abs(p[1]));
    view = Math.min(Math.max(api.bed().w, api.bed().d) / 2 + 5, Math.ceil(m * 1.25 / 10) * 10);
  }

  function draw() {
    const r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio);
    W = r.width; H = r.height; cv.width = W * d; cv.height = H * d;
    const x = cv.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); sc = Math.min(W, H) / (2 * view);
    const ink = getComputedStyle(cv).color, line = getComputedStyle($('probe')).color, mute = getComputedStyle($('probe2')).color, fil = api.P().color;
    x.clearRect(0, 0, W, H);
    x.lineWidth = 1;
    for (let g = -Math.ceil(view / 10) * 10; g <= view; g += 10) {
      x.strokeStyle = g === 0 ? mute : line; x.globalAlpha = g === 0 ? 0.6 : 1;
      const [a] = toS([g, 0]), [, b] = toS([0, g]);
      x.beginPath(); x.moveTo(a, 0); x.lineTo(a, H); x.moveTo(0, b); x.lineTo(W, b); x.stroke();
    }
    x.globalAlpha = 1; x.setLineDash([6, 4]); x.strokeStyle = mute; const B = api.bed(), [bx, by] = toS([-B.w / 2, B.d / 2]); x.strokeRect(bx, by, B.w * sc, B.d * sc); x.setLineDash([]);
    const path = L => { x.beginPath(); L.forEach((p, i) => { const q = toS(p); i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]); }); x.closePath(); };
    const ks = keysSorted(), K = key(), m = api.model();
    if (vis.others) { x.strokeStyle = mute; x.lineWidth = 1.2; x.globalAlpha = 0.7; for (const k of ks) if (k !== K) { path(ctrlCurve(k.pts, sk().smooth)); x.stroke(); } x.globalAlpha = 1; }
    if (vis.blend && m.sketch) { x.setLineDash([4, 4]); x.strokeStyle = ink; x.globalAlpha = 0.45; path(m.shaper.ring(api.secT())); x.stroke(); x.setLineDash([]); x.globalAlpha = 1; }
    const cur = ctrlCurve(K.pts, sk().smooth);
    x.fillStyle = fil; x.globalAlpha = 0.14; path(cur); x.fill(); x.globalAlpha = 1;
    x.strokeStyle = fil; x.lineWidth = 2.5; path(cur); x.stroke();
    if (m.sketch && api.P().walls > 1) {
      const i = ks.indexOf(K), ring = m.shaper.rings[i], u = ((m.slitU(K.h * api.P().height) % 1) + 1) % 1, p = ring[Math.round(u * ring.length) % ring.length], q = toS(p);
      x.fillStyle = ink; x.beginPath(); x.arc(q[0], q[1], 4, 0, 7); x.fill(); x.font = '13px "Instrument Sans",sans-serif'; x.fillText('slit', q[0] + 8, q[1] - 6);
    }
    if (preview) { x.setLineDash([6, 4]); x.strokeStyle = fil; x.lineWidth = 2; path(ctrlCurve(preview, true)); x.stroke(); x.setLineDash([]); }
    if (K.cad) drawCad(x, K, ink, fil, mute);
    else K.pts.forEach((p, i) => { const s = selS.has(i), q = toS(p), rr = s ? 7.5 : 5.5; x.beginPath(); if (p[2]) x.rect(q[0] - rr * 0.85, q[1] - rr * 0.85, rr * 1.7, rr * 1.7); else x.arc(q[0], q[1], rr, 0, 7); x.fillStyle = s ? '#fff' : fil; x.fill(); x.lineWidth = 2; x.strokeStyle = s ? fil : '#fff'; x.stroke(); });
    if (box) {
      const [ax, ay] = box.a, [ex, ey] = box.b;
      x.fillStyle = fil; x.globalAlpha = 0.1; x.fillRect(Math.min(ax, ex), Math.min(ay, ey), Math.abs(ex - ax), Math.abs(ey - ay));
      x.globalAlpha = 1; x.strokeStyle = fil; x.lineWidth = 1; x.setLineDash([4, 3]); x.strokeRect(Math.min(ax, ex), Math.min(ay, ey), Math.abs(ex - ax), Math.abs(ey - ay)); x.setLineDash([]);
    }
    if (stroke) { x.strokeStyle = ink; x.lineWidth = 2; x.beginPath(); stroke.forEach((p, i) => { const q = toS(p); i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]); }); x.stroke(); }
    drawGizmo(x, ink, fil);
    x.fillStyle = ink; x.font = '13px "Instrument Sans",sans-serif';
    x.fillText(`Section at ${Math.round(K.h * 100)}% height · grid 10 mm · dashed = ${api.bed().w} × ${api.bed().d} mm plate`, 10, H - 10);
  }

  function drawCad(x, K, ink, fil, mute) {
    const o = cadOut(K), c = K.cad;
    const prim = q => { if (q.c) { const [cx, cy] = toS(q.c); x.arc(cx, cy, q.r * sc, -q.a0, -q.a1, q.a1 > q.a0); } else { const a = toS(q.a), b = toS(q.b); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); } };
    x.lineCap = 'round';
    for (const q of o.unit) { const on = q.src === cadSel; x.strokeStyle = on ? fil : ink; x.lineWidth = on ? 5 : 1.6; x.globalAlpha = on ? 1 : 0.85; x.beginPath(); prim(q); x.stroke(); }
    x.globalAlpha = 1;
    if (o.closeGap > 0.01 && o.unit.length) { const a = toS(o.unit[o.unit.length - 1].b), b = toS([+c.x0 || 0, +c.y0 || 0]); x.setLineDash([3, 4]); x.strokeStyle = mute; x.lineWidth = 1.5; x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); x.setLineDash([]); }
    if (c.mirror && c.mirror.on) { const al = (+c.mirror.axis || 0) * Math.PI / 180, R = view * 3, X = +c.cx || 0, Y = +c.cy || 0, a = toS([X - R * Math.cos(al), Y - R * Math.sin(al)]), b = toS([X + R * Math.cos(al), Y + R * Math.sin(al)]); x.setLineDash([10, 4, 2, 4]); x.strokeStyle = mute; x.lineWidth = 1; x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); x.setLineDash([]); }
    const s0 = toS([+c.x0 || 0, +c.y0 || 0]), h = (+c.h0 || 0) * Math.PI / 180, tip = [s0[0] + 18 * Math.cos(h), s0[1] - 18 * Math.sin(h)];
    x.strokeStyle = ink; x.fillStyle = ink; x.lineWidth = 2; x.beginPath(); x.arc(s0[0], s0[1], 4, 0, 7); x.fill(); x.beginPath(); x.moveTo(s0[0], s0[1]); x.lineTo(tip[0], tip[1]); x.stroke();
    x.beginPath(); x.moveTo(tip[0], tip[1]); x.lineTo(tip[0] - 7 * Math.cos(h - 0.45), tip[1] + 7 * Math.sin(h - 0.45)); x.lineTo(tip[0] - 7 * Math.cos(h + 0.45), tip[1] + 7 * Math.sin(h + 0.45)); x.closePath(); x.fill();
    x.font = '600 12px "Instrument Sans",sans-serif'; x.textBaseline = 'middle';
    // Selected row's label first, then the rest where they don't overlap one already drawn.
    cadLabels = [];
    const ls = o.labels.slice().sort((p, q) => (q.row === cadSel) - (p.row === cadSel));
    for (const l of ls) { const q = toS(l.pos), w = x.measureText(l.text).width + 10, r = { row: l.row, x0: q[0] - w / 2, x1: q[0] + w / 2, y0: q[1] - 10, y1: q[1] + 10 };
      if (l.row !== cadSel && cadLabels.some(o2 => r.x0 < o2.x1 + 2 && r.x1 > o2.x0 - 2 && r.y0 < o2.y1 + 2 && r.y1 > o2.y0 - 2)) continue;
      cadLabels.push(r); }
    cadLabels.reverse().forEach(r => { const l = { text: o.labels.find(z => z.row === r.row).text }, q = [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2], w = r.x1 - r.x0, on = r.row === cadSel; x.fillStyle = on ? fil : ink; x.globalAlpha = on ? 1 : 0.82; x.beginPath(); x.roundRect(q[0] - w / 2, q[1] - 10, w, 20, 10); x.fill(); x.globalAlpha = 1; x.fillStyle = on ? '#fff' : getComputedStyle(document.body).backgroundColor; x.fillText(l.text, q[0] - w / 2 + 5, q[1] + 0.5); });
    cadLabels.reverse();
    x.textBaseline = 'alphabetic'; x.lineCap = 'butt';
    if ((+c.n || 1) > 1 || (c.mirror && c.mirror.on) || c.segs.some(z => z.t === 'polar')) { const q = toS([+c.cx || 0, +c.cy || 0]); x.strokeStyle = mute; x.lineWidth = 1.5; x.beginPath(); x.moveTo(q[0] - 8, q[1]); x.lineTo(q[0] + 8, q[1]); x.moveTo(q[0], q[1] - 8); x.lineTo(q[0], q[1] + 8); x.stroke(); x.beginPath(); x.arc(q[0], q[1], 4, 0, 7); x.stroke(); }
    if (cadTool === 'select') for (const hd of cadHandles()) { const q = toS(hd.p), on = hd.row === cadSel || (cadDrag && cadDrag.row === hd.row); x.beginPath(); x.rect(q[0] - 4.5, q[1] - 4.5, 9, 9); x.fillStyle = on ? fil : '#fff'; x.fill(); x.lineWidth = 1.5; x.strokeStyle = on ? '#fff' : ink; x.stroke(); }
    else if (cadHover) drawAim(x, cadAim(cadHover, cadFree), ink, fil);
  }
  const pill = (x, txt, sx, sy, bg, fg) => { x.font = '600 12px "Instrument Sans",sans-serif'; const w = x.measureText(txt).width + 12; x.fillStyle = bg; x.beginPath(); x.roundRect(sx, sy - 11, w, 22, 11); x.fill(); x.fillStyle = fg; x.textBaseline = 'middle'; x.fillText(txt, sx + 6, sy + 0.5); x.textBaseline = 'alphabetic'; };
  function drawAim(x, A, ink, fil) {
    const q = toS(A.q), bg = getComputedStyle(document.body).backgroundColor;
    if (A.start) { x.strokeStyle = fil; x.lineWidth = 2; x.beginPath(); x.arc(q[0], q[1], 6, 0, 7); x.stroke(); pill(x, `Start ${A.q[0]}, ${A.q[1]}`, q[0] + 12, q[1] - 14, ink, bg); return; }
    if (A.close) { x.strokeStyle = fil; x.lineWidth = 2.5; x.beginPath(); x.arc(q[0], q[1], 9, 0, 7); x.stroke(); pill(x, 'Close and finish', q[0] + 14, q[1] - 14, fil, '#fff'); return; }
    x.setLineDash([6, 4]); x.strokeStyle = fil; x.lineWidth = 2.5; x.beginPath();
    const p = toS(A.p);
    if (A.seg && A.seg.t === 'arc') { const r = A.seg.r, sw = A.seg.sweep * Math.PI / 180, side = sw > 0 ? 1 : -1, c = [A.p[0] - side * r * Math.sin(A.h), A.p[1] + side * r * Math.cos(A.h)], a0 = Math.atan2(A.p[1] - c[1], A.p[0] - c[0]), cs = toS(c); x.arc(cs[0], cs[1], r * sc, -a0, -(a0 + sw), sw > 0); }
    else { x.moveTo(p[0], p[1]); x.lineTo(q[0], q[1]); }
    x.stroke(); x.setLineDash([]);
    if (A.txt) pill(x, A.txt, q[0] + 12, q[1] - 14, fil, '#fff');
    else if (A.bad) pill(x, 'Arc needs to turn: move off the straight-ahead line', q[0] + 12, q[1] - 14, ink, bg);
  }
  // ---- CAD direct drawing: snapped targets for the Line / Arc tools ----
  const RAD = Math.PI / 180, nrm = a => Math.atan2(Math.sin(a), Math.cos(a)), half = v => Math.round(v * 2) / 2;
  function lineTo(p, w, free) {
    let L = Math.hypot(w[0] - p[0], w[1] - p[1]), a = Math.atan2(w[1] - p[1], w[0] - p[0]);
    if (!free) { const s15 = Math.round(a / (15 * RAD)) * 15 * RAD; if (Math.abs(nrm(a - s15)) < 4 * RAD) a = s15; L = Math.max(0.5, half(L)); }
    return { L, a, q: [p[0] + L * Math.cos(a), p[1] + L * Math.sin(a)] };
  }
  function cadAim(w, free) {
    const c = key().cad;
    if (cadNeedStart) { const q = free ? w.map(r3) : w.map(half); return { start: true, q }; }
    const E = cadEnd(c), p = E.p, s0 = [+c.x0 || 0, +c.y0 || 0];
    if (c.segs.length && Math.hypot(w[0] - s0[0], w[1] - s0[1]) * sc < 12) return { close: true, q: s0, p, h: E.h };
    if (cadTool === 'line') {
      const { L, a, q } = lineTo(p, w, free);
      return { p, h: E.h, q, seg: { t: 'line', len: r3(L), turn: r3(nrm(a - E.h) / RAD) }, txt: `${+L.toFixed(2)} mm · ${Math.round((a / RAD + 360) % 360)}°` };
    }
    const q = free ? w : w.map(half), t = tangentArc(p, E.h, q);
    if (!t) return { p, h: E.h, q, bad: true };
    const r = free ? t.r : Math.max(0.5, half(t.r)), sw = free ? t.sweep : Math.round(t.sweep), sws = sw * RAD, side = sw > 0 ? 1 : -1;
    const cc = [p[0] - side * r * Math.sin(E.h), p[1] + side * r * Math.cos(E.h)], a1 = Math.atan2(p[1] - cc[1], p[0] - cc[0]) + sws;
    return { p, h: E.h, q: [cc[0] + r * Math.cos(a1), cc[1] + r * Math.sin(a1)], seg: { t: 'arc', r: r3(r), sweep: r3(sw), turn: 0 }, txt: `R${+r.toFixed(2)} · ${Math.round(sw)}°` };
  }
  // Draggable vertices in Select: the start point and the end of each row (not Repeat copies).
  function cadHandles() {
    const c = key().cad, out = [{ row: -1, p: [+c.x0 || 0, +c.y0 || 0] }];
    for (const q of cadOut(key()).unit) if (!q.copy) out.push({ row: q.src, p: q.b, q });
    return out;
  }
  // Row s now starts at `from` with incoming heading hprev: re-aim it so it still ends at E. Returns its new end heading.
  function refit(s, from, hprev, E) {
    if (s.t === 'line') { const L = Math.hypot(E[0] - from[0], E[1] - from[1]), a = Math.atan2(E[1] - from[1], E[0] - from[0]); s.len = r3(L); s.turn = r3(nrm(a - hprev) / RAD); return a; }
    if (s.t === 'arc') { const h = hprev + (+s.turn || 0) * RAD, t = tangentArc(from, h, E); if (!t) return null; s.r = r3(t.r); s.sweep = r3(t.sweep); return h + t.sweep * RAD; }
    return Math.atan2(E[1] - from[1], E[0] - from[0]); // To point / Polar point: absolute, only the direction changes
  }
  // After row j changed its end heading from oldH to newH, turn row j+1 so its own direction is unchanged.
  function keepDir(c, j, oldH, newH) { const nx = c.segs[j + 1]; if (nx && 'turn' in nx) nx.turn = r3(nrm((+nx.turn || 0) * RAD - (newH - oldH)) / RAD); }
  // Drag a vertex: only the two rows that meet there change; every other point stays where it was.
  function cadDragTo(w, free) {
    const D0 = cadDrag, c = key().cad, o = JSON.parse(D0.orig);
    c.x0 = o.x0; c.y0 = o.y0; c.cx = o.cx; c.cy = o.cy; c.h0 = o.h0; c.segs = o.segs;
    if (D0.body) { let dx = w[0] - D0.start[0], dy = w[1] - D0.start[1]; if (!free) { dx = half(dx); dy = half(dy); } moveCad(c, dx, dy); return; }
    const q = free ? w.map(r3) : w.map(half), P = D0.prims, nextRow = D0.row + 1, nx = c.segs[nextRow], np = P[nextRow];
    let hout;
    if (D0.row < 0) { c.x0 = q[0]; c.y0 = q[1]; hout = (+c.h0 || 0) * RAD; }
    else {
      const pr = P[D0.row], s = c.segs[D0.row];
      if (s.t === 'line') { const a = Math.atan2(q[1] - pr.a[1], q[0] - pr.a[0]); s.len = r3(Math.hypot(q[0] - pr.a[0], q[1] - pr.a[1])); s.turn = r3(nrm(a - pr.hin) / RAD); hout = a; }
      else if (s.t === 'arc') { const h = pr.hin + (+s.turn || 0) * RAD, t = tangentArc(pr.a, h, q); if (!t) return; s.r = r3(t.r); s.sweep = r3(t.sweep); hout = h + t.sweep * RAD; }
      else if (s.t === 'to') { s.x = q[0]; s.y = q[1]; hout = Math.atan2(q[1] - pr.a[1], q[0] - pr.a[0]); }
      else if (s.t === 'polar') { const X = q[0] - (+c.cx || 0), Y = q[1] - (+c.cy || 0); s.r = r3(Math.hypot(X, Y)); s.a = r3(Math.atan2(Y, X) / RAD); hout = Math.atan2(q[1] - pr.a[1], q[0] - pr.a[0]); }
      else return;
    }
    // The vertex is where the next row starts: re-aim the next row at its old end point, then keep the row after it on course.
    if (!nx || !np || nx.t === 'rep') return;
    const from = cadEnd({ ...c, segs: c.segs.slice(0, nextRow) }).p, h2 = refit(nx, from, hout, np.b);
    if (h2 == null) return;
    keepDir(c, nextRow, np.hout, h2);
  }
  function cadPointerDown(e, sx, sy) {
    const w = toW(sx, sy), c = key().cad;
    if (cadTool === 'select') {
      let best = null, bd = 10; for (const hd of cadHandles()) { const q = toS(hd.p), d = Math.hypot(q[0] - sx, q[1] - sy); if (d < bd) { bd = d; best = hd; } }
      if (!best) { const g = hitGizmo(sx, sy); if (g) { startGizmo(g, w, sx, sy); return; } }
      if (best) { const prims = []; for (const q of cadOut(key()).unit) if (!q.copy && !prims[q.src]) prims[q.src] = q; cadDrag = { row: best.row, prims, orig: JSON.stringify(c), moved: false }; if (best.row >= 0) cadSel = best.row; refresh(); return; }
      cadSel = cadHit(sx, sy);
      if (cadSel < 0 && inside(w, key().pts)) cadDrag = { body: true, start: w, orig: JSON.stringify(c), moved: false };
      refresh(); scrollRow(); return;
    }
    cadDown = { w, sx, sy, started: false };
    if (cadNeedStart) { const A = cadAim(w, e.shiftKey); snap(); c.x0 = A.q[0]; c.y0 = A.q[1]; c.h0 = 0; c.segs = []; cadNeedStart = false; cadDown.started = true; cadCommit(); }
  }
  function cadPointerMove(e, sx, sy) {
    cadHover = toW(sx, sy); cadFree = e.shiftKey;
    if (cadDrag) {
      if (!cadDrag.moved) { snap(); cadDrag.moved = true; }
      cadDragTo(cadHover, e.shiftKey); syncCad(key()); cadSig = ''; api.changed(true); return;
    }
    cv.style.cursor = cadTool !== 'select' ? 'crosshair' : cadHandles().some(hd => { const q = toS(hd.p); return Math.hypot(q[0] - sx, q[1] - sy) < 10; }) ? 'crosshair' : cadHit(sx, sy) >= 0 ? 'pointer' : inside(cadHover, key().pts) ? 'move' : 'default';
    draw();
  }
  function cadPointerUp(e, sx, sy) {
    if (cadDrag) { const moved = cadDrag.moved; cadDrag = null; if (moved) cadCommit(); else draw(); return; }
    const d = cadDown; cadDown = null; if (!d || cadTool === 'select') return;
    // A click right after setting the start, without dragging, only sets the start.
    if (d.started && Math.hypot(sx - d.sx, sy - d.sy) < 6) { draw(); return; }
    const A = cadAim(toW(sx, sy), e.shiftKey);
    if (A.close) { setCadTool('select'); return; }
    if (!A.seg) return;
    snap(); const c = key().cad; c.segs.push(A.seg); cadSel = c.segs.length - 1; cadCommit(); scrollRow();
  }
  function setCadTool(t) { cadTool = t; cadDrag = null; cadDown = null; if (t === 'select') cadNeedStart = false; refresh(); }
  function scrollRow() { if (cadSel < 0) return; const li = document.querySelector(`#cadRows li[data-row="${cadSel}"]`); if (li) { const ol = $('cadRows'), a = li.getBoundingClientRect(), o = ol.getBoundingClientRect(); if (a.top < o.top || a.bottom > o.bottom) ol.scrollTop += a.top - o.top - 6; } }
  let cadLabels = [];
  const stepOf = f => (f === 'turn' || f === 'sweep' || f === 'a' ? 5 : f === 'k' || f === 'n' ? 1 : 0.5);
  function renderCad() {
    const K = key(); if (!K.cad) { cadSig = ''; return; }
    const c = K.cad, o = cadOut(K), sig = JSON.stringify(c) + '|' + sk().keys.indexOf(K);
    const info = [...o.err];
    if (!o.err.length || o.pts.length) info.push(`Perimeter ${o.perim.toFixed(1)} mm.`);
    if (o.closeGap > 0.05) info.push(`A closing line of ${o.closeGap.toFixed(1)} mm joins the end back to the start (dotted).`);
    $('cadInfo').textContent = info.join(' ');
    $('cadInfo').classList.toggle('bad', !!o.err.length);
    if (sig === cadSig) { markRow(); return; }
    cadSig = sig;
    document.querySelectorAll('#cadBox [data-h]').forEach(el => { const [a, b] = el.dataset.h.split('.'), v = b ? (c[a] || {})[b] : c[a]; if (el.type === 'checkbox') el.checked = !!v; else el.value = v ?? 0; });
    $('cadRows').innerHTML = c.segs.map((s, i) => `<li data-row="${i}"><div class="rh"><b>${i + 1}</b><select data-row="${i}" data-f="t" aria-label="Row ${i + 1} type">${Object.entries(SEG_NAMES).map(([v, n]) => `<option value="${v}"${v === s.t ? ' selected' : ''}>${n}</option>`).join('')}</select><button type="button" class="btn" data-act="up" data-row="${i}"${i ? '' : ' disabled'} aria-label="Move row ${i + 1} up">↑</button><button type="button" class="btn" data-act="down" data-row="${i}"${i < c.segs.length - 1 ? '' : ' disabled'} aria-label="Move row ${i + 1} down">↓</button><button type="button" class="btn" data-act="del" data-row="${i}" aria-label="Delete row ${i + 1}">✕</button></div><div class="sg">${SEG_FIELDS[s.t].map(([f, l, u]) => `<label>${l}${u ? ', ' + u : ''}<input type="number" data-row="${i}" data-f="${f}" value="${s[f] ?? 0}" step="${stepOf(f)}"></label>`).join('')}</div></li>`).join('');
    markRow();
  }
  const markRow = () => document.querySelectorAll('#cadRows li').forEach(li => li.classList.toggle('on', +li.dataset.row === cadSel));

  function renderKeys() {
    const ks = keysSorted(), K = key();
    $('keys').innerHTML = ks.map((k, i) => `<button type="button" data-i="${i}" aria-pressed="${k === K}">${Math.round(k.h * 100)}%</button>`).join('');
    $('kH').value = K.h; $('kHo').textContent = Math.round(K.h * 100) + '% · ' + (K.h * api.P().height).toFixed(0) + ' mm';
    $('kDel').disabled = ks.length < 2;
    $('smooth').setAttribute('aria-pressed', !!sk().smooth);
    $('vOthers').setAttribute('aria-pressed', vis.others); $('vBlend').setAttribute('aria-pressed', vis.blend);
    document.querySelectorAll('#tool button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === tool));
    $('pDel').disabled = !selS.size; $('pCorner').disabled = !selS.size;
    const allSharp = selS.size && [...selS].every(j => key().pts[j] && key().pts[j][2]); $('pCorner').textContent = allSharp ? 'Make smooth' : 'Make sharp corner'; $('pDel').textContent = selS.size > 1 ? `Delete ${selS.size} points` : 'Delete point';
    $('undo').disabled = !undo.length; $('redo').disabled = !redo.length;
    const cad = isCad();
    document.querySelectorAll('#ktype button').forEach(b => b.setAttribute('aria-pressed', (b.dataset.v === 'cad') === cad));
    document.querySelectorAll('#cadTool button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === cadTool));
    $('cadHint').textContent = !cad ? '' : cadNeedStart ? 'Click the board to place the start point, then click (or drag) to each next point.' : cadTool === 'line' ? 'Click or drag to the next point. Snaps to 0.5 mm and 15°; hold Shift to place freely. Click the start point, or press Enter, to finish.' : cadTool === 'arc' ? 'Click where the arc should end: it leaves tangent to the path. Enter to finish.' : 'Drag a square to move that point; click a line or label to edit its numbers below.';
    $('ptsTools').hidden = cad;
    const L = linked(); if (L && !$('stamp').contains(document.activeElement)) setStampUI(key().stamp);
    $('stGo').hidden = L; $('stLink').textContent = L ? 'This section follows the stamp: change any field and it updates. Moving the section updates the centre. Editing its points by hand unlinks it.' : key().cad ? '' : 'Hover or edit to preview (dashed), then Stamp this section. A stamped section stays linked to these settings.';
    $('stamp').classList.toggle('on', L); $('ptsHelp').hidden = cad; $('cadBox').hidden = !cad;
    renderCad();
  }
  function refresh() { if (api.P().shape !== 'sketch') return; renderKeys(); draw(); }

  // ---- pointer editing ----
  const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const hitPt = (sx, sy) => { let best = -1, bd = 14; key().pts.forEach((p, i) => { const q = toS(p), d = Math.hypot(q[0] - sx, q[1] - sy); if (d < bd) { bd = d; best = i; } }); return best; };
  const segDist = (p, a, b) => { const ex = b[0] - a[0], ey = b[1] - a[1], l = ex * ex + ey * ey || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / l)); return Math.hypot(p[0] - a[0] - t * ex, p[1] - a[1] - t * ey); };
  // ---- resize / rotate handles round the whole section ----
  let gz = null;
  const gzOn = () => { const K = key(); return K && (K.cad ? cadTool === 'select' : tool === 'edit'); };
  function gizmo() {
    const K = key(), cur = ctrlCurve(K.pts, sk().smooth); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of cur) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const pivot = K.stamp && !K.cad ? [K.stamp.cx || 0, K.stamp.cy || 0] : [(x0 + x1) / 2, (y0 + y1) / 2];
    // Keep every handle on the board even when the section fills it (rotate handle drops inside the box if needed).
    const a = toS([x0, y1]), b = toS([x1, y0]), pad = 14, L = Math.max(10, a[0] - pad), R = Math.min(W - 10, b[0] + pad), T = Math.max(10, a[1] - pad), B = Math.min(H - 28, b[1] + pad);
    return { pivot, L, R, T, B, corners: [[L, T], [R, T], [R, B], [L, B]], rot: [(L + R) / 2, T - 26 >= 10 ? T - 26 : T + 26] };
  }
  function hitGizmo(sx, sy) {
    if (!gzOn()) return null; const G = gizmo();
    if (Math.hypot(sx - G.rot[0], sy - G.rot[1]) < 11) return 'rot';
    const i = G.corners.findIndex(c => Math.hypot(sx - c[0], sy - c[1]) < 10); return i >= 0 ? 'scale' + i : null;
  }
  function drawGizmo(x, ink, fil) {
    if (!gzOn()) return; const G = gizmo(), bg = getComputedStyle(document.body).backgroundColor;
    x.strokeStyle = ink; x.globalAlpha = 0.5; x.lineWidth = 1; x.setLineDash([4, 4]); x.strokeRect(G.L, G.T, G.R - G.L, G.B - G.T); x.setLineDash([]);
    x.beginPath(); x.moveTo(G.rot[0], G.T); x.lineTo(G.rot[0], G.rot[1] + (G.rot[1] < G.T ? 7 : -7)); x.stroke(); x.globalAlpha = 1;
    for (const c of G.corners) { x.beginPath(); x.rect(c[0] - 5, c[1] - 5, 10, 10); x.fillStyle = bg; x.fill(); x.lineWidth = 1.5; x.strokeStyle = ink; x.stroke(); }
    x.beginPath(); x.arc(G.rot[0], G.rot[1], 7, 0, 7); x.fillStyle = gz && gz.kind === 'rot' ? fil : bg; x.fill(); x.lineWidth = 1.5; x.strokeStyle = gz && gz.kind === 'rot' ? fil : ink; x.stroke();
    x.beginPath(); x.arc(G.rot[0], G.rot[1], 3.5, -2.4, 1.2); x.stroke();
    if (gz && gz.txt) { const q = toS(gz.pivot); x.strokeStyle = fil; x.beginPath(); x.moveTo(q[0] - 6, q[1]); x.lineTo(q[0] + 6, q[1]); x.moveTo(q[0], q[1] - 6); x.lineTo(q[0], q[1] + 6); x.stroke(); pill(x, gz.txt, gz.at[0] + 14, gz.at[1] - 14, fil, '#fff'); }
  }
  function startGizmo(kind, w, sx, sy) { const K = key(); gz = { kind, pivot: gizmo().pivot, w0: w, orig: JSON.stringify({ pts: K.pts, cad: K.cad, stamp: K.stamp }), moved: false, at: [sx, sy] }; }
  function moveGizmo(e, sx, sy) {
    const K = key(), w = toW(sx, sy), o = JSON.parse(gz.orig), pv = gz.pivot, free = !e.shiftKey; // free by default; Shift snaps
    if (!gz.moved) { snap(); gz.moved = true; }
    let k = 1, da = 0;
    if (gz.kind === 'rot') {
      da = Math.atan2(w[1] - pv[1], w[0] - pv[0]) - Math.atan2(gz.w0[1] - pv[1], gz.w0[0] - pv[0]); da = nrm(da);
      da = free ? Math.round(da / RAD * 10) / 10 * RAD : Math.round(da / (15 * RAD)) * 15 * RAD; gz.txt = `${da >= 0 ? '+' : ''}${Math.round(da / RAD * 10) / 10}°`;
    } else {
      const d0 = Math.hypot(gz.w0[0] - pv[0], gz.w0[1] - pv[1]) || 1; k = Math.max(0.05, Math.hypot(w[0] - pv[0], w[1] - pv[1]) / d0);
      k = free ? Math.round(k * 1000) / 1000 : Math.max(0.05, Math.round(k * 20) / 20); gz.txt = `×${+k.toFixed(3)}`;
    }
    gz.at = [sx, sy];
    K.pts = o.pts; if (o.cad) K.cad = o.cad; if (o.stamp) K.stamp = o.stamp;
    if (K.cad) { transformCad(K.cad, pv, k, da); syncCad(K); cadSig = ''; }
    else if (K.stamp) { K.stamp.R = r3(K.stamp.R * k); K.stamp.round = r3(K.stamp.round * k); K.stamp.rot = r3(nrm((K.stamp.rot * RAD) + da) / RAD); applyStamp(K); }
    else { const c = Math.cos(da), s = Math.sin(da); K.pts = K.pts.map(p => { const X = (p[0] - pv[0]) * k, Y = (p[1] - pv[1]) * k; const q = [r3(pv[0] + X * c - Y * s), r3(pv[1] + X * s + Y * c)]; return p[2] ? [...q, 1] : q; }); }
    api.changed(true);
  }
  function endGizmo() { const m = gz.moved; gz = null; if (m) api.changed(false); else draw(); }
  const inside = (w, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > w[1]) !== (P[j][1] > w[1]) && w[0] < P[j][0] + (P[i][0] - P[j][0]) * (w[1] - P[j][1]) / (P[i][1] - P[j][1])) c = !c; return c; };
  function cadHit(sx, sy) {
    for (const l of cadLabels) if (sx >= l.x0 && sx <= l.x1 && sy >= l.y0 && sy <= l.y1) return l.row;
    const w = toW(sx, sy); let bd = 12 / sc, row = -1;
    for (const q of cadOut(key()).unit) {
      let d;
      if (q.c) { d = Infinity; for (let j = 0; j < 24; j++) { const a = q.a0 + (q.a1 - q.a0) * j / 24, b = q.a0 + (q.a1 - q.a0) * (j + 1) / 24; d = Math.min(d, segDist(w, [q.c[0] + q.r * Math.cos(a), q.c[1] + q.r * Math.sin(a)], [q.c[0] + q.r * Math.cos(b), q.c[1] + q.r * Math.sin(b)])); } }
      else d = segDist(w, q.a, q.b);
      if (d < bd) { bd = d; row = q.src; }
    }
    return row;
  }
  function nearCurve(sx, sy) {
    const w = toW(sx, sy), cur = ctrlCurve(key().pts, sk().smooth, 8), per = sk().smooth ? 8 : 1;
    let bd = 12 / sc, seg = -1;
    for (let i = 0; i < cur.length; i++) { const d = segDist(w, cur[i], cur[(i + 1) % cur.length]); if (d < bd) { bd = d; seg = Math.floor(i / per); } }
    return seg;
  }
  cv.addEventListener('pointerdown', e => {
    const [sx, sy] = pos(e); cv.setPointerCapture(e.pointerId); cv.focus();
    if (isCad()) { cadPointerDown(e, sx, sy); return; }
    { const g = hitGizmo(sx, sy); if (g && hitPt(sx, sy) < 0) { startGizmo(g, toW(sx, sy), sx, sy); return; } }
    if (tool === 'pen') { stroke = [toW(sx, sy)]; draw(); return; }
    const i = hitPt(sx, sy);
    if (i >= 0) {
      // Clicking a point: shift toggles it; otherwise keep the group if it's in it, else select just it. Then drag the group.
      const collapse = !e.shiftKey && selS.has(i) && selS.size > 1 ? i : null;
      if (e.shiftKey) { selS.has(i) ? selS.delete(i) : selS.add(i); } else if (!selS.has(i)) { selS = new Set([i]); }
      const start = toW(sx, sy), orig = new Map([...selS].map(j => [j, [...key().pts[j]]]));
      drag = { start, orig, moved: false, collapse }; refresh(); return;
    }
    const s = nearCurve(sx, sy);
    if (s >= 0 && !e.shiftKey) {
      snap(); delete key().stamp; key().pts.splice(s + 1, 0, r1(toW(sx, sy))); selS = new Set([s + 1]);
      drag = { start: toW(sx, sy), orig: new Map([[s + 1, [...key().pts[s + 1]]]]), moved: true, snapped: true }; api.changed(true); refresh(); return;
    }
    // Inside the shape: drag the whole section (it keeps any stamp link; the stamp centre follows).
    if (!e.shiftKey && inside(toW(sx, sy), ctrlCurve(key().pts, sk().smooth))) { drag = { start: toW(sx, sy), orig: new Map(key().pts.map((p, j) => [j, [...p]])), moved: false, whole: true, st0: key().stamp && { ...key().stamp } }; return; }
    // Outside it (or with Shift): start a selection box (shift adds to the current selection).
    box = { a: [sx, sy], b: [sx, sy], add: e.shiftKey, base: new Set(selS) }; draw();
  });
  cv.addEventListener('pointermove', e => {
    const [sx, sy] = pos(e);
    if (gz) { moveGizmo(e, sx, sy); return; }
    { const g = !drag && !cadDrag && hitGizmo(sx, sy); if (g) { cv.style.cursor = g === 'rot' ? 'grab' : g === 'scale0' || g === 'scale2' ? 'nwse-resize' : 'nesw-resize'; if (isCad()) { cadHover = null; draw(); } return; } }
    if (isCad()) { cadPointerMove(e, sx, sy); return; }
    if (stroke) { const w = toW(sx, sy), l = stroke[stroke.length - 1]; if (Math.hypot(w[0] - l[0], w[1] - l[1]) > 0.5) { stroke.push(w); draw(); } return; }
    if (box) {
      box.b = [sx, sy]; const x0 = Math.min(box.a[0], sx), x1 = Math.max(box.a[0], sx), y0 = Math.min(box.a[1], sy), y1 = Math.max(box.a[1], sy);
      selS = new Set(box.add ? box.base : []);
      key().pts.forEach((p, i) => { const q = toS(p); if (q[0] >= x0 && q[0] <= x1 && q[1] >= y0 && q[1] <= y1) selS.add(i); });
      draw(); return;
    }
    if (!drag) { cv.style.cursor = hitPt(sx, sy) >= 0 ? 'grab' : nearCurve(sx, sy) >= 0 ? 'copy' : tool === 'edit' && !e.shiftKey && inside(toW(sx, sy), ctrlCurve(key().pts, sk().smooth)) ? 'move' : 'crosshair'; return; }
    const w = toW(sx, sy), dx = w[0] - drag.start[0], dy = w[1] - drag.start[1];
    if (!drag.moved && Math.hypot(dx, dy) * sc < 2) return;
    if (!drag.snapped) { snap(); drag.snapped = true; if (!drag.whole) delete key().stamp; }
    const mx = drag.whole && !e.shiftKey ? Math.round(dx * 2) / 2 : dx, my = drag.whole && !e.shiftKey ? Math.round(dy * 2) / 2 : dy;
    if (drag.st0 && key().stamp) { key().stamp.cx = r3((drag.st0.cx || 0) + mx); key().stamp.cy = r3((drag.st0.cy || 0) + my); }
    for (const [j, o] of drag.orig) key().pts[j] = drag.whole ? [Math.round((o[0] + mx) * 1000) / 1000, Math.round((o[1] + my) * 1000) / 1000, ...(o[2] ? [1] : [])] : r1([o[0] + dx, o[1] + dy, o[2]]);
    drag.moved = true; api.changed(true); draw();
  });
  const end = e => {
    if (gz) { endGizmo(); return; }
    if (isCad()) { const [sx, sy] = pos(e); cadPointerUp(e, sx, sy); return; }
    if (stroke) {
      const s = stroke; stroke = null;
      if (s.length > 6 && plen(s) > 15) { snap(); const n = Math.max(8, Math.min(32, Math.round(plen(s) / 10))); key().pts = ccw(resample(s, n)).map(r1); delete key().cad; delete key().stamp; clearSel(); api.changed(false); }
      draw(); return;
    }
    if (box) { const tiny = Math.hypot(box.b[0] - box.a[0], box.b[1] - box.a[1]) < 3; if (tiny && !box.add) clearSel(); box = null; refresh(); return; }
    if (drag && drag.moved) api.changed(false);
    else if (drag && drag.collapse != null) selS = new Set([drag.collapse]);
    drag = null; refresh();
  };
  cv.addEventListener('pointerleave', () => { if (cadHover && !cadDrag) { cadHover = null; if (isCad()) draw(); } });
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  const delSel = () => {
    const K = key(); if (!selS.size || K.cad) return;
    if (K.pts.length - selS.size < 3) { api.msg('A section needs at least 3 points: leave 3 or more unselected.'); return; }
    snap(); delete K.stamp; K.pts = K.pts.filter((_, i) => !selS.has(i)); clearSel(); api.changed(false);
  };
  cv.addEventListener('dblclick', e => { const [sx, sy] = pos(e), i = hitPt(sx, sy); if (i >= 0) { selS = new Set([i]); delSel(); } });
  cv.addEventListener('keydown', e => {
    if (isCad()) {
      if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); if (cadTool !== 'select') setCadTool('select'); else { cadSel = -1; refresh(); } }
      else if ((e.key === 'Backspace' || e.key === 'Delete') && key().cad.segs.length) { e.preventDefault(); snap(); const c = key().cad, i = cadTool === 'select' && cadSel >= 0 ? cadSel : c.segs.length - 1; c.segs.splice(i, 1); cadSel = -1; cadCommit(); }
      else if (!e.ctrlKey && !e.metaKey && 'slaSLA'.includes(e.key) && e.key.length === 1) setCadTool({ s: 'select', l: 'line', a: 'arc' }[e.key.toLowerCase()]);
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); delSel(); }
    else if (e.key === 'Escape') { clearSel(); refresh(); }
    else if (e.key === 'c' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); corner(); }
    else if ((e.ctrlKey || e.metaKey) && e.key === 'a') { e.preventDefault(); selS = new Set(key().pts.map((_, i) => i)); refresh(); }
    else if (selS.size && e.key.startsWith('Arrow')) {
      e.preventDefault(); snap(); const st = e.shiftKey ? 5 : 0.5, dx = e.key === 'ArrowLeft' ? -st : e.key === 'ArrowRight' ? st : 0, dy = e.key === 'ArrowUp' ? st : e.key === 'ArrowDown' ? -st : 0;
      delete key().stamp; for (const j of selS) { const p = key().pts[j]; key().pts[j] = r1([p[0] + dx, p[1] + dy, p[2]]); }
      api.changed(false);
    }
  });
  document.addEventListener('keydown', e => {
    if (api.P().shape !== 'sketch' || !(e.ctrlKey || e.metaKey) || e.target.matches('input,select,textarea')) return;
    if (e.key === 'z' && !e.shiftKey) { e.preventDefault(); restore(undo, redo); } else if (e.key === 'y' || (e.key === 'z' && e.shiftKey)) { e.preventDefault(); restore(redo, undo); }
  });

  // ---- section toolbar ----
  $('keys').onclick = e => { const b = e.target.closest('button'); if (!b) return; sel = +b.dataset.i; clearSel(); cadSel = -1; cadNeedStart = false; api.setSecT(key().h); refresh(); };
  $('kAdd').onclick = () => {
    const t = Math.round(api.secT() * 100) / 100, ks = keysSorted(), near = ks.findIndex(k => Math.abs(k.h - t) < 0.02);
    if (near >= 0) { sel = near; clearSel(); refresh(); return; }
    snap(); const ring = api.model().shaper.ring(t), n = Math.round(ks.reduce((a, k) => a + k.pts.length, 0) / ks.length);
    const k = { h: t, pts: resample(ring, Math.max(8, Math.min(48, n))).map(r1) }; sk().keys.push(k); sel = keysSorted().indexOf(k); clearSel(); api.changed(false);
  };
  $('kDel').onclick = () => { if (sk().keys.length < 2) return; snap(); const K = key(); sk().keys.splice(sk().keys.indexOf(K), 1); sel = Math.max(0, sel - 1); clearSel(); api.changed(false); };
  let hSnapped = false;
  $('kH').oninput = e => {
    const K = key(), h = +e.target.value;
    if (sk().keys.some(k => k !== K && Math.abs(k.h - h) < 0.01)) { e.target.value = K.h; return; }
    if (!hSnapped) { snap(); hSnapped = true; }
    K.h = h; sel = keysSorted().indexOf(K); api.setSecT(h); api.changed(true);
  };
  $('kH').onchange = () => { hSnapped = false; api.changed(false); };
  $('tool').onclick = e => { const b = e.target.closest('button'); if (!b) return; tool = b.dataset.v; renderKeys(); };
  $('pDel').onclick = delSel;
  function corner() {
    const K = key(); if (!selS.size || K.cad) return;
    const sharp = ![...selS].every(j => K.pts[j][2]); snap(); delete K.stamp;
    for (const j of selS) { const p = K.pts[j]; K.pts[j] = sharp ? [p[0], p[1], 1] : [p[0], p[1]]; }
    if (sharp && !sk().smooth) sk().smooth = true;
    api.changed(false);
  }
  $('pCorner').onclick = corner;
  // ---- shape stamp ----
  const stParams = () => ({ kind: $('stK').value, n: Math.max(3, Math.min(24, Math.round(+$('stN').value || 6))), R: Math.max(2, +$('stR').value || 30), round: Math.max(0, +$('stRd').value || 0), inner: Math.max(0.1, Math.min(0.95, (+$('stI').value || 50) / 100)), stretch: Math.max(0.2, Math.min(5, +$('stS').value || 1)), rot: +$('stA').value || 0, cx: +$('stX').value || 0, cy: +$('stY').value || 0 });
  const stUI = () => { const k = $('stK').value; $('stNw').hidden = k === 'circle'; $('stRdw').hidden = k === 'circle'; $('stIw').hidden = k !== 'star'; $('stNl').textContent = k === 'star' ? 'Points' : 'Sides'; };
  const linked = () => { const K = key(); return !!(K && K.stamp && !K.cad); };
  const showPreview = on => { preview = on && !linked() ? stamp(stParams()) : null; draw(); };
  function setStampUI(o) { $('stK').value = o.kind; $('stN').value = o.n; $('stR').value = o.R; $('stRd').value = o.round; $('stI').value = Math.round(o.inner * 100); $('stS').value = o.stretch; $('stA').value = o.rot; $('stX').value = o.cx || 0; $('stY').value = o.cy || 0; stUI(); }
  let stPending = false;
  const applyStamp = K => { K.pts = stamp(K.stamp); if (K.pts.some(p => p[2])) sk().smooth = true; };
  const stBox = $('stamp');
  stBox.addEventListener('pointerenter', () => showPreview(true)); stBox.addEventListener('pointerleave', () => { if (!stBox.contains(document.activeElement)) showPreview(false); });
  stBox.addEventListener('focusin', () => showPreview(true)); stBox.addEventListener('focusout', e => { if (!stBox.contains(e.relatedTarget)) showPreview(false); });
  stBox.addEventListener('input', () => {
    stUI();
    if (!linked()) { showPreview(true); return; }
    // A stamped section follows its stamp: edits apply straight away.
    if (!stPending) { snap(); stPending = true; }
    const K = key(); K.stamp = stParams(); applyStamp(K); api.changed(true);
  });
  stBox.addEventListener('change', () => { if (stPending) { stPending = false; api.changed(false); } });
  $('stGo').onclick = () => {
    snap(); const K = key(); delete K.cad; K.stamp = stParams(); applyStamp(K);
    clearSel(); preview = null; api.changed(false);
  };
  $('stCad').onclick = () => {
    const c = stampToCad(stParams()); if (!c) { api.msg('An ellipse has no exact CAD form: set Stretch to 1, or use Replace this section.'); return; }
    snap(); key().cad = c; delete key().stamp; cadSel = -1; cadTool = 'select'; preview = null; clearSel(); cadCommit();
  };
  $('stFill').onclick = () => { const K = key(); let r = 0; for (const p of ctrlCurve(K.pts, sk().smooth)) r = Math.max(r, Math.hypot(p[0], p[1])); $('stR').value = Math.round(r); if (linked()) { snap(); K.stamp = stParams(); applyStamp(K); api.changed(false); } else showPreview(true); };
  stUI();
  $('smooth').onclick = () => { snap(); sk().smooth = !sk().smooth; api.changed(false); };
  const toggle = k => () => { vis[k] = !vis[k]; try { localStorage.setItem('vasegen-vis', JSON.stringify(vis)); } catch (e) { /* storage off */ } refresh(); };
  $('vOthers').onclick = toggle('others'); $('vBlend').onclick = toggle('blend');
  $('sym').onclick = () => { snap(); delete key().cad; delete key().stamp; key().pts = symmetrize(key().pts, sk().smooth, +$('symN').value).map(r1); clearSel(); api.changed(false); };
  $('circ').onclick = () => { snap(); const K = key(), r = Math.max(10, plen(ctrlCurve(K.pts, sk().smooth)) / (2 * Math.PI)); K.pts = circlePts(Math.round(r), 16); delete K.cad; delete K.stamp; clearSel(); api.changed(false); };
  $('undo').onclick = () => restore(undo, redo);
  $('redo').onclick = () => restore(redo, undo);
  $('fitv').onclick = () => { fitView(); draw(); };

  // ---- CAD sections ----
  const cadCommit = () => { cadPending = false; syncCad(key()); cadSig = ''; api.changed(false); };
  function toCad() {
    const K = key(), cur = ctrlCurve(K.pts, sk().smooth); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of cur) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const w = Math.max(4, Math.round(x1 - x0)), h = Math.max(4, Math.round(y1 - y0));
    snap(); delete K.stamp; K.cad = { x0: Math.round(x0), y0: Math.round(y0), h0: 0, fillet: Math.min(4, Math.floor(Math.min(w, h) / 5)), mirror: { on: false, axis: 0 }, n: 1, segs: [{ t: 'line', len: w, turn: 0 }, { t: 'line', len: h, turn: 90 }, { t: 'line', len: w, turn: 90 }, { t: 'line', len: h, turn: 90 }] };
    cadSel = -1; cadCommit();
  }
  // Douglas-Peucker on the closed outline, keeping every kept point sharp: exact shape, editable point count.
  function simplify(P, tol) {
    const keep = new Uint8Array(P.length); let far = 0, fd = -1;
    P.forEach((p, i) => { const d = Math.hypot(p[0] - P[0][0], p[1] - P[0][1]); if (d > fd) { fd = d; far = i; } });
    const rec = (i, j) => { let bi = -1, bd = tol; for (let k = i + 1; k < j; k++) { const d = segDist(P[k], P[i], P[j % P.length]); if (d > bd) { bd = d; bi = k; } } if (bi >= 0) { keep[bi] = 1; rec(i, bi); rec(bi, j); } };
    keep[0] = keep[far] = 1; rec(0, far); rec(far, P.length);
    return P.filter((_, i) => keep[i]);
  }
  function toPts() { const K = key(); if (!K.cad) return; snap(); K.pts = simplify(cadOut(K).pts, 0.05).map(p => [r3(p[0]), r3(p[1]), 1]); delete K.cad; sk().smooth = true; cadSel = -1; clearSel(); api.changed(false); }
  $('ktype').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.v === 'cad' && !isCad()) toCad(); else if (b.dataset.v === 'pts' && isCad()) toPts(); };
  $('cadPts').onclick = toPts;
  $('cadTool').onclick = e => { const b = e.target.closest('button'); if (b) { setCadTool(b.dataset.v); cv.focus(); } };
  $('cadClear').onclick = () => { snap(); key().cad.segs = []; cadNeedStart = true; cadTool = 'line'; cadSel = -1; cadCommit(); cv.focus(); };
  $('cadTpl').innerHTML = Object.entries(CAD_TEMPLATES).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('');
  $('cadTplGo').onclick = () => { snap(); delete key().stamp; key().cad = JSON.parse(JSON.stringify(CAD_TEMPLATES[$('cadTpl').value].cad)); cadSel = -1; cadCommit(); };
  $('cadAdd').onclick = e => {
    const b = e.target.closest('button'); if (!b) return; const c = key().cad, at = cadSel >= 0 ? cadSel + 1 : c.segs.length;
    snap(); c.segs.splice(at, 0, { t: b.dataset.t, ...SEG_DEFAULT[b.dataset.t] }); cadSel = at; cadCommit();
    const inp = document.querySelector(`#cadRows li[data-row="${at}"] input`); if (inp) { inp.focus(); inp.select(); }
  };
  const box2 = $('cadBox');
  box2.addEventListener('click', e => {
    const b = e.target.closest('button[data-act]'); if (!b) return; const c = key().cad, i = +b.dataset.row;
    snap();
    if (b.dataset.act === 'del') { c.segs.splice(i, 1); cadSel = Math.min(cadSel, c.segs.length - 1); }
    else { const j = b.dataset.act === 'up' ? i - 1 : i + 1; [c.segs[i], c.segs[j]] = [c.segs[j], c.segs[i]]; cadSel = j; }
    cadCommit();
  });
  box2.addEventListener('focusin', e => { const li = e.target.closest('#cadRows li'); const r = li ? +li.dataset.row : -1; if (r !== cadSel) { cadSel = r; markRow(); draw(); } });
  box2.addEventListener('input', e => {
    const el = e.target, c = key() && key().cad; if (!c || el.dataset.f === 't') return;
    if (el.type === 'checkbox') { snap(); c.mirror = { ...(c.mirror || { axis: 0 }), on: el.checked }; cadCommit(); return; }
    if (el.value === '' || !Number.isFinite(+el.value)) return;
    if (!cadPending) { snap(); cadPending = true; }
    if (el.dataset.h) { const [a, b] = el.dataset.h.split('.'); if (b) c[a] = { ...(c[a] || {}), [b]: +el.value }; else c[a] = +el.value; }
    else c.segs[+el.dataset.row][el.dataset.f] = +el.value;
    syncCad(key()); cadSig = JSON.stringify(c) + '|' + sk().keys.indexOf(key()); api.changed(true);
  });
  box2.addEventListener('change', e => {
    const el = e.target, c = key() && key().cad; if (!c) return;
    if (el.dataset.f === 't') { snap(); const i = +el.dataset.row, old = c.segs[i], t = el.value; c.segs[i] = { t, ...SEG_DEFAULT[t], ...('turn' in SEG_DEFAULT[t] && 'turn' in old ? { turn: old.turn } : {}) }; cadSel = i; cadCommit(); return; }
    if (el.type !== 'checkbox' && cadPending) cadCommit();
  });

  const ro = new ResizeObserver(() => { if (api.P().shape === 'sketch') draw(); }); ro.observe(cv);
  return { toScreen: p => toS(p), refresh, fitView, resetSel() { sel = 0; cadSel = -1; cadTool = 'select'; cadNeedStart = false; cadSig = ''; clearSel(); undo.length = 0; redo.length = 0; const s = sk(); if (s) for (const k of s.keys) if (k.cad) syncCad(k); } };
}
