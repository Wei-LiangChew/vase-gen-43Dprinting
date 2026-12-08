// Dimension-driven ("turtle") CAD sections: segments with typed dimensions -> exact lines and arcs ->
// optional mirror -> optional circular pattern -> auto close -> line-line fillets -> outline points.
//
// cad = { x0, y0, h0 (start point mm, start heading deg), fillet (mm), mirror: { on, axis (deg) }, n (pattern count),
//         segs: [ { t: 'line', len, turn } | { t: 'arc', r, sweep, turn } | { t: 'to', x, y } | { t: 'polar', r, a }
//               | { t: 'rep', k, n } ] }
// Angles in degrees; turn is applied before the segment (+ = left); arc sweep + = curve left (CCW).
import { ccw } from './sketch.js';

const D = Math.PI / 180;
export const SEG_FIELDS = {
  line: [['len', 'Length', 'mm'], ['turn', 'Turn', '°']],
  arc: [['r', 'Radius', 'mm'], ['sweep', 'Sweep', '°'], ['turn', 'Turn', '°']],
  to: [['x', 'X', 'mm'], ['y', 'Y', 'mm']],
  polar: [['r', 'Radius', 'mm'], ['a', 'Angle', '°']],
  rep: [['k', 'Last segments', ''], ['n', 'Times in total', '×']],
};
export const SEG_NAMES = { line: 'Line', arc: 'Arc', to: 'To point', polar: 'Polar point', rep: 'Repeat' };
export const SEG_DEFAULT = { line: { len: 10, turn: 0 }, arc: { r: 5, sweep: 90, turn: 0 }, to: { x: 0, y: 0 }, polar: { r: 30, a: 0 }, rep: { k: 1, n: 2 } };

const num = v => (Number.isFinite(+v) ? +v : 0);

// Expand Repeat rows: { t:'rep', k, n } repeats the k segments before it so they occur n times in total.
function expand(segs) {
  const out = [], err = [];
  segs.forEach((s, i) => {
    if (s.t !== 'rep') { out.push({ ...s, src: i }); return; }
    const k = Math.max(1, Math.round(num(s.k))), n = Math.max(1, Math.min(200, Math.round(num(s.n))));
    const grp = out.filter(o => !o.copy).slice(-k);
    if (grp.length < k || out.slice(-k).some(o => o.t === 'rep')) { err.push(`Row ${i + 1}: Repeat needs ${k} segment${k > 1 ? 's' : ''} before it.`); return; }
    for (let r = 1; r < n; r++) for (const g of out.slice(out.length - k - (r - 1) * k, out.length - (r - 1) * k)) out.push({ ...g, copy: true });
  });
  return { segs: out, err };
}

// Walk the segments: a list of primitives { a, b } lines and { a, b, c, r, a0, a1 } arcs.
function walk(cad) {
  const C = [num(cad.cx), num(cad.cy)];
  let p = [num(cad.x0), num(cad.y0)], h = num(cad.h0) * D;
  const { segs, err } = expand(cad.segs || []), prims = [];
  for (const s of segs) {
    if (s.t === 'line') {
      const hin = h; h += num(s.turn) * D; const L = num(s.len); if (Math.abs(L) < 1e-9) continue;
      const q = [p[0] + L * Math.cos(h), p[1] + L * Math.sin(h)]; prims.push({ a: p, b: q, src: s.src, copy: s.copy, hin, hout: h }); p = q;
    } else if (s.t === 'arc') {
      const hin = h; h += num(s.turn) * D; const r = Math.abs(num(s.r)), sw = num(s.sweep) * D; if (r < 1e-9 || Math.abs(sw) < 1e-9) continue;
      const side = sw > 0 ? 1 : -1, c = [p[0] - side * r * Math.sin(h), p[1] + side * r * Math.cos(h)];
      const a0 = Math.atan2(p[1] - c[1], p[0] - c[0]), a1 = a0 + sw, q = [c[0] + r * Math.cos(a1), c[1] + r * Math.sin(a1)];
      h += sw; prims.push({ a: p, b: q, c, r, a0, a1, src: s.src, copy: s.copy, hin, hout: h }); p = q;
    } else if (s.t === 'to' || s.t === 'polar') {
      const q = s.t === 'to' ? [num(s.x), num(s.y)] : [C[0] + num(s.r) * Math.cos(num(s.a) * D), C[1] + num(s.r) * Math.sin(num(s.a) * D)];
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-9) continue;
      const hin = h; h = Math.atan2(q[1] - p[1], q[0] - p[0]); prims.push({ a: p, b: q, src: s.src, copy: s.copy, hin, hout: h }); p = q;
    }
  }
  return { prims, err, start: [num(cad.x0), num(cad.y0)], end: p, h };
}
// Where the path currently ends, and its heading (radians): new segments continue from here.
export function cadEnd(cad) { const W = walk(cad); return { p: W.end, h: W.h, prims: W.prims }; }
// Arc leaving p along heading h (radians) and ending at q: { r, sweep (deg, + = left) }, or null if q is dead ahead/behind.
export function tangentArc(p, h, q) {
  const L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 1e-6) return null;
  let f = Math.atan2(q[1] - p[1], q[0] - p[0]) - h; f = Math.atan2(Math.sin(f), Math.cos(f));
  if (Math.abs(f) < 0.5 * D || Math.abs(f) > 179.5 * D) return null;
  return { r: L / (2 * Math.abs(Math.sin(f))), sweep: 2 * f / D };
}

