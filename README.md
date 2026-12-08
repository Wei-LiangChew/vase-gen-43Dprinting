# vase-gen: vase-mode (spiral vase) model generator

Static web app that generates STL models for 3D printing in vase mode, with **1, 2 or 4 walls**.
Pick your printer (Bambu Lab, Prusa, Creality presets or a custom W × D × H build volume); PLA defaults.

- **Run locally:** `node serve.mjs` (Node 18+, no dependencies), then open http://127.0.0.1:8772.
  Options: `--host 0.0.0.0 --port 8080 --dir public`. Any static file server pointed at `public/` works too.
  Opening `public/index.html` straight from disk does **not** work: browsers block ES modules on `file://`.
- **Live:** https://wei-liangchew.github.io/vase-gen-43Dprinting/ (GitHub Pages, deployed by
  `.github/workflows/pages.yml` on every push to `main`).
- **Deploy elsewhere:** `public/` is the whole site. Netlify reads `netlify.toml` (publish dir `public`, no build command);
  for a one-off, drag the `public` folder onto https://app.netlify.com/drop.
- **No build step.** Edit files in `public/` and reload. Three.js r128 is vendored in `public/vendor/` (works offline;
  only the Google Fonts fall back).
- **Test:** `node test/mesh.test.mjs`. It builds analytic and drawn shapes at 1/2/4 walls and checks every mesh is
  watertight and outward-oriented (each directed edge once, reverse present, volume > 0, caps fully triangulated).

## Layout
| file | role |
|---|---|
| `public/js/geometry.js` | `makeModel(P)`: sections at height z, slit topology, watertight mesh, estimates |
| `public/js/sketch.js` | drawn sections: Catmull-Rom curves, arc-length resample, ring alignment, monotone-cubic blend over height, symmetrize |
| `public/js/editor.js` | the section drawing board (points, freehand, sections list, undo) |
| `public/js/cad.js` | dimension-driven CAD sections: segments → lines/arcs → mirror → circular pattern → fillets → outline |
| `public/js/main.js` | sidebar, presets, 3D view, layer view, checks, slicer settings, STL/JSON save |
| `public/js/export.js` | binary STL writer + download |
| `serve.mjs` | zero-dependency static server (from kumiko-cad), `--host --port --dir` |

## How multi-wall vase mode works (design notes)
- Vase mode prints the **outer contour** of each slice as one spiral; holes are discarded. A wall with a hairline
  slit cut in from outside is a single C-shaped contour, so the path runs out along the outer face, into the slit,
  back along the inner face and out: **2 beads**.
- Wall band = `2 × spacing`, where spacing = `lw − lh·(1 − π/4)` (PrusaSlicer/Bambu bead spacing), so the two beads
  overlap like normal adjacent perimeters. The slit (default 0.02 mm) adds only that much to the gap.
- **4 walls:** a second, circumferential slit splits the wall into two bands joined by a solid fold (2 × spacing long)
  next to the radial slit, so the contour goes round twice.
- **Slicer must have "slice gap closing radius" = 0.** The default 0.049 mm closes slits under about 0.1 mm.
- Base: a solid disc `base` mm thick (rounded to whole layers); set *bottom shell layers* to match. Mesh: outer
  surface 0..b, cavity outline as the disc's top face at z=b, slit wall b..H, earcut caps.
- **Drawn sections:** each section's control points become a closed centripetal Catmull-Rom curve, resampled to
  360 points by arc length, made CCW, then cyclically shifted to best match the section below (least squares).
  Each point is blended over height with a monotone cubic (PCHIP), so the blend has no overshoot between sections.
  Profile widths and twist still apply on top, about the origin (the vase axis).
- **Sharp points** are stored as `[x, y, 1]`. A curve span next to a sharp point uses a reflected phantom
  neighbour, so it leaves along the chord, and a span between two sharp points is a straight line. The shape stamp
  (circle/ellipse, polygon, star) builds rounded corners as arcs with sharp ends, so straight edges meet arcs tangentially.
- **CAD sections:** a section can instead be a list of dimensioned segments, drawn like a turtle from a start point
  and heading: *Line* (length, turn first; + = left), *Arc* (radius, sweep; + = left), *To point* (x, y),
  *Polar point* (radius, angle) and *Repeat* (the last k rows, n times in total, for a feature along an edge).
  The path is mirrored (reflected copy reversed and joined, axis through the origin), copied N times round the
  centre, closed with a straight line if it doesn't end at the start, and line-line corners get the fillet radius
  (clamped to 48% of each line). The result is stored as sharp points in `key.pts` next to `key.cad`, so blending and
  the mesh treat it like any drawn section; *Convert to points* keeps the shape (Douglas-Peucker, 0.05 mm). Features
  smaller than about 1 mm are softened by the 360-point resample. Not yet: constraints that update together
  (parallel, tangent, equal).
- **Board editing:** the Line tool snaps to 0.5 mm / 15° (Shift: free); the Arc tool draws an arc tangent to the
  current heading (`tangentArc`). Dragging a CAD vertex rewrites only the two rows meeting there: the next row is
  re-aimed at its old end point and the row after it gets a compensating turn, so every other point stays put.
  Polar points and the pattern/mirror work about the section centre (`cx`, `cy`). Dragging inside a section moves
  it (`moveCad` for CAD); the dashed box's corners scale and its round handle rotates about the centre
  (`transformCad`; free by default, Shift snaps to ×0.05 / 15°).
- **Linked stamps:** a stamped section keeps its parameters in `key.stamp`; stamp edits, moves, resizes and rotations
  regenerate it from them, and hand-editing its points drops the link. *Convert to CAD* (`stampToCad`) turns a
  regular polygon or star into Polar points plus a circular pattern.
- **Sidebar:** every slider has a number box for typed values (shown in the slider's unit, clamped to its range).
- **Moving slit:** slit position u0(z) = base angle + twist·t + wander·sin(2π·cycles·t), as a fraction of the outline.
  Both slit faces use the normal at u0, so they stay parallel and 0.02 mm apart even on a tight corner (otherwise
  they crossed and earcut dropped a triangle). A moving slit drags each row's vertices along the outline, so rows are
  added until the slide is < 1 mm/row (≤ 600 rows); overhang is measured on a fixed outline grid, independent of the slit.
- **Fuzzy slit:** a new pseudo-random slit position every print layer (seeded, within ±spread/2 of the base angle),
  so no seam line forms. The wall can't be one swept surface any more, so the STL is a stack of closed one-layer
  slabs (base disc + one prism per layer, each stopping 1 µm short of the next so no faces coincide). The slicer
  slices each layer through a slab's middle. Large: about `layers × (4n − 4)` triangles. The 3D view shows the
  steady-slit model instead (the slit is invisible at that scale); the layer view and download are the real thing.
- **Cap triangulation:** earcut silently drops exactly collinear vertices (straight edges → T-junctions), so caps are
  triangulated on copies nudged by about 1e-6 mm, oriented once per cap, and checked for n−2 triangles.
- Checks: overhang (outward lean between rows), inner-offset fold-over ("flips") at tight convex curves, self-crossing
  drawn outlines, plate fit, rough filament/time (21 mm³/s, ≤200 mm/s, ≥4 s/layer).

## License
MIT, see [`LICENSE`](LICENSE). Bundles [three.js](https://threejs.org) r128 (`public/vendor/three.min.js`),
© 2010-2021 Three.js Authors, also MIT; its licence header is kept in the file.
