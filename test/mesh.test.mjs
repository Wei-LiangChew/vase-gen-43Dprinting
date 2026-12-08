// Watertightness + orientation check for every preset-like configuration.
//   node test/mesh.test.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
globalThis.THREE = require('../public/vendor/three.min.js');
const { makeModel } = await import('../public/js/geometry.js');
const { stlBytes } = await import('../public/js/export.js');
const { circlePts, stamp } = await import('../public/js/sketch.js');

const BASE = { slitMode: 'fixed', fuzzSpan: 360, slitSeed: 1, slitTwist: 0, slitWav: 0, slitWavN: 2, shape: 'petal', sides: 6, round: 0.3, petals: 7, depth: 0.06, aspect: 1, height: 120, radius: 38, p0: 0.85, p1: 1.05, p2: 1, p3: 0.78, p4: 0.92, twist: 60, ripA: 0, ripN: 12, walls: 2, lw: 0.45, lh: 0.2, slit: 0.02, slitPos: 0, base: 1, quality: 0 };
const lobes = (r, n, a, k = 30) => Array.from({ length: k }, (_, i) => { const t = 2 * Math.PI * i / k, rr = r * (1 + a * Math.cos(n * t)); return [rr * Math.cos(t), rr * Math.sin(t)]; });
const SK = { smooth: true, keys: [{ h: 0, pts: circlePts(30, 16) }, { h: 0.45, pts: circlePts(42, 16) }, { h: 1, pts: lobes(36, 5, 0.18) }] };
const SQ = { smooth: false, keys: [{ h: 0, pts: [[-30, -30], [30, -30], [30, 30], [-30, 30]] }, { h: 1, pts: circlePts(32, 12) }] };
const L = { smooth: true, keys: [{ h: 0, pts: [[-30, -20], [30, -20], [30, 0], [0, 0], [0, 25], [-30, 25]] }] }; // L-shape: not star-shaped

const HEX = { smooth: true, keys: [{ h: 0, pts: stamp({ kind: 'poly', n: 6, R: 35, round: 3, inner: 0.5, stretch: 1, rot: 0 }) }, { h: 1, pts: stamp({ kind: 'poly', n: 6, R: 35, round: 3, inner: 0.5, stretch: 1, rot: 30 }) }] };
const STAR = { smooth: true, keys: [{ h: 0, pts: stamp({ kind: 'circle', n: 0, R: 30, round: 0, inner: 0.5, stretch: 1.3, rot: 0 }) }, { h: 1, pts: stamp({ kind: 'star', n: 5, R: 40, round: 2, inner: 0.6, stretch: 1, rot: 0 }) }] };
const { compileCad, CAD_TEMPLATES, stampToCad } = await import('../public/js/cad.js');
const cadKey = (h, name, edit = {}) => ({ h, cad: { ...CAD_TEMPLATES[name].cad, ...edit }, pts: compileCad({ ...CAD_TEMPLATES[name].cad, ...edit }).pts });
const GEAR = { smooth: true, keys: [cadKey(0, 'gear'), { h: 1, pts: circlePts(36, 24) }] };
const NOTCH = { smooth: true, keys: [cadKey(0, 'notch', { fillet: 1.5 }), cadKey(1, 'rect', { fillet: 6 })] };
const SC = stampToCad({ kind: 'star', n: 6, R: 35, round: 3, inner: 0.6, stretch: 1, rot: 0, cx: 6, cy: -4 }), STARCAD = { smooth: true, keys: [{ h: 0, cad: SC, pts: compileCad(SC).pts }, { h: 1, pts: circlePts(34, 24) }] };
const DSH = { smooth: true, keys: [cadKey(0, 'dshape')] };
const SHARP = { smooth: true, keys: [{ h: 0, pts: stamp({ kind: 'poly', n: 4, R: 35, round: 0, inner: 0.5, stretch: 1, rot: 45 }) }] };
const cases = [{ shape: 'sketch', sketch: STARCAD, walls: 2, twist: 0 }, { shape: 'sketch', sketch: GEAR, walls: 1, twist: 0 }, { shape: 'sketch', sketch: GEAR, walls: 2, twist: 0 }, { shape: 'sketch', sketch: NOTCH, walls: 2, twist: 20 }, { shape: 'sketch', sketch: DSH, walls: 4, twist: 0 }, { walls: 2, slitMode: 'fuzzy', height: 40 }, { walls: 4, slitMode: 'fuzzy', fuzzSpan: 90, height: 30 }, { shape: 'sketch', sketch: HEX, walls: 2, slitMode: 'fuzzy', height: 30 }, { walls: 2, slitTwist: 360 }, { walls: 4, slitTwist: -180, slitWav: 40, slitWavN: 3 }, { shape: 'sketch', sketch: HEX, walls: 2, slitTwist: 90, slitWav: 20 }, { shape: 'sketch', sketch: HEX, walls: 2, twist: 0 }, { shape: 'sketch', sketch: HEX, walls: 4, twist: 0 }, { shape: 'sketch', sketch: STAR, walls: 2, twist: 0 }, { shape: 'sketch', sketch: STAR, walls: 1, twist: 20 }, { shape: 'sketch', sketch: SHARP, walls: 1, twist: 0 }, { shape: 'sketch', sketch: SHARP, walls: 2, twist: 0 },{}, { walls: 1 }, { walls: 4 }, { shape: 'poly', sides: 8, walls: 4, slitPos: 22.5 }, { shape: 'circle', walls: 2, twist: 0 },
  { shape: 'sketch', sketch: SK, walls: 1 }, { shape: 'sketch', sketch: SK, walls: 2 }, { shape: 'sketch', sketch: SK, walls: 4, twist: 36 },
  { shape: 'sketch', sketch: SQ, walls: 2 }, { shape: 'sketch', sketch: L, walls: 1, twist: 0 }, { shape: 'sketch', sketch: L, walls: 2, twist: 30 }];
