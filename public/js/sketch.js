// Drawn cross-sections: control points -> smooth closed curves -> resampled, aligned rings
// -> smooth interpolation between rings over height (monotone cubic per point).
export const NS = 360; // points per resampled ring

export const area = L => { let a = 0; for (let i = 0; i < L.length; i++) { const p = L[i], q = L[(i + 1) % L.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
export const plen = L => { let s = 0; for (let i = 0; i < L.length; i++) { const p = L[i], q = L[(i + 1) % L.length]; s += Math.hypot(q[0] - p[0], q[1] - p[1]); } return s; };
export const ccw = L => (area(L) < 0 ? L.slice().reverse() : L);

// Closed centripetal Catmull-Rom through the control points (no cusps or self-loops on a segment).
// A point [x, y, 1] is a sharp corner: the curve leaves it along the chord, so the span between
// two sharp points is a straight line.
const refl = (p, q) => [2 * p[0] - q[0], 2 * p[1] - q[1]];
export function ctrlCurve(ctrl, smooth, per = 16) {
  const n = ctrl.length;
  if (!smooth || n < 3) return ctrl.map(p => [p[0], p[1]]);
  const out = [], d = (a, b) => Math.max(1e-4, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])));
  for (let i = 0; i < n; i++) {
    const p1 = ctrl[i], p2 = ctrl[(i + 1) % n];
    if (p1[2] && p2[2]) { for (let j = 0; j < per; j++) out.push([p1[0] + (p2[0] - p1[0]) * j / per, p1[1] + (p2[1] - p1[1]) * j / per]); continue; }
    const p0 = p1[2] ? refl(p1, p2) : ctrl[(i - 1 + n) % n], p3 = p2[2] ? refl(p2, p1) : ctrl[(i + 2) % n];
    const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
    for (let j = 0; j < per; j++) {
      const t = t1 + (t2 - t1) * j / per, L = (a, b, ta, tb) => [((tb - t) * a[0] + (t - ta) * b[0]) / (tb - ta), ((tb - t) * a[1] + (t - ta) * b[1]) / (tb - ta)];
      const A1 = L(p0, p1, t0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3), B1 = L(A1, A2, t0, t2), B2 = L(A2, A3, t1, t3);
      out.push(L(B1, B2, t1, t2));
    }
  }
  return out;
}

export function resample(poly, N) {
  const n = poly.length, cum = [0];
  for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const L = cum[n], out = []; let j = 0;
  for (let k = 0; k < N; k++) {
    const t = L * k / N; while (j < n - 1 && cum[j + 1] <= t) j++;
    const s = cum[j + 1] - cum[j] || 1, f = (t - cum[j]) / s, a = poly[j], b = poly[(j + 1) % n];
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return out;
}

// Arc-length lookup over a closed polyline: at(u), u in [0,1).
export function lut(pts) {
  const N = pts.length, cum = [0];
  for (let i = 0; i < N; i++) { const a = pts[i], b = pts[(i + 1) % N]; cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const L = cum[N];
  return {
    L,
    at(u) {
      u = ((u % 1) + 1) % 1; const t = u * L; let lo = 0, hi = N;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= t) lo = m; else hi = m; }
      const s = cum[lo + 1] - cum[lo] || 1, f = (t - cum[lo]) / s, a = pts[lo], b = pts[(lo + 1) % N];
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    },
  };
}

