// Section editor: draw/edit closed cross-sections at several heights (P.sketch.keys).
import { ctrlCurve, circlePts, symmetrize, ccw, resample, plen, stamp } from './sketch.js';

const $ = id => document.getElementById(id);
const r1 = p => (p[2] ? [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10, 1] : [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]);

export function initEditor(api) {
  // api: { P(), changed(live), model(), secT(), setSecT(t), msg(text) }
  const cv = $('skcv');
  let sel = 0, selS = new Set(), tool = 'edit', drag = null, stroke = null, box = null, view = 60, preview = null;
  const vis = { others: true, blend: true };
  try { Object.assign(vis, JSON.parse(localStorage.getItem('vasegen-vis') || '{}')); } catch (e) { /* defaults */ }
  const undo = [], redo = [];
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
    K.pts.forEach((p, i) => { const s = selS.has(i), q = toS(p), rr = s ? 7.5 : 5.5; x.beginPath(); if (p[2]) x.rect(q[0] - rr * 0.85, q[1] - rr * 0.85, rr * 1.7, rr * 1.7); else x.arc(q[0], q[1], rr, 0, 7); x.fillStyle = s ? '#fff' : fil; x.fill(); x.lineWidth = 2; x.strokeStyle = s ? fil : '#fff'; x.stroke(); });
    if (box) {
      const [ax, ay] = box.a, [ex, ey] = box.b;
      x.fillStyle = fil; x.globalAlpha = 0.1; x.fillRect(Math.min(ax, ex), Math.min(ay, ey), Math.abs(ex - ax), Math.abs(ey - ay));
      x.globalAlpha = 1; x.strokeStyle = fil; x.lineWidth = 1; x.setLineDash([4, 3]); x.strokeRect(Math.min(ax, ex), Math.min(ay, ey), Math.abs(ex - ax), Math.abs(ey - ay)); x.setLineDash([]);
    }
    if (stroke) { x.strokeStyle = ink; x.lineWidth = 2; x.beginPath(); stroke.forEach((p, i) => { const q = toS(p); i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]); }); x.stroke(); }
    x.fillStyle = ink; x.font = '13px "Instrument Sans",sans-serif';
    x.fillText(`Section at ${Math.round(K.h * 100)}% height · grid 10 mm · dashed = ${api.bed().w} × ${api.bed().d} mm plate`, 10, H - 10);
  }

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
  }
  function refresh() { if (api.P().shape !== 'sketch') return; renderKeys(); draw(); }

  // ---- pointer editing ----
  const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const hitPt = (sx, sy) => { let best = -1, bd = 14; key().pts.forEach((p, i) => { const q = toS(p), d = Math.hypot(q[0] - sx, q[1] - sy); if (d < bd) { bd = d; best = i; } }); return best; };
  const segDist = (p, a, b) => { const ex = b[0] - a[0], ey = b[1] - a[1], l = ex * ex + ey * ey || 1, t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / l)); return Math.hypot(p[0] - a[0] - t * ex, p[1] - a[1] - t * ey); };
  function nearCurve(sx, sy) {
    const w = toW(sx, sy), cur = ctrlCurve(key().pts, sk().smooth, 8), per = sk().smooth ? 8 : 1;
    let bd = 12 / sc, seg = -1;
    for (let i = 0; i < cur.length; i++) { const d = segDist(w, cur[i], cur[(i + 1) % cur.length]); if (d < bd) { bd = d; seg = Math.floor(i / per); } }
    return seg;
  }
  cv.addEventListener('pointerdown', e => {
    const [sx, sy] = pos(e); cv.setPointerCapture(e.pointerId); cv.focus();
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
      snap(); key().pts.splice(s + 1, 0, r1(toW(sx, sy))); selS = new Set([s + 1]);
      drag = { start: toW(sx, sy), orig: new Map([[s + 1, [...key().pts[s + 1]]]]), moved: true, snapped: true }; api.changed(true); refresh(); return;
    }
    // Empty space: start a selection box (shift adds to the current selection).
    box = { a: [sx, sy], b: [sx, sy], add: e.shiftKey, base: new Set(selS) }; draw();
  });
  cv.addEventListener('pointermove', e => {
    const [sx, sy] = pos(e);
    if (stroke) { const w = toW(sx, sy), l = stroke[stroke.length - 1]; if (Math.hypot(w[0] - l[0], w[1] - l[1]) > 0.5) { stroke.push(w); draw(); } return; }
    if (box) {
      box.b = [sx, sy]; const x0 = Math.min(box.a[0], sx), x1 = Math.max(box.a[0], sx), y0 = Math.min(box.a[1], sy), y1 = Math.max(box.a[1], sy);
      selS = new Set(box.add ? box.base : []);
      key().pts.forEach((p, i) => { const q = toS(p); if (q[0] >= x0 && q[0] <= x1 && q[1] >= y0 && q[1] <= y1) selS.add(i); });
      draw(); return;
    }
    if (!drag) { cv.style.cursor = hitPt(sx, sy) >= 0 ? 'grab' : nearCurve(sx, sy) >= 0 ? 'copy' : 'crosshair'; return; }
    const w = toW(sx, sy), dx = w[0] - drag.start[0], dy = w[1] - drag.start[1];
    if (!drag.moved && Math.hypot(dx, dy) * sc < 2) return;
    if (!drag.snapped) { snap(); drag.snapped = true; }
    for (const [j, o] of drag.orig) key().pts[j] = r1([o[0] + dx, o[1] + dy, o[2]]);
    drag.moved = true; api.changed(true); draw();
  });
  const end = () => {
    if (stroke) {
      const s = stroke; stroke = null;
      if (s.length > 6 && plen(s) > 15) { snap(); const n = Math.max(8, Math.min(32, Math.round(plen(s) / 10))); key().pts = ccw(resample(s, n)).map(r1); clearSel(); api.changed(false); }
      draw(); return;
    }
    if (box) { const tiny = Math.hypot(box.b[0] - box.a[0], box.b[1] - box.a[1]) < 3; if (tiny && !box.add) clearSel(); box = null; refresh(); return; }
    if (drag && drag.moved) api.changed(false);
    else if (drag && drag.collapse != null) selS = new Set([drag.collapse]);
    drag = null; refresh();
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  const delSel = () => {
    const K = key(); if (!selS.size) return;
    if (K.pts.length - selS.size < 3) { api.msg('A section needs at least 3 points: leave 3 or more unselected.'); return; }
    snap(); K.pts = K.pts.filter((_, i) => !selS.has(i)); clearSel(); api.changed(false);
  };
  cv.addEventListener('dblclick', e => { const [sx, sy] = pos(e), i = hitPt(sx, sy); if (i >= 0) { selS = new Set([i]); delSel(); } });
  cv.addEventListener('keydown', e => {
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); delSel(); }
    else if (e.key === 'Escape') { clearSel(); refresh(); }
    else if (e.key === 'c' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); corner(); }
    else if ((e.ctrlKey || e.metaKey) && e.key === 'a') { e.preventDefault(); selS = new Set(key().pts.map((_, i) => i)); refresh(); }
    else if (selS.size && e.key.startsWith('Arrow')) {
      e.preventDefault(); snap(); const st = e.shiftKey ? 5 : 0.5, dx = e.key === 'ArrowLeft' ? -st : e.key === 'ArrowRight' ? st : 0, dy = e.key === 'ArrowUp' ? st : e.key === 'ArrowDown' ? -st : 0;
      for (const j of selS) { const p = key().pts[j]; key().pts[j] = r1([p[0] + dx, p[1] + dy, p[2]]); }
      api.changed(false);
    }
  });
  document.addEventListener('keydown', e => {
    if (api.P().shape !== 'sketch' || !(e.ctrlKey || e.metaKey) || e.target.matches('input,select,textarea')) return;
    if (e.key === 'z' && !e.shiftKey) { e.preventDefault(); restore(undo, redo); } else if (e.key === 'y' || (e.key === 'z' && e.shiftKey)) { e.preventDefault(); restore(redo, undo); }
  });

  // ---- section toolbar ----
  $('keys').onclick = e => { const b = e.target.closest('button'); if (!b) return; sel = +b.dataset.i; clearSel(); api.setSecT(key().h); refresh(); };
  $('kAdd').onclick = () => {
    const t = Math.round(api.secT() * 100) / 100, ks = keysSorted(), near = ks.findIndex(k => Math.abs(k.h - t) < 0.02);
    if (near >= 0) { sel = near; clearSel(); refresh(); return; }
    snap(); const ring = api.model().shaper.ring(t), n = Math.round(ks.reduce((a, k) => a + k.pts.length, 0) / ks.length);
    const k = { h: t, pts: resample(ring, Math.max(8, n)).map(r1) }; sk().keys.push(k); sel = keysSorted().indexOf(k); clearSel(); api.changed(false);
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
    const K = key(); if (!selS.size) return;
    const sharp = ![...selS].every(j => K.pts[j][2]); snap();
    for (const j of selS) { const p = K.pts[j]; K.pts[j] = sharp ? [p[0], p[1], 1] : [p[0], p[1]]; }
    if (sharp && !sk().smooth) sk().smooth = true;
    api.changed(false);
  }
  $('pCorner').onclick = corner;
  // ---- shape stamp ----
  const stParams = () => ({ kind: $('stK').value, n: Math.max(3, Math.min(24, Math.round(+$('stN').value || 6))), R: Math.max(2, +$('stR').value || 30), round: Math.max(0, +$('stRd').value || 0), inner: Math.max(0.1, Math.min(0.95, (+$('stI').value || 50) / 100)), stretch: Math.max(0.2, Math.min(5, +$('stS').value || 1)), rot: +$('stA').value || 0 });
  const stUI = () => { const k = $('stK').value; $('stNw').hidden = k === 'circle'; $('stRdw').hidden = k === 'circle'; $('stIw').hidden = k !== 'star'; $('stNl').textContent = k === 'star' ? 'Points' : 'Sides'; };
  const showPreview = on => { preview = on ? stamp(stParams()) : null; draw(); };
  const stBox = $('stamp');
  stBox.addEventListener('pointerenter', () => showPreview(true)); stBox.addEventListener('pointerleave', () => { if (!stBox.contains(document.activeElement)) showPreview(false); });
  stBox.addEventListener('focusin', () => showPreview(true)); stBox.addEventListener('focusout', e => { if (!stBox.contains(e.relatedTarget)) showPreview(false); });
  stBox.addEventListener('input', () => { stUI(); showPreview(true); });
  $('stGo').onclick = () => {
    snap(); const pts = stamp(stParams()); key().pts = pts;
    if (pts.some(p => p[2])) sk().smooth = true;
    clearSel(); preview = null; api.changed(false);
  };
  $('stFill').onclick = () => { const K = key(); let r = 0; for (const p of ctrlCurve(K.pts, sk().smooth)) r = Math.max(r, Math.hypot(p[0], p[1])); $('stR').value = Math.round(r); showPreview(true); };
  stUI();
  $('smooth').onclick = () => { snap(); sk().smooth = !sk().smooth; api.changed(false); };
  const toggle = k => () => { vis[k] = !vis[k]; try { localStorage.setItem('vasegen-vis', JSON.stringify(vis)); } catch (e) { /* storage off */ } refresh(); };
  $('vOthers').onclick = toggle('others'); $('vBlend').onclick = toggle('blend');
  $('sym').onclick = () => { snap(); key().pts = symmetrize(key().pts, sk().smooth, +$('symN').value).map(r1); clearSel(); api.changed(false); };
  $('circ').onclick = () => { snap(); const K = key(), r = Math.max(10, plen(ctrlCurve(K.pts, sk().smooth)) / (2 * Math.PI)); K.pts = circlePts(Math.round(r), 16); clearSel(); api.changed(false); };
  $('undo').onclick = () => restore(undo, redo);
  $('redo').onclick = () => restore(redo, undo);
  $('fitv').onclick = () => { fitView(); draw(); };

  const ro = new ResizeObserver(() => { if (api.P().shape === 'sketch') draw(); }); ro.observe(cv);
  return { refresh, fitView, resetSel() { sel = 0; clearSel(); undo.length = 0; redo.length = 0; } };
}
