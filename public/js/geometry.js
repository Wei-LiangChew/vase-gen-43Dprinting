// Vase geometry: cross-sections, slit topology for 2/4 walls, watertight mesh, estimates.
// Uses THREE.ShapeUtils (earcut) from the global THREE for cap triangulation.
import { lut, sketchShaper, area, plen } from './sketch.js';
export { plen };

export const RES = [{ M: 110, dz: 1.2, n: 'Draft' }, { M: 170, dz: 0.7, n: 'Normal' }, { M: 260, dz: 0.4, n: 'Fine' }];

function analyticShape(P) {
  const pts = [];
  if (P.shape === 'circle') { for (let i = 0; i < 720; i++) { const a = 2 * Math.PI * i / 720; pts.push([Math.cos(a), Math.sin(a)]); } }
  else if (P.shape === 'poly') {
    const n = P.sides, rc = P.round, R = 1 - rc;
    for (let k = 0; k < n; k++) { const th = 2 * Math.PI * k / n, vx = R * Math.cos(th), vy = R * Math.sin(th); for (let j = 0; j <= 40; j++) { const a = th - Math.PI / n + 2 * Math.PI / n * j / 40; pts.push([vx + rc * Math.cos(a), vy + rc * Math.sin(a)]); } }
  } else { for (let i = 0; i < 1440; i++) { const a = 2 * Math.PI * i / 1440, r = 1 + P.depth * Math.cos(P.petals * a); pts.push([r * Math.cos(a), r * Math.sin(a)]); } }
  for (const p of pts) p[0] *= P.aspect;
  return lut(pts);
}

export function prof(P, t) {
  const v = [P.p0, P.p1, P.p2, P.p3, P.p4]; t = Math.min(1, Math.max(0, t));
  const i = Math.min(3, Math.floor(t * 4)), f = t * 4 - i, g = k => (k < 0 ? 2 * v[0] - v[1] : k > 4 ? 2 * v[4] - v[3] : v[k]);
  const a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2);
  return 0.5 * (2 * b + (-a + c) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (-a + 3 * b - 3 * c + d) * f * f * f);
}