// Start the first ring at its point nearest the +x direction from the origin (the vase axis).
function startAtZero(R) {
  let best = 0, bv = Infinity;
  R.forEach((p, i) => { const a = Math.abs(Math.atan2(p[1], p[0])); const v = p[0] > 0 ? a : a + 10; if (v < bv) { bv = v; best = i; } });
  return R.slice(best).concat(R.slice(0, best));
}
// Rotate ring cur so its points line up with prev (least squares over cyclic shifts).
function alignTo(prev, cur) {
  const N = cur.length; let best = 0, bv = Infinity;
  for (let s = 0; s < N; s += 2) { let v = 0; for (let k = 0; k < N; k += 3) { const q = cur[(k + s) % N], p = prev[k]; v += (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2; } if (v < bv) { bv = v; best = s; } }
  for (const s of [best - 1, best + 1]) { const ss = (s + N) % N; let v = 0; for (let k = 0; k < N; k += 3) { const q = cur[(k + ss) % N], p = prev[k]; v += (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2; } if (v < bv) { bv = v; best = ss; } }
  return cur.slice(best).concat(cur.slice(0, best));
}

function slopes(h, v) {
  const K = h.length, d = [], m = new Array(K);
  if (K < 2) return [0];
  for (let k = 0; k < K - 1; k++) d.push((v[k + 1] - v[k]) / (h[k + 1] - h[k]));
  m[0] = d[0]; m[K - 1] = d[K - 2];
  for (let k = 1; k < K - 1; k++) {
    if (d[k - 1] * d[k] <= 0) m[k] = 0;
    else { const a = h[k] - h[k - 1], b = h[k + 1] - h[k], w1 = 2 * b + a, w2 = b + 2 * a; m[k] = (w1 + w2) / (w1 / d[k - 1] + w2 / d[k]); }
  }
  return m;
}

export function segIntersects(L) {
  const n = L.length;
  const cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < n; i++) {
    const a = L[i], b = L[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = L[j], d = L[(j + 1) % n];
      if (Math.max(a[0], b[0]) < Math.min(c[0], d[0]) || Math.max(c[0], d[0]) < Math.min(a[0], b[0]) || Math.max(a[1], b[1]) < Math.min(c[1], d[1]) || Math.max(c[1], d[1]) < Math.min(a[1], b[1])) continue;
      if (cr(a, b, c) * cr(a, b, d) < 0 && cr(c, d, a) * cr(c, d, b) < 0) return true;
    }
  }
  return false;
}

export function sketchShaper(sk) {
  const keys = sk.keys.slice().sort((a, b) => a.h - b.h);
  const rings = [];
  keys.forEach((k, i) => {
    const R = ccw(resample(ctrlCurve(k.pts, sk.smooth), NS));
    rings.push(i ? alignTo(rings[i - 1], R) : startAtZero(R));
  });
  const H = keys.map(k => k.h), K = keys.length;
  const mx = [], my = [];
  for (let i = 0; i < NS; i++) { mx.push(slopes(H, rings.map(r => r[i][0]))); my.push(slopes(H, rings.map(r => r[i][1]))); }
  function ring(t) {
    if (K === 1 || t <= H[0]) return rings[0];
    if (t >= H[K - 1]) return rings[K - 1];
    let k = 0; while (k < K - 2 && t > H[k + 1]) k++;
    const D = H[k + 1] - H[k], s = (t - H[k]) / D, s2 = s * s, s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
    const A = rings[k], B = rings[k + 1];
    return A.map((p, i) => [h00 * p[0] + h10 * D * mx[i][k] + h01 * B[i][0] + h11 * D * mx[i][k + 1], h00 * p[1] + h10 * D * my[i][k] + h01 * B[i][1] + h11 * D * my[i][k + 1]]);
  }
  return {
    keys, rings,
    ring,
    at: t => lut(ring(t)),
    // Heights (fractions) whose blended ring crosses itself, sampled.
    problems() {
      const bad = [];
      keys.forEach((k, i) => { if (segIntersects(resample(rings[i], 120))) bad.push(k.h); });
      for (let j = 1; j < 24; j++) { const t = j / 24; if (segIntersects(resample(ring(t), 120))) bad.push(t); }
      return bad;
    },
  };
}

export function circlePts(r, n = 16) { const o = []; for (let i = 0; i < n; i++) { const a = 2 * Math.PI * i / n; o.push([r * Math.cos(a), r * Math.sin(a)]); } return o; }

// Farthest ray hit from the origin, for turning a drawn curve into r(theta).
function rayR(poly, th) {
  const dx = Math.cos(th), dy = Math.sin(th); let best = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], ex = b[0] - a[0], ey = b[1] - a[1], den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = (a[0] * ey - a[1] * ex) / den, s = (a[0] * dy - a[1] * dx) / den;
    if (t > 0 && s >= 0 && s <= 1) best = Math.max(best, t);
  }
  return best;
}
// Average the curve over n rotations about the vase axis: an n-fold symmetric version of it.
export function symmetrize(ctrl, smooth, n) {
  const poly = ccw(ctrlCurve(ctrl, smooth)), J = n * Math.max(4, Math.ceil(24 / n)), out = [];
  for (let j = 0; j < J; j++) {
    const th = 2 * Math.PI * j / J; let r = 0;
    for (let k = 0; k < n; k++) r += rayR(poly, th + 2 * Math.PI * k / n);
    r /= n; out.push([r * Math.cos(th), r * Math.sin(th)]);
  }
  return out;
}