let fail = 0;
for (const c of cases) {
  const P = { ...BASE, ...c }, m = makeModel(P), mesh = m.build(), u = stlBytes(mesh), dv = new DataView(u.buffer), n = dv.getUint32(80, true);
  const key = o => dv.getFloat32(o, true) + ',' + dv.getFloat32(o + 4, true) + ',' + dv.getFloat32(o + 8, true);
  const E = new Map(); let vol = 0;
  for (let t = 0; t < n; t++) {
    const o = 84 + 50 * t, k = [key(o + 12), key(o + 24), key(o + 36)], v = [0, 1, 2].map(i => [0, 1, 2].map(j => dv.getFloat32(o + 12 + 12 * i + 4 * j, true)));
    vol += (v[0][0] * (v[1][1] * v[2][2] - v[1][2] * v[2][1]) - v[0][1] * (v[1][0] * v[2][2] - v[1][2] * v[2][0]) + v[0][2] * (v[1][0] * v[2][1] - v[1][1] * v[2][0])) / 6;
    for (let i = 0; i < 3; i++) { const d = k[i] + '>' + k[(i + 1) % 3]; E.set(d, (E.get(d) || 0) + 1); }
  }
  let bad = 0; for (const [d, cnt] of E) { const [a, b] = d.split('>'); if (cnt !== 1 || !E.has(b + '>' + a)) bad++; }
  const ok = bad === 0 && vol > 0 && mesh.capErr === 0;
  if (!ok) fail++;
  console.log(ok ? 'ok  ' : 'FAIL', JSON.stringify({ shape: P.shape, walls: P.walls, twist: P.twist, slit: P.slitMode === 'fuzzy' ? 'fuzzy' : [P.slitTwist, P.slitWav] }), `tris=${n} badEdges=${bad} vol=${vol.toFixed(0)}mm3 capErr=${mesh.capErr} flips=${mesh.flips} overhang=${mesh.maxOH.toFixed(0)}°` + (m.sketch ? ` selfX=${m.shaper.problems().length}` : ''));
}
process.exit(fail ? 1 : 0);
