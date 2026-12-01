// Run from the repo root:
// npm test -- outline
import assert from "node:assert/strict";
import {
  OVERLAP,
  POINT_ONLY,
  checkPlacement,
  join,
  moveFace,
  shapeOf,
  shapesOf,
  tidy,
  type Rect,
  type Shape,
} from "./outline";

const r = (x0: number, y0: number, x1: number, y1: number): Rect => ({
  x0,
  y0,
  x1,
  y1,
});
const one = (rects: Rect[]): Shape => {
  const s = shapeOf(rects, "user");
  assert.ok(s, "expected one shape");
  return s;
};
const sortRects = (rects: Rect[]) =>
  [...rects].sort((a, b) => a.x0 - b.x0 || a.y0 - b.y0);
const count = (s: Shape) => ({
  corners: s.corners.length,
  reflex: s.corners.filter((c) => c.reflex).length,
  faces: s.faces.length,
  pieces: s.pieces.length,
});

// An I wall: 4 corners, 4 faces, one piece.
{
  const s = one([r(0, 0, 100, 2000)]);
  assert.deepEqual(count(s), { corners: 4, reflex: 0, faces: 4, pieces: 1 });
}

// A T: 6 outer and 2 joining corners. It splits into the bar and the stem.
{
  const s = one([r(0, 0, 1800, 100), r(850, 100, 950, 1500)]);
  assert.deepEqual(count(s), { corners: 8, reflex: 2, faces: 8, pieces: 2 });
  assert.deepEqual(sortRects(s.pieces), [
    r(0, 0, 1800, 100),
    r(850, 100, 950, 1500),
  ]);
  // The same T drawn as a bar and a stem running up through it.
  const t = one([r(0, 0, 1800, 100), r(850, 0, 950, 1500)]);
  assert.deepEqual(sortRects(t.pieces), sortRects(s.pieces));
}

// An L: the longer leg keeps the corner.
{
  const s = one([r(0, 0, 100, 1700), r(100, 1600, 1100, 1700)]);
  assert.deepEqual(count(s), { corners: 6, reflex: 1, faces: 6, pieces: 2 });
  assert.deepEqual(sortRects(s.pieces), [
    r(0, 0, 100, 1700),
    r(100, 1600, 1100, 1700),
  ]);
  // With the foot longer, the foot keeps it.
  const t = one([r(0, 0, 100, 900), r(100, 800, 2000, 900)]);
  assert.deepEqual(sortRects(t.pieces), [
    r(0, 0, 100, 800),
    r(0, 800, 2000, 900),
  ]);
}

// A cross: the longer run stays whole, the other is two stubs.
{
  const s = one([r(0, 700, 1700, 800), r(700, 0, 800, 1600)]);
  assert.equal(count(s).reflex, 4);
  assert.deepEqual(sortRects(s.pieces), [
    r(0, 700, 1700, 800),
    r(700, 0, 800, 700),
    r(700, 800, 800, 1600),
  ]);
}

// A closed room: an outer ring and a hole, 8 corners, 4 walls.
{
  const s = one([
    r(0, 0, 1300, 100),
    r(0, 1200, 1300, 1300),
    r(0, 0, 100, 1300),
    r(1200, 0, 1300, 1300),
  ]);
  assert.equal(s.rings.length, 2);
  assert.deepEqual(count(s), { corners: 8, reflex: 4, faces: 8, pieces: 4 });
  // The top and bottom walls run full width; the sides fit between them.
  assert.deepEqual(sortRects(s.pieces), [
    r(0, 0, 1300, 100),
    r(0, 100, 100, 1200),
    r(0, 1200, 1300, 1300),
    r(1200, 100, 1300, 1200),
  ]);
}

// A wall that steps from thin to thick splits across, at the step.
{
  const s = one([r(0, 0, 1000, 100), r(1000, 0, 2000, 200)]);
  assert.deepEqual(sortRects(s.pieces), [
    r(0, 0, 1000, 100),
    r(1000, 0, 2000, 200),
  ]);
}

