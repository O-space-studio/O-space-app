// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/layoutTemplates.test.ts
import assert from "node:assert/strict";
import sample from "@/lib/schema/samples/layout-2room-flexi.json";
import { Layout } from "@/lib/schema";
import { pieceCorners } from "./furniture3d";
import {
  AREA_ID,
  AREA_SIDE,
  LAYOUTS,
  fitSpace,
  fits,
  outlineOf,
  slotsFor,
  spaceBox,
  spaceLabel,
  spacePieces,
  spaceSize,
} from "./layoutTemplates";
import { docOutlines } from "./outlineDoc";
import { detectRooms, roomAtPoint } from "./rooms";
import { initialState, reducer } from "./state";
import default2 from "./templates/default-2room.json";
import default3 from "./templates/default-3room.json";
import default4 from "./templates/default-4room.json";
import default5 from "./templates/default-5room.json";
import white3 from "./templates/white-3room.json";
import white4 from "./templates/white-4room.json";
import { toFloor } from "./walls3d";

const doc = reducer(initialState, {
  type: "load-layout",
  layout: Layout.parse(sample),
}).doc;
const at = { x: 380, y: 550 };
const m0 = doc.scale!.metresPerUnit;

// A layout's space holds its pieces' outline, with room in front for a
// chair and a way past: two desks need a real study, not a corridor.
for (const layout of LAYOUTS) {
  const o = outlineOf(slotsFor(layout));
  const { w, d } = spaceSize(layout.id);
  assert.equal(w, o.w);
  assert.ok(d >= o.d + 0.9);
}
assert.ok(Math.abs(spaceSize("two-desks").d - 2.4) < 1e-9);
assert.deepEqual(spaceSize(AREA_ID), { w: AREA_SIDE, d: AREA_SIDE });

// Its box is that size, and swaps sides when turned a quarter.
for (const turn of [0, 90]) {
  const { w, d } = spaceSize("desk-shelf");
  const corners = pieceCorners(
    doc,
    spaceBox({ layout: "desk-shelf", ...at, turn }),
  )!.map((q) => toFloor(doc, q)!);
  const span = (k: "x" | "y") =>
    Math.max(...corners.map((c) => c[k])) -
    Math.min(...corners.map((c) => c[k]));
  const [sx, sy] = turn === 0 ? [w, d] : [d, w];
  assert.ok(Math.abs(span("x") - sx) < 1e-6 && Math.abs(span("y") - sy) < 1e-6);
}

// Suggested pieces stay inside their space, however it's turned, and an
// area suggests none.
for (const turn of [0, 90, 180, 270]) {
  for (const layout of LAYOUTS) {
    const space = { layout: layout.id, ...at, turn };
    const inner = pieceCorners(doc, spaceBox(space))!.map((q) =>
      toFloor(doc, q)!,
    );
    const lo = (k: "x" | "y") => Math.min(...inner.map((c) => c[k])) - 1e-6;
    const hi = (k: "x" | "y") => Math.max(...inner.map((c) => c[k])) + 1e-6;
    for (const p of spacePieces(doc, space)!) {
      for (const q of pieceCorners(doc, p)!) {
        const f = toFloor(doc, q)!;
        assert.ok(
          f.x >= lo("x") && f.x <= hi("x") && f.y >= lo("y") && f.y <= hi("y"),
        );
      }
    }
  }
}
assert.equal(spacePieces(doc, { layout: AREA_ID, ...at, turn: 0 }), null);

// In a closed square room: a space dropped across a wall is pushed off it
// to its middle's side, one near a wall snaps flush against it, one out in
// the open stays, and one outside the home can't go there.
{
  const corners = [
    [0, 0],
    [0, 1000],
    [1000, 1000],
    [1000, 0],
  ];
  const nodes = corners.map(([x, y], i) => ({ id: `n${i}`, x, y }));
  const walls = nodes.map((n, i) => ({
    id: `w${i}`,
    from: n.id,
    to: nodes[(i + 1) % 4].id,
    thickness: 10,
    origin: "user" as const,
  }));
  const walled = { ...doc, nodes, walls, openings: [] };
  const m = walled.scale!.metresPerUnit;
  const half = spaceSize("two-desks").w / 2 / m;
  const space = { layout: "two-desks", turn: 0 };
  const face = (x: number) => fitSpace(walled, space, { x, y: 500 })!.x - half;
  assert.ok(Math.abs(face(half) - 5) < 1e-6); // crossing: pushed out
  assert.ok(Math.abs(face(5 + half + 0.05 / m) - 5) < 1e-6); // 5 cm off: snaps
  const far = 5 + half + 0.5 / m;
  assert.equal(fitSpace(walled, space, { x: far, y: 500 })!.x, far);
  assert.equal(fitSpace(walled, space, { x: -200, y: 500 }), null);
}

// A room just 8 units (16 cm) wider than the space, so both side walls are
// within the snap: it goes flush to whichever is nearer.
{
  const half = spaceSize("two-desks").w / 2 / m0;
  const x1 = 5 + 2 * half + 8;
  const nodes = [
    [0, 0],
    [0, 1000],
    [x1 + 5, 1000],
    [x1 + 5, 0],
  ].map(([x, y], i) => ({ id: `n${i}`, x, y }));
  const walls = nodes.map((n, i) => ({
    id: `w${i}`,
    from: n.id,
    to: nodes[(i + 1) % 4].id,
    thickness: 10,
    origin: "user" as const,
  }));
  const narrow = { ...doc, nodes, walls, openings: [] };
  const space = { layout: "two-desks", turn: 0 };
  // 3 units off the left wall: flush left. 3 off the right: flush right.
  assert.equal(
    fitSpace(narrow, space, { x: 5 + 3 + half, y: 500 })!.x,
    5 + half,
  );
  assert.equal(
    fitSpace(narrow, space, { x: x1 - 3 - half, y: 500 })!.x,
    x1 - half,
  );
}