// Pattern and mirror work about the section centre C (cad.cx, cad.cy); Polar points are measured from it too.
let C = [0, 0];
const rot = (p, f) => { const x = p[0] - C[0], y = p[1] - C[1]; return [C[0] + x * Math.cos(f) - y * Math.sin(f), C[1] + x * Math.sin(f) + y * Math.cos(f)]; };
const rotPrim = (q, f) => (q.c ? { ...q, a: rot(q.a, f), b: rot(q.b, f), c: rot(q.c, f), a0: q.a0 + f, a1: q.a1 + f } : { ...q, a: rot(q.a, f), b: rot(q.b, f) });
// Mirror across the line through the origin at angle al, and reverse direction (so the outline stays continuous).
const mir = (p, al) => { const x = p[0] - C[0], y = p[1] - C[1]; return [C[0] + Math.cos(2 * al) * x + Math.sin(2 * al) * y, C[1] + Math.sin(2 * al) * x - Math.cos(2 * al) * y]; };
const mirRevPrim = (q, al) => (q.c ? { ...q, a: mir(q.b, al), b: mir(q.a, al), c: mir(q.c, al), a0: 2 * al - q.a1, a1: 2 * al - q.a0 } : { ...q, a: mir(q.b, al), b: mir(q.a, al) });
const gap = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);
function joinInto(list, q, tag) { const last = list[list.length - 1]; if (last && gap(last.b, q.a) > 1e-6) list.push({ a: last.b, b: q.a, join: tag }); list.push(q); }

// Round line-line corners with radius rc (clamped to 48% of each adjoining line).
function fillet(prims, rc) {
  if (!(rc > 0)) return prims;
  const n = prims.length, cut = prims.map(() => [0, 0]), arcs = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    const A = prims[i], B = prims[(i + 1) % n];
    if (A.c || B.c) continue;
    const la = gap(A.a, A.b), lb = gap(B.a, B.b); if (la < 1e-6 || lb < 1e-6) continue;
    const d1 = [(A.b[0] - A.a[0]) / la, (A.b[1] - A.a[1]) / la], d2 = [(B.b[0] - B.a[0]) / lb, (B.b[1] - B.a[1]) / lb];
    const turn = Math.atan2(d1[0] * d2[1] - d1[1] * d2[0], d1[0] * d2[0] + d1[1] * d2[1]); if (Math.abs(turn) < 0.5 * D || Math.abs(turn) > 179 * D) continue;
    const half = (Math.PI - Math.abs(turn)) / 2, t = Math.min(rc / Math.tan(half), 0.48 * la, 0.48 * lb), r = t * Math.tan(half), V = A.b;
    const T1 = [V[0] - d1[0] * t, V[1] - d1[1] * t], T2 = [V[0] + d2[0] * t, V[1] + d2[1] * t], side = turn > 0 ? 1 : -1;
    const c = [T1[0] - side * r * d1[1], T1[1] + side * r * d1[0]], a0 = Math.atan2(T1[1] - c[1], T1[0] - c[0]);
    cut[i][1] = t; cut[(i + 1) % n][0] = t; arcs[i] = { a: T1, b: T2, c, r, a0, a1: a0 + turn, fil: true };
  }
  const out = [];
  prims.forEach((q, i) => {
    if (q.c) out.push(q);
    else { const l = gap(q.a, q.b), d = [(q.b[0] - q.a[0]) / l, (q.b[1] - q.a[1]) / l]; out.push({ ...q, a: [q.a[0] + d[0] * cut[i][0], q.a[1] + d[1] * cut[i][0]], b: [q.b[0] - d[0] * cut[i][1], q.b[1] - d[1] * cut[i][1]] }); }
    if (arcs[i]) out.push(arcs[i]);
  });
  return out;
}