// Round each corner of a CCW vertex list with radius rc (mm), clamped so arcs never overlap.
// Arc ends are sharp points (straight edges meet them tangentially); arc interiors are smooth.
export function roundPoly(V, rc, arcPts = 4) {
  const n = V.length, out = [];
  for (let k = 0; k < n; k++) {
    const P = V[k], A = V[(k - 1 + n) % n], B = V[(k + 1) % n];
    if (rc <= 0) { out.push([P[0], P[1], 1]); continue; }
    const la = Math.hypot(A[0] - P[0], A[1] - P[1]), lb = Math.hypot(B[0] - P[0], B[1] - P[1]);
    const u = [(A[0] - P[0]) / la, (A[1] - P[1]) / la], v = [(B[0] - P[0]) / lb, (B[1] - P[1]) / lb];
    const phi = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1]))) / 2;
    if (phi > Math.PI / 2 - 1e-3) { out.push([P[0], P[1], 1]); continue; }
    const t = Math.min(rc / Math.tan(phi), 0.48 * Math.min(la, lb)), r = t * Math.tan(phi);
    const bx = u[0] + v[0], by = u[1] + v[1], bl = Math.hypot(bx, by), dist = r / Math.sin(phi);
    const C = [P[0] + bx / bl * dist, P[1] + by / bl * dist], T1 = [P[0] + u[0] * t, P[1] + u[1] * t], T2 = [P[0] + v[0] * t, P[1] + v[1] * t];
    let a1 = Math.atan2(T1[1] - C[1], T1[0] - C[0]), a2 = Math.atan2(T2[1] - C[1], T2[0] - C[0]), da = a2 - a1;
    while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    out.push([T1[0], T1[1], 1]);
    for (let j = 1; j <= arcPts; j++) { const a = a1 + da * j / (arcPts + 1); out.push([C[0] + r * Math.cos(a), C[1] + r * Math.sin(a)]); }
    out.push([T2[0], T2[1], 1]);
  }
  return out;
}

// Shape stamp for the drawing board: circle, regular polygon or star, optionally stretched and rotated.
export function stamp(o) { const { cx = 0, cy = 0 } = o, P = stamp0(o); return cx || cy ? P.map(p => (p[2] ? [Math.round((p[0] + cx) * 100) / 100, Math.round((p[1] + cy) * 100) / 100, 1] : [Math.round((p[0] + cx) * 100) / 100, Math.round((p[1] + cy) * 100) / 100])) : P; }
function stamp0({ kind, n, R, round, inner, stretch, rot }) {
  const a0 = rot * Math.PI / 180;
  let pts;
  if (kind === 'circle') pts = Array.from({ length: 16 }, (_, i) => { const a = a0 + 2 * Math.PI * i / 16; return [R * Math.cos(a), R * Math.sin(a)]; });
  else {
    const V = [], m = kind === 'star' ? 2 * n : n;
    for (let k = 0; k < m; k++) { const a = a0 + 2 * Math.PI * k / m, r = kind === 'star' && k % 2 ? R * inner : R; V.push([r * Math.cos(a), r * Math.sin(a)]); }
    if (stretch !== 1) for (const p of V) p[0] *= stretch;
    pts = roundPoly(V, round);
    return pts.map(p => (p[2] ? [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100, 1] : [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]));
  }
  if (stretch !== 1) for (const p of pts) p[0] *= stretch;
  return pts.map(p => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]);
}