const tried: Record<string, number> = {};
let shelter = 0;
// Every room corner of every flat template: a space dropped by it, just off
// the walls or a little into them, wherever it fits flush there (no wall in
// the way, its middle in a room), ends flush against a wall on both axes,
// moved no more than the snap. Snapping goes by the walls as drawn, so
// joints and stubs, like the one above the white 4-room's shelter, don't
// hold it off. Only where the opposite wall is nearer does it go there.
for (const [name, plan] of Object.entries({
  default2,
  default3,
  default4,
  default5,
  white3,
  white4,
})) {
  const flat = reducer(initialState, {
    type: "load-layout",
    layout: Layout.parse(plan),
  }).doc;
  const mm = flat.scale!.metresPerUnit;
  const rooms = detectRooms(flat)!;
  const faces = docOutlines(flat).flatMap((sh) => sh.faces);
  const ends = (f: (typeof faces)[number]) => [f.from, f.to];
  type B = { x0: number; x1: number; y0: number; y1: number };
  const across = (b: B, k: "x" | "y") =>
    k === "x" ? ([b.y0, b.y1] as const) : ([b.x0, b.x1] as const);
  const beside = (f: (typeof faces)[number], b: B) => {
    const [lo, hi] = across(b, f.axis);
    return f.to > lo + 1e-6 && f.from < hi - 1e-6;
  };
  /** A wall face lies along the box's low or high side on axis `k`. */
  const flushOn = (b: B, k: "x" | "y") =>
    faces.some(
      (f) =>
        f.axis === k &&
        beside(f, b) &&
        ((f.out[k] > 0 && Math.abs(f.at - b[`${k}0`]) < 1e-6) ||
          (f.out[k] < 0 && Math.abs(f.at - b[`${k}1`]) < 1e-6)),
    );
  let flush = 0;
  for (const fx of faces.filter((f) => f.axis === "x")) {
    for (const fy of faces.filter((f) => f.axis === "y")) {
      // A room corner: the faces meet at one end each, both running away
      // from it on the room's side of the other.
      const c = { x: fx.at, y: fy.at };
      if (!ends(fx).includes(c.y) || !ends(fy).includes(c.x)) continue;
      const sx = fx.out.x;
      const sy = fy.out.y;
      if (fx.from + fx.to - 2 * c.y < 0 !== sy < 0) continue;
      if (fy.from + fy.to - 2 * c.x < 0 !== sx < 0) continue;
      for (const { id } of LAYOUTS) {
        for (const turn of [0, 90]) {
          const { w, d } = spaceSize(id);
          const [hx, hy] =
            turn % 180 === 0
              ? [w / 2 / mm, d / 2 / mm]
              : [d / 2 / mm, w / 2 / mm];
          const want = { x: c.x + sx * hx, y: c.y + sy * hy };
          const box = (p: { x: number; y: number }) => ({
            x0: p.x - hx,
            x1: p.x + hx,
            y0: p.y - hy,
            y1: p.y + hy,
          });
          // Does it fit flush there? No face cuts through it, middle in a room.
          const b = box(want);
          const cut = faces.some(
            (f) =>
              beside(f, b) &&
              f.at > b[`${f.axis}0`] + 1e-6 &&
              f.at < b[`${f.axis}1`] - 1e-6,
          );
          if (cut || roomAtPoint(flat, rooms, want) < 0) continue;
          for (const ox of [-0.08, 0, 0.08]) {
            for (const oy of [-0.08, 0, 0.08]) {
              const at = {
                x: want.x + (sx * ox) / mm,
                y: want.y + (sy * oy) / mm,
              };
              const p = fitSpace(flat, { layout: id, turn }, at);
              const where = `${name}: ${id} ${turn} by ${c.x},${c.y} from ${ox},${oy}`;
              assert.ok(p, `${where} refused`);
              const moved = (k: "x" | "y") => Math.abs(p[k] - at[k]) * mm;
              assert.ok(
                moved("x") <= 0.1 + 1e-6 && moved("y") <= 0.1 + 1e-6,
                where,
              );
              assert.ok(flushOn(box(p), "x") && flushOn(box(p), "y"), where);
              flush++;
              // Above the white 4-room's household shelter, where the outer
              // wall changes thickness: every drop ends in the corner.
              if (name === "white4" && c.x === 1313.5 && c.y === 568.5) {
                assert.ok(
                  Math.hypot(p.x - want.x, p.y - want.y) * mm < 1e-3,
                  `${where} not in the corner`,
                );
                shelter++;
              }
            }
          }
        }
      }
    }
  }
  tried[name] = flush;
}
// Some flats' rooms are too small for any space flush in a corner; the
// white 4-room's living room has several such corners, the shelter's among
// them.
assert.ok(tried.white4 > 0 && shelter > 0);

// Names, sizes and what each fits read plainly.
assert.equal(spaceLabel("desk-shelf"), "Work area · 2.7 × 2.4 m");
assert.equal(spaceLabel(AREA_ID), "New space · 2.0 × 2.0 m");
assert.equal(
  fits(LAYOUTS.find((l) => l.id === "desk-shelf")!),
  "a desk and a bookshelf",
);
assert.equal(
  fits(LAYOUTS.find((l) => l.id === "two-armchairs")!),
  "2 armchairs and a floor lamp",
);

console.log("layout templates ok");