// Outline points: every point is a sharp corner ([x, y, 1]); arcs are sampled every <= 3° and <= 0.8 mm.
function emit(prims) {
  const pts = [];
  const push = p => { const l = pts[pts.length - 1]; if (!l || gap(l, p) > 1e-6) pts.push([p[0], p[1], 1]); };
  for (const q of prims) {
    push(q.a);
    if (q.c) { const sw = q.a1 - q.a0, n = Math.max(2, Math.min(Math.ceil(Math.abs(sw) / (3 * D)), Math.ceil(q.r * Math.abs(sw) / 0.5))); for (let j = 1; j < n; j++) { const a = q.a0 + sw * j / n; push([q.c[0] + q.r * Math.cos(a), q.c[1] + q.r * Math.sin(a)]); } }
  }
  if (pts.length > 1 && gap(pts[0], pts[pts.length - 1]) < 1e-6) pts.pop();
  return pts;
}

export function compileCad(cad) {
  C = [num(cad.cx), num(cad.cy)];
  const W = walk(cad), err = [...W.err];
  let body = W.prims.map(q => ({ ...q }));
  if (!body.length) return { pts: [], unit: [], labels: [], err: ['Add some segments.'], closeGap: 0, perim: 0 };
  if (cad.mirror && cad.mirror.on) {
    const al = num(cad.mirror.axis) * D, m = W.prims.slice().reverse().map(q => ({ ...mirRevPrim(q, al), copy: true }));
    for (const q of m) joinInto(body, q, 'mirror');
  }
  const N = Math.max(1, Math.min(72, Math.round(num(cad.n) || 1)));
  let all = [];
  for (let k = 0; k < N; k++) for (const q of body) joinInto(all, k ? { ...rotPrim(q, 2 * Math.PI * k / N), copy: true } : q, 'pattern');
  const closeGap = gap(all[all.length - 1].b, all[0].a);
  if (closeGap > 1e-6) all.push({ a: all[all.length - 1].b, b: all[0].a, join: 'close' });
  all = fillet(all, num(cad.fillet));
  let pts = emit(all);
  if (pts.length < 3) return { pts: [], unit: [], labels: [], err: [...err, 'The outline needs at least 3 distinct points.'], closeGap, perim: 0 };
  pts = ccw(pts);
  // Labels for the rows (first occurrence of each row only), placed at the middle of the segment.
  const labels = [];
  for (const q of W.prims) {
    if (q.copy) continue;
    const mid = q.c ? [q.c[0] + q.r * Math.cos((q.a0 + q.a1) / 2), q.c[1] + q.r * Math.sin((q.a0 + q.a1) / 2)] : [(q.a[0] + q.b[0]) / 2, (q.a[1] + q.b[1]) / 2];
    const s = cad.segs[q.src], txt = s.t === 'line' ? `${+num(s.len).toFixed(2)}` : s.t === 'arc' ? `R${+num(s.r).toFixed(2)}` : '';
    if (txt) labels.push({ row: q.src, pos: mid, text: txt });
  }
  let perim = 0; for (let i = 0; i < pts.length; i++) perim += gap(pts[i], pts[(i + 1) % pts.length]);
  return { pts, unit: W.prims, labels, err, closeGap: N === 1 && !(cad.mirror && cad.mirror.on) ? closeGap : 0, perim };
}

export const CAD_TEMPLATES = {
  rect: { name: 'Rounded rectangle', cad: { x0: -30, y0: -20, h0: 0, fillet: 4, mirror: { on: false, axis: 0 }, n: 1, segs: [{ t: 'line', len: 60, turn: 0 }, { t: 'line', len: 40, turn: 90 }, { t: 'line', len: 60, turn: 90 }, { t: 'line', len: 40, turn: 90 }] } },
  gear: { name: 'Gear: half tooth, mirrored, ×12', cad: { x0: 32, y0: 0, h0: 90, fillet: 1, mirror: { on: true, axis: 15 }, n: 12, segs: [{ t: 'polar', r: 32, a: 4 }, { t: 'polar', r: 38, a: 9 }, { t: 'polar', r: 38, a: 15 }] } },
  notch: { name: 'Notched square: notch repeated along an edge, ×4', cad: { x0: -30, y0: -30, h0: 0, fillet: 1, mirror: { on: false, axis: 0 }, n: 4, segs: [{ t: 'line', len: 10, turn: 0 }, { t: 'line', len: 3, turn: 90 }, { t: 'line', len: 4, turn: -90 }, { t: 'line', len: 3, turn: -90 }, { t: 'line', len: 4, turn: 90 }, { t: 'rep', k: 4, n: 5 }, { t: 'line', len: 10, turn: 0 }] } },
  dshape: { name: 'D-shape: flat side + arc', cad: { x0: -15, y0: -30, h0: 90, fillet: 3, mirror: { on: false, axis: 0 }, n: 1, segs: [{ t: 'line', len: 60, turn: 0 }, { t: 'line', len: 20, turn: -90 }, { t: 'arc', r: 30, sweep: -180, turn: 0 }, { t: 'line', len: 20, turn: 0 }] } },
};