// Joining an I into an L: the corner the new piece started from is now on
// the bottom face, so it goes. 4 + 4 corners become 6.
{
  const upright = [r(0, 0, 100, 1700)];
  const foot = [r(100, 1600, 1100, 1700)];
  const l = join("user", upright, foot);
  assert.ok(l);
  assert.equal(l.corners.length, 6);
  assert.ok(!l.corners.some((c) => c.p.x === 100 && c.p.y === 1700));
}

// Two walls end to end in line become one straight wall: 4 corners.
{
  const s = one([r(0, 0, 1000, 100), r(1000, 0, 2500, 100)]);
  assert.deepEqual(count(s), { corners: 4, reflex: 0, faces: 4, pieces: 1 });
}

// Tidy drops repeats and points along a straight line.
assert.deepEqual(
  tidy([
    { x: 0, y: 0 },
    { x: 50, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ]),
  [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ],
);

// Different groups never merge, even touching.
{
  const shapes = shapesOf(
    [
      { rect: r(0, 0, 2000, 200), group: "plan" },
      { rect: r(900, 200, 1000, 1500), group: "user" },
    ],
    ["plan", "user"],
  );
  assert.equal(shapes.length, 2);
  // Where they overlap, the earlier group keeps the material.
  const overlapping = shapesOf(
    [
      { rect: r(0, 0, 2000, 200), group: "plan" },
      { rect: r(900, 100, 1000, 1500), group: "user" },
    ],
    ["plan", "user"],
  );
  const user = overlapping.find((s) => s.group === "user")!;
  assert.deepEqual(user.pieces, [r(900, 200, 1000, 1500)]);
}

// Placement: touching along a face is fine; overlapping and a lone corner
// point are refused.
{
  const wall = one([r(0, 0, 2000, 100)]);
  assert.equal(checkPlacement([r(900, 100, 1000, 1500)], [wall]), null);
  assert.equal(checkPlacement([r(900, 50, 1000, 1500)], [wall]), OVERLAP);
  assert.equal(checkPlacement([r(2000, 100, 2100, 1500)], [wall]), POINT_ONLY);
  assert.equal(checkPlacement([r(0, 500, 100, 1500)], [wall]), null);
}

// Moving a face: the bottom of an I outward makes it longer, inward shorter.
{
  const s = one([r(0, 0, 100, 1000)]);
  const bottom = s.faces.find((f) => f.axis === "y" && f.at === 1000)!;
  const longer = moveFace(s, bottom, 300);
  assert.ok(longer.ok);
  assert.deepEqual(one(longer.rects).pieces, [r(0, 0, 100, 1300)]);
  const shorter = moveFace(s, bottom, -400);
  assert.ok(shorter.ok);
  assert.deepEqual(one(shorter.rects).pieces, [r(0, 0, 100, 600)]);
  assert.equal(moveFace(s, bottom, -1000).ok, false);
  // A side face outward makes it thicker.
  const side = s.faces.find((f) => f.axis === "x" && f.at === 100)!;
  const thicker = moveFace(s, side, 50);
  assert.ok(thicker.ok);
  assert.deepEqual(one(thicker.rects).pieces, [r(0, 0, 150, 1000)]);
}

// Moving the bottom face of an L moves both legs' bottoms together: the foot
// gets thicker and the upright longer.
{
  const s = one([r(0, 0, 100, 1700), r(100, 1600, 1100, 1700)]);
  const bottom = s.faces.find((f) => f.axis === "y" && f.at === 1700)!;
  assert.equal(bottom.from, 0);
  assert.equal(bottom.to, 1100);
  const moved = moveFace(s, bottom, 50);
  assert.ok(moved.ok);
  const after = one(moved.rects);
  assert.equal(after.corners.length, 6);
  assert.ok(after.faces.some((f) => f.axis === "y" && f.at === 1750));
}

console.log("outline ok");