export function makeModel(P) {
  const sketch = P.shape === 'sketch' && P.sketch && P.sketch.keys.length;
  const shaper = sketch ? sketchShaper(P.sketch) : (() => { const S = analyticShape(P); return { at: () => S }; })();
  const unit = sketch ? 1 : P.radius;
  const sp = P.lw - P.lh * (1 - Math.PI / 4);     // slicer bead spacing
  const Tb = 2 * sp;                               // band that holds exactly two beads
  const wallT = P.walls == 1 ? P.lw : P.walls == 2 ? Tb : 2 * Tb + P.slit;
  const baseZ = P.walls == 1 ? 0 : Math.max(P.lh, Math.round(P.base / P.lh) * P.lh);
  const M = RES[P.quality].M;
  // Slit position as a fraction of the outline at height z: fixed angle + linear twist + sinusoidal wander.
  const fuzzy = P.walls > 1 && P.slitMode === 'fuzzy';
  // Fuzzy: a fresh pseudo-random slit position for every print layer, within ±spread/2 of the base angle.
  const layerOf = z => Math.max(0, Math.floor((z - baseZ) / P.lh + 1e-9));
  const fuzzU = i => { const r = Math.sin(i * 12.9898 + (P.slitSeed || 1) * 78.233) * 43758.5453; return ((P.slitPos || 0) + (r - Math.floor(r) - 0.5) * (P.fuzzSpan ?? 360)) / 360; };
  const slitU = z => { if (fuzzy) return fuzzU(layerOf(z)); const t = z / P.height; return ((P.slitPos || 0) + (P.slitTwist || 0) * t + (P.slitWav || 0) * Math.sin(2 * Math.PI * (P.slitWavN || 1) * t)) / 360; };

  function geom(z) {
    const t = z / P.height, S = shaper.at(t), s = unit * prof(P, t) * (1 + P.ripA * Math.sin(2 * Math.PI * P.ripN * t));
    const a = P.twist * Math.PI / 180 * t, c = Math.cos(a), sn = Math.sin(a), h = 1 / 4096;
    const f = u => { const q = S.at(u), x = q[0] * s, y = q[1] * s; return [x * c - y * sn, x * sn + y * c]; };
    return {
      // d: inward offset (mm). nu: take the normal at parameter nu instead of u (used to keep both slit faces parallel).
      at(u, d, nu) { const p = f(u); if (!d) return p; const q = nu == null ? u : nu, p1 = f(q + h), p0 = f(q - h), tx = p1[0] - p0[0], ty = p1[1] - p0[1], l = Math.hypot(tx, ty) || 1; return [p[0] - ty / l * d, p[1] + tx / l * d]; },
      speed(u) { const p1 = f(u + h), p0 = f(u - h); return Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / (2 * h); },
    };
  }

  // Cross-section loop at height z (CCW). path=true gives the predicted bead centreline instead.
  function section(z, path) {
    const g = geom(z), off = path ? sp / 2 : 0;
    if (P.walls == 1) { const L = []; for (let k = 0; k < M; k++) L.push(g.at(k / M, off)); return { loop: L, flips: 0 }; }
    const T = Tb, s = P.slit, u0 = slitU(z), v = g.speed(u0), w = x => x / v, quad = P.walls == 4;
    const ts = u0 + w(s / 2) + w(off), te = u0 + 1 - w(s / 2) - w(off), dI = (quad ? 2 * T + s : T) - off;
    const O = [], I = [];
    // The two slit faces (k = 0 and k = M-1) both use the normal at the slit centre, so they stay parallel.
    for (let k = 0; k < M; k++) { const u = ts + (te - ts) * k / (M - 1), nu = k === 0 || k === M - 1 ? u0 : null; O.push(g.at(u, off, nu)); I.push(g.at(u, dI, nu)); }
    let flips = 0;
    for (let k = 0; k < M - 1; k++) if ((O[k + 1][0] - O[k][0]) * (I[k + 1][0] - I[k][0]) + (O[k + 1][1] - O[k][1]) * (I[k + 1][1] - I[k][1]) < 0) flips++;
    const loop = O.concat(I.reverse());
    if (quad) {
      // Second (circumferential) slit splits the wall into two bands joined by a solid fold two beads long.
      const tb = u0 + 1 - w(s / 2) - w(2 * sp) + w(off), B = [], A = [];
      for (let k = 0; k < M; k++) { const u = ts + (tb - ts) * k / (M - 1), nu = k === 0 ? u0 : null; B.push(g.at(u, T + s + off, nu)); A.push(g.at(u, T - off, nu)); }
      loop.push(...B, ...A.reverse());
    }
    return { loop, flips };
  }

  function build() {
    const R = RES[P.quality], H = P.height, V = [], side = [], capB = [], capT = [];
    let flips = 0, maxOH = -90, capErr = 0;
    const add = (L, z) => { const s = V.length / 3; for (const p of L) V.push(p[0], p[1], z); return s; };
    const strip = (a, b, n) => { for (let i = 0; i < n; i++) { const j = (i + 1) % n; side.push(a + i, a + j, b + j, a + i, b + j, b + i); } };
    const range = (s, n) => Array.from({ length: n }, (_, i) => s + i);
    const ear = (idx, out, up) => {
      const pts = idx.map(i => new THREE.Vector2(V[3 * i], V[3 * i + 1]));
      // earcut drops exactly collinear vertices (straight edges), which would leave T-junctions with the
      // side walls; triangulate on copies nudged by ~1e-6 mm so every vertex is kept, use exact coords after.
      const jit = pts.map((p, i) => new THREE.Vector2(p.x + 1e-6 * Math.sin(i * 12.9898), p.y + 1e-6 * Math.cos(i * 78.233)));
      const tr = THREE.ShapeUtils.triangulateShape(jit, []); let a = 0, sum = 0;
      const crs = tr.map(([x, y, z]) => { const A = jit[x], B = jit[y], C = jit[z]; return (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x); });
      for (const c of crs) { sum += c; a += Math.abs(c) / 2; }
      // earcut winds every triangle the same way: pick the orientation once from the total.
      const flip = (sum < 0) === up;
      for (const [x, y, z] of tr) out.push(idx[x], flip ? idx[z] : idx[y], flip ? idx[y] : idx[z]);
      const want = Math.abs(area(pts.map(p => [p.x, p.y]))); if (Math.abs(a - want) > want * 0.01 + 0.01 || tr.length !== idx.length - 2) capErr++;
    };
    const oh = (lo, hi, n, dz, wrap) => {
      for (let k = 0; k < n; k++) {
        const p = lo[wrap ? (k + 1) % n : Math.min(k + 1, n - 1)], q = lo[wrap ? (k - 1 + n) % n : Math.max(k - 1, 0)];
        const tx = p[0] - q[0], ty = p[1] - q[1], l = Math.hypot(tx, ty) || 1, d = ((hi[k][0] - lo[k][0]) * ty - (hi[k][1] - lo[k][1]) * tx) / l;
        maxOH = Math.max(maxOH, Math.atan2(d, dz) * 180 / Math.PI);
      }
    };
    const b = baseZ;
    let nz = Math.max(8, Math.ceil((H - b) / R.dz));
    // A moving slit drags every vertex of a row along the outline; add rows so each row slides < 1 mm (chord error ~0.04 mm on a 3 mm curve).
    if (P.walls > 1 && !fuzzy && (P.slitTwist || P.slitWav)) {
      const Lp = plen(section(0).loop.slice(0, M)) + plen(section(H).loop.slice(0, M)); let rate = 0;
      for (let i = 0; i < 64; i++) { const z0 = b + (H - b) * i / 64, z1 = b + (H - b) * (i + 1) / 64; rate = Math.max(rate, Math.abs(slitU(z1) - slitU(z0)) / (z1 - z0)); }
      if (rate > 0) nz = Math.min(600, Math.max(nz, Math.ceil((H - b) * rate * Lp / 1.0)));
    }
    // Overhang is measured on a fixed outline grid, independent of where the slit is.
    const outl = z => { const g = geom(z), L = []; for (let k = 0; k < M; k++) L.push(g.at(k / M, 0)); return L; };
    let po = null, pz = 0;
    const ohRow = z => { const o = outl(z); if (po) oh(po, o, M, z - pz, true); po = o; pz = z; };
    let prev, prevS, prevZ, first;
    if (fuzzy) {
      // One closed slab per print layer, each a prism of that layer's slit section. Slabs stop 1 µm short of
      // each other so no faces coincide; the slicer slices each layer through the middle of its slab.
      const e = 0.001, slab = (L, z0, z1) => {
        const n = L.length, lo = add(L, z0), hi = add(L, z1); strip(lo, hi, n);
        const jit = L.map((p, i) => new THREE.Vector2(p[0] + 1e-6 * Math.sin(i * 12.9898), p[1] + 1e-6 * Math.cos(i * 78.233)));
        const tr = THREE.ShapeUtils.triangulateShape(jit, []); let s = 0;
        for (const [x, y, z] of tr) { const A = jit[x], B = jit[y], C = jit[z]; s += (B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x); }
        if (tr.length !== n - 2) capErr++;
        for (const [x, y, z] of tr) { if (s > 0) { capT.push(hi + x, hi + y, hi + z); capB.push(lo + x, lo + z, lo + y); } else { capT.push(hi + x, hi + z, hi + y); capB.push(lo + x, lo + y, lo + z); } }
      };
      slab(section(b / 2).loop.slice(0, M), 0, b - e); ohRow(0); ohRow(b);
      const nL = Math.max(1, Math.round((H - b) / P.lh));
      for (let i = 0; i < nL; i++) {
        const z0 = b + i * P.lh, z1 = i === nL - 1 ? H : z0 + P.lh, S = section((z0 + z1) / 2);
        slab(S.loop, z0 + e, z1 - e); flips += S.flips ? 1 : 0;
        if (i % 4 === 3 || i === nL - 1) ohRow(z1);
      }
    } else if (P.walls == 1) {
      for (let j = 0; j <= nz; j++) {
        const z = H * j / nz, S = section(z), st = add(S.loop, z);
        if (j) strip(prev, st, M); else first = st;
        ohRow(z);
        prev = st; prevS = S; prevZ = z;
      }
      ear(range(first, M), capB, false); ear(range(prev, M), capT, true);
    } else {
      // Solid base disc 0..b, then the slit wall b..H. The disc's top face is the cavity outline at z=b.
      const S0 = section(0), SB = section(b), n = SB.loop.length;
      first = add(S0.loop.slice(0, M), 0); const rb = add(SB.loop, b); strip(first, rb, M);
      const f3 = []; for (let i = M - 1; i < n; i++) f3.push(rb + i); f3.push(rb); ear(f3, capB, true);
      ear(range(first, M), capB, false);
      prev = rb; prevS = SB; prevZ = b; flips += SB.flips ? 1 : 0; ohRow(b);
      for (let j = 1; j <= nz; j++) {
        const z = b + (H - b) * j / nz, S = section(z), st = add(S.loop, z);
        strip(prev, st, n); ohRow(z); flips += S.flips ? 1 : 0;
        prev = st; prevS = S; prevZ = z;
      }
      ear(range(prev, n), capT, true);
    }
    let mx = 1e9, Mx = -1e9, my = 1e9, My = -1e9;
    for (let i = 0; i < V.length; i += 3) { mx = Math.min(mx, V[i]); Mx = Math.max(Mx, V[i]); my = Math.min(my, V[i + 1]); My = Math.max(My, V[i + 1]); }
    return { V: new Float32Array(V), side, capB, capT, flips, maxOH, capErr, bx: [mx, Mx, my, My], tris: (side.length + capB.length + capT.length) / 3 };
  }

  function estimate() {
    const H = P.height, b = baseZ, bead = (P.lw - P.lh) * P.lh + Math.PI * P.lh * P.lh / 4, v = Math.min(200, 21 / bead);
    let len = 0, time = 0, minLen = 1e9; const N = 24;
    for (let i = 0; i < N; i++) {
      const z = b + (H - b) * (i + 0.5) / N, l = plen(section(z, true).loop), layers = (H - b) / P.lh / N;
      len += l * layers; time += Math.max(l / v, 4) * layers; minLen = Math.min(minLen, l);
    }
    const baseA = Math.abs(area(section(0).loop.slice(0, M))), baseV = P.walls == 1 ? baseA * Math.max(0.8, 3 * P.lh) : baseA * b;
    time += baseV / 8 + 120;
    return { g: (len * bead + baseV) * 1.24 / 1000, min: time / 60, slowLayers: minLen / v < 4, v };
  }

  return { P, shaper, sketch: !!sketch, fuzzy, sp, Tb, wallT, baseZ, slitU, geom, section, build, estimate };
}
