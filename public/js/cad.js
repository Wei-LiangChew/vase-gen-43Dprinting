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
  let p = [num(cad.x0), num(cad.y0)], h = num(cad.h0) * D;
  const { segs, err } = expand(cad.segs || []), prims = [];
  for (const s of segs) {
    if (s.t === 'line') {
      h += num(s.turn) * D; const L = num(s.len); if (Math.abs(L) < 1e-9) continue;
      const q = [p[0] + L * Math.cos(h), p[1] + L * Math.sin(h)]; prims.push({ a: p, b: q, src: s.src, copy: s.copy }); p = q;
    } else if (s.t === 'arc') {
      h += num(s.turn) * D; const r = Math.abs(num(s.r)), sw = num(s.sweep) * D; if (r < 1e-9 || Math.abs(sw) < 1e-9) continue;
      const side = sw > 0 ? 1 : -1, c = [p[0] - side * r * Math.sin(h), p[1] + side * r * Math.cos(h)];
      const a0 = Math.atan2(p[1] - c[1], p[0] - c[0]), a1 = a0 + sw, q = [c[0] + r * Math.cos(a1), c[1] + r * Math.sin(a1)];
      prims.push({ a: p, b: q, c, r, a0, a1, src: s.src, copy: s.copy }); h += sw; p = q;
    } else if (s.t === 'to' || s.t === 'polar') {
      const q = s.t === 'to' ? [num(s.x), num(s.y)] : [num(s.r) * Math.cos(num(s.a) * D), num(s.r) * Math.sin(num(s.a) * D)];
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-9) continue;
      h = Math.atan2(q[1] - p[1], q[0] - p[0]); prims.push({ a: p, b: q, src: s.src, copy: s.copy }); p = q;
    }
  }
  return { prims, err, start: [num(cad.x0), num(cad.y0)], end: p };
}

const rot = (p, f) => [p[0] * Math.cos(f) - p[1] * Math.sin(f), p[0] * Math.sin(f) + p[1] * Math.cos(f)];
const rotPrim = (q, f) => (q.c ? { ...q, a: rot(q.a, f), b: rot(q.b, f), c: rot(q.c, f), a0: q.a0 + f, a1: q.a1 + f } : { ...q, a: rot(q.a, f), b: rot(q.b, f) });
// Mirror across the line through the origin at angle al, and reverse direction (so the outline stays continuous).
const mir = (p, al) => [Math.cos(2 * al) * p[0] + Math.sin(2 * al) * p[1], Math.sin(2 * al) * p[0] - Math.cos(2 * al) * p[1]];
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
    labels.push({ row: q.src, pos: mid, text: `${q.src + 1}${txt ? ' · ' + txt : ''}` });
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