// Move a whole CAD section: start point, centre and absolute (To point) rows shift; everything else is relative.
export function moveCad(cad, dx, dy) {
  const r = v => Math.round(v * 1000) / 1000;
  cad.x0 = r(num(cad.x0) + dx); cad.y0 = r(num(cad.y0) + dy); cad.cx = r(num(cad.cx) + dx); cad.cy = r(num(cad.cy) + dy);
  for (const s of cad.segs || []) if (s.t === 'to') { s.x = r(num(s.x) + dx); s.y = r(num(s.y) + dy); }
}
// A shape stamp as a CAD section, so its numbers stay editable. Null for an ellipse (no exact arcs for it).
export function stampToCad({ kind, n, R, round, inner, stretch, rot, cx = 0, cy = 0 }) {
  const a0 = rot * D, r = v => Math.round(v * 1000) / 1000, P = a => [r(cx + R * Math.cos(a)), r(cy + R * Math.sin(a))];
  const base = { cx, cy, mirror: { on: false, axis: 0 } };
  if (kind === 'circle') { if (stretch !== 1) return null; const [x0, y0] = P(a0); return { ...base, x0, y0, h0: r(rot + 90), fillet: 0, n: 1, segs: [{ t: 'arc', r: R, sweep: 360, turn: 0 }] }; }
  if (stretch !== 1) {
    // Stretched polygon / star: one To point per corner.
    const m = kind === 'star' ? 2 * n : n, V = [];
    for (let k = 0; k < m; k++) { const a = a0 + 2 * Math.PI * k / m, rr = kind === 'star' && k % 2 ? R * inner : R; V.push([r(cx + rr * Math.cos(a) * stretch), r(cy + rr * Math.sin(a))]); }
    return { ...base, x0: V[0][0], y0: V[0][1], h0: 0, fillet: round, n: 1, segs: [...V.slice(1), V[0]].map(([x, y]) => ({ t: 'to', x, y })) };
  }
  // Regular polygon / star: one tooth as Polar points, copied round the centre by the circular pattern.
  const [x0, y0] = P(a0), st = 360 / n;
  const segs = kind === 'star' ? [{ t: 'polar', r: r(R * inner), a: r(rot + st / 2) }, { t: 'polar', r: R, a: r(rot + st) }] : [{ t: 'polar', r: R, a: r(rot + st) }];
  return { ...base, x0, y0, h0: 0, fillet: round, n, segs };
}
// Scale a whole CAD section by k and rotate it by da (radians) about point pc. Numbers stay editable.
export function transformCad(cad, pc, k, da) {
  const r = v => Math.round(v * 1000) / 1000, c = Math.cos(da), s = Math.sin(da);
  const T = (x, y) => { const X = (num(x) - pc[0]) * k, Y = (num(y) - pc[1]) * k; return [r(pc[0] + X * c - Y * s), r(pc[1] + X * s + Y * c)]; };
  [cad.x0, cad.y0] = T(cad.x0, cad.y0); [cad.cx, cad.cy] = T(cad.cx, cad.cy);
  cad.h0 = r(num(cad.h0) + da / D); cad.fillet = r(num(cad.fillet) * k);
  if (cad.mirror) cad.mirror.axis = r(num(cad.mirror.axis) + da / D);
  for (const g of cad.segs || []) {
    if (g.t === 'line') g.len = r(num(g.len) * k);
    else if (g.t === 'arc') g.r = r(num(g.r) * k);
    else if (g.t === 'to') [g.x, g.y] = T(g.x, g.y);
    else if (g.t === 'polar') { g.r = r(num(g.r) * k); g.a = r(num(g.a) + da / D); }
  }
}
