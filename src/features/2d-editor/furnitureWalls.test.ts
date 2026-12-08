// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/furnitureWalls.test.ts
import assert from "node:assert/strict";
import { Furniture } from "@/lib/schema";
import {
  FURNITURE,
  freeSpot,
  hitsWall,
  overlaps,
  placeSpot,
  resizable,
  resizeFrom,
  turnToward,
  sizeOf,
  sizeRange,
  fitSpot,
  snapToWall,
  turned as turnedBy,
} from "./furniture3d";
import { docToLayout, initialState, reducer } from "./state";
import { emptyDoc, type Doc } from "./types";

// A 6 × 4 m room (1 unit = 1 mm), outer walls 150 mm thick, centred on 0,0
// in 3D, plus a user wall across x = 3000.
const P: Record<string, [number, number]> = {
  a: [0, 0],
  b: [6000, 0],
  c: [6000, 4000],
  d: [0, 4000],
  e: [3000, 0],
  f: [3000, 4000],
};
const doc: Doc = {
  ...emptyDoc,
  scale: { metresPerUnit: 0.001, source: "user" },
  ceilingHeightM: 2.6,
  nodes: Object.entries(P).map(([id, [x, y]]) => ({ id, x, y })),
  walls: [
    ["a", "e", "imported"],
    ["e", "b", "imported"],
    ["b", "c", "imported"],
    ["c", "f", "imported"],
    ["f", "d", "imported"],
    ["d", "a", "imported"],
    ["e", "f", "user"],
  ].map(([from, to, origin], i) => ({
    id: `w${i}`,
    from,
    to,
    thickness: i === 6 ? 100 : 150,
    origin: origin as "imported" | "user",
  })),
};

// Polygon overlap.
const sq = (x: number, y: number, s: number) => [
  { x, y },
  { x: x + s, y },
  { x: x + s, y: y + s },
  { x, y: y + s },
];
assert.equal(overlaps(sq(0, 0, 2), sq(1, 1, 2)), true);
assert.equal(overlaps(sq(0, 0, 1), sq(3, 3, 1)), false);
assert.equal(overlaps(sq(0, 0, 4), sq(1, 1, 1)), true); // one inside the other
assert.equal(overlaps(sq(0, 0, 1), sq(1.01, 0, 1)), false); // side by side

// A desk (1.6 × 0.7 m) in the middle of the west half is clear of walls…
const desk = { type: "desk" as const, turnDeg: 0, x: 1500, y: 2000 };
assert.equal(hitsWall(doc, desk), false);
// …but not straddling the user's wall, or through an outer wall.
assert.equal(hitsWall(doc, { ...desk, x: 3000 }), true);
assert.equal(hitsWall(doc, { ...desk, y: 100 }), true);
// Pushed flush against the partition (its west face is at x = 2950) it still fits.
const half = FURNITURE.desk.w / 2 / 0.001;
assert.equal(hitsWall(doc, { ...desk, x: 2950 - half }), false);
// Turned a quarter near the wall, it would swing into it.
assert.equal(hitsWall(doc, { ...desk, x: 2950 - half, turnDeg: 90 }), false);
assert.equal(
  hitsWall(doc, { ...desk, x: 2950 - 400, y: 150 + 400, turnDeg: 45 }),
  true,
);

// A free spot starting on the wall moves off it, and stays where `ok` allows.
const spot = freeSpot(doc, "sofa", { x: 3000, y: 2000 }, (p) => p.x < 3000)!;
assert.ok(spot);
assert.ok(spot.x < 3000);
assert.equal(hitsWall(doc, { type: "sofa", ...spot }), false);
// No room at all: a double bed in a 0 m wide strip.
assert.equal(
  freeSpot(doc, "double-bed", { x: 1500, y: 2000 }, () => false),
  null,
);

// A desk pushed back-first against the partition can still turn: it's
// nudged off the wall, staying in its own half.
const deep = FURNITURE.desk.d / 2 / 0.001;
const flush = { ...desk, x: 2950 - deep, turnDeg: 90 };
assert.equal(hitsWall(doc, flush), false);
assert.equal(hitsWall(doc, { ...flush, turnDeg: 45 }), true);
const west = (p: { x: number }) => p.x < 3000;
const nudged = fitSpot(doc, { ...flush, turnDeg: 45 }, west)!;
assert.ok(nudged, "turns after a nudge");
assert.ok(nudged.x < flush.x && nudged.x > flush.x - 1000);
assert.equal(hitsWall(doc, { ...flush, ...nudged, turnDeg: 45 }), false);
// Where it already has room, a turn doesn't move it.
assert.deepEqual(fitSpot(doc, { ...desk, turnDeg: 45 }), {
  x: desk.x,
  y: desk.y,
});
// New pieces go where they have room to turn, not flush against a wall.
const placed = placeSpot(doc, "sofa", { x: 2900, y: 2000 }, west)!;
for (const d of [0, 30, 60, 90, 120, 150]) {
  assert.equal(
    hitsWall(doc, {
      type: "sofa",
      ...placed,
      turnDeg: (placed.turnDeg + d) % 360,
    }),
    false,
  );
}

// The reducer won't add or move furniture into a wall…
let s = reducer(initialState, {
  type: "load-layout",
  layout: docToLayout(doc),
});
s = reducer(s, {
  type: "add-furniture",
  id: "f1",
  kind: "desk",
  at: { x: 3000, y: 2000 },
});
assert.equal(s.doc.furniture?.length ?? 0, 0);
assert.ok(s.error);
s = reducer(s, { type: "add-furniture", id: "f1", kind: "desk", at: desk });
assert.equal(s.doc.furniture?.length, 1);
const moved = reducer(s, {
  type: "set-furniture",
  id: "f1",
  change: { x: 3000 },
  live: true,
});
assert.equal(moved, s); // a live drag into a wall just doesn't move
const turned = reducer(s, {
  type: "set-furniture",
  id: "f1",
  change: { turnDeg: 90 },
});
assert.equal(turned.doc.furniture?.[0].turnDeg, 90); // room to turn here
// …but moves that stay clear go through.
s = reducer(s, { type: "set-furniture", id: "f1", change: { x: 1200 } });
assert.equal(s.doc.furniture?.[0].x, 1200);

// The desk's chair sticks out in front of it, and can't go into a wall either:
// a desk facing the partition with only its footprint clear still hits it.
const facing = { ...desk, x: 2950 - deep - 50, turnDeg: 270 };
assert.equal(hitsWall(doc, facing), true);

// Resizing: absent sizes are the usual ones; set ones are kept.
assert.deepEqual(sizeOf({ type: "sofa" }), { w: 2.2, d: 0.9 });
assert.deepEqual(sizeOf({ type: "sofa", w: 1.8 }), { w: 1.8, d: 0.9 });
assert.deepEqual(sizeRange("sofa", "w"), { min: 1.1, max: 4.4 });
assert.equal(sizeRange("plant", "w").min, 0.3);
assert.equal(resizable("plant"), false);
assert.equal(FURNITURE["kids-bed"].name, "Single bed");
// A wider desk in the middle of the west half fits, a much wider one hits
// the partition, and one too wide to fit anywhere nearby is refused.
assert.equal(hitsWall(doc, { ...desk, w: 2.4 }), false);
assert.equal(hitsWall(doc, { ...desk, w: 3.2 }), true);
const wider = fitSpot(doc, { ...desk, x: 2100, w: 2.4 }, west)!;
assert.ok(wider && wider.x < 2100, "nudged off the partition to grow");
assert.equal(fitSpot(doc, { ...desk, w: 3.2, d: 3 }, west), null);

// Sizes are saved with the plan, and plans without them still load.
{
  const base = { id: "f9", type: "sofa", x: 0, y: 0, color: "#8a9a6a" };
  assert.equal(Furniture.parse(base).w, undefined);
  assert.equal(Furniture.parse({ ...base, w: 1.8, d: 0.85 }).w, 1.8);
  assert.equal(Furniture.safeParse({ ...base, w: -1 }).success, false);
}
// The reducer resizes, and won't grow a piece into a wall.
let r = reducer(initialState, {
  type: "load-layout",
  layout: docToLayout(doc),
});
r = reducer(r, { type: "add-furniture", id: "f1", kind: "desk", at: desk });
r = reducer(r, { type: "set-furniture", id: "f1", change: { w: 2.0, d: 0.8 } });
assert.deepEqual(sizeOf(r.doc.furniture![0]), { w: 2.0, d: 0.8 });
const grown = reducer(r, {
  type: "set-furniture",
  id: "f1",
  change: { w: 4 },
  live: true,
});
assert.equal(grown, r);
assert.equal(docToLayout(r.doc).furniture[0].w, 2.0);

// Mid-drag a piece may pass over a wall ("free"), and it stays where it's let go.
const over = reducer(r, {
  type: "set-furniture",
  id: "f1",
  change: { x: 3000 },
  live: true,
  free: true,
});
assert.equal(over.doc.furniture![0].x, 3000);
assert.equal(hitsWall(doc, over.doc.furniture![0]), true);

// Dragging a handle: the opposite one stays put. A 1.6 × 2.0 m bed at 0,0.
const near = (a: { x: number; y: number }, x: number, y: number) =>
  assert.ok(Math.hypot(a.x - x, a.y - y) < 1e-9, `${a.x},${a.y} not ${x},${y}`);
const bed = { type: "double-bed", turnDeg: 0 } as const;
// The +x +z corner out to 1.0, 1.2: both sides grow, the far corner stays at -0.8, -1.0.
const corner = resizeFrom(bed, { x: -0.8, y: -1 }, { x: 1.0, y: 1.2 }, 1, 1)!;
assert.deepEqual([corner.w, corner.d], [1.8, 2.2]);
near(corner.centre, 0.1, 0.1);
// An edge handle changes its side only, wherever the pointer is across.
const edge = resizeFrom(bed, { x: -0.8, y: 0 }, { x: 1.0, y: 5 }, 1, 0)!;
assert.deepEqual([edge.w, edge.d], [1.8, 2.0]);
near(edge.centre, 0.1, 0);
// Turned 90°, the width runs along the floor's y: its +x edge is at 0, 0.8.
const side = { ...bed, turnDeg: 90 };
near(turnedBy(90, 0.8, 0), 0, 0.8);
const anchor = turnedBy(90, -0.8, 0);
const swung = resizeFrom(side, anchor, { x: 3, y: 1.0 }, 1, 0)!;
assert.deepEqual([swung.w, swung.d], [1.8, 2.0]);
near(swung.centre, 0, 0.1);
// Never past half or twice the usual size, even dragged back past the anchor.
const big = resizeFrom(bed, { x: -0.8, y: -1 }, { x: 9, y: 9 }, 1, 1)!;
assert.deepEqual([big.w, big.d], [3.2, 4.0]);
const flipped = resizeFrom(bed, { x: -0.8, y: -1 }, { x: -5, y: -5 }, 1, 1)!;
assert.deepEqual([flipped.w, flipped.d], [0.8, 1.0]);
// Plants come in one size.
assert.equal(
  resizeFrom({ type: "plant", turnDeg: 0 }, anchor, anchor, 1, 1),
  null,
);

// The turning handle: the piece's front (+z) follows the pointer, in 5° steps.
const o = { x: 1, y: 1 };
assert.equal(turnToward(o, { x: 1, y: 3 }), 0);
assert.equal(turnToward(o, { x: -1, y: 1 }), 90);
assert.equal(turnToward(o, { x: 1, y: -2 }), 180);
assert.equal(turnToward(o, { x: 3, y: 1 }), 270);
// Whatever the turn, the handle it gives back points at the pointer.
for (const deg of [0, 35, 90, 200]) {
  const front = turnedBy(deg, 0, 1);
  assert.equal(turnToward(o, { x: 1 + front.x, y: 1 + front.y }), deg);
}

// Snapping to the nearest wall: back flush to its face, front facing away.
// Inner faces: west x = 75, north y = 75, south y = 3925, divider west face x = 2950.
const snap = (type: "sofa" | "wardrobe", x: number, y: number, turnDeg = 0) =>
  snapToWall(doc, { type, turnDeg, x, y });
const sofaBack = (FURNITURE.sofa.d * 1000) / 2;
const snapped = (
  type: "sofa" | "wardrobe",
  got: ReturnType<typeof snapToWall>,
  x: number,
  y: number,
  turnDeg: number,
) => {
  assert.ok(got, `snaps to ${x}, ${y}`);
  assert.ok(
    Math.abs(got.x - x) < 1e-6 && Math.abs(got.y - y) < 1e-6,
    `${got.x}, ${got.y}`,
  );
  assert.equal(got.turnDeg, turnDeg);
  assert.ok(!hitsWall(doc, { type, ...got }));
};
// West wall: front points +x, whatever way it was turned.
snapped("sofa", snap("sofa", 600, 2000, 35), 75 + sofaBack, 2000, 270);
snapped("sofa", snap("sofa", 1500, 300), 1500, 75 + sofaBack, 0);
snapped("sofa", snap("sofa", 1500, 3700), 1500, 3925 - sofaBack, 180);
// The divider, from the left room: front points -x.
snapped("wardrobe", snap("wardrobe", 2600, 2000), 2950 - 300, 2000, 90);
// Pushed into the wall, it's pulled back out flush.
snapped("sofa", snap("sofa", 200, 2000), 75 + sofaBack, 2000, 270);
// More than 30 cm from where its back would touch: left alone.
assert.equal(snap("sofa", 75 + sofaBack + 310, 2000), null);
assert.ok(snap("sofa", 75 + sofaBack + 290, 2000));
// In a corner, against neither wall does it fit where it is: left alone.
assert.equal(snap("wardrobe", 200, 600), null);

// A wall at 45°: the piece turns to face square off it.
const slant: Doc = {
  ...emptyDoc,
  scale: { metresPerUnit: 0.001, source: "user" },
  ceilingHeightM: 2.6,
  nodes: [
    { id: "a", x: 0, y: 0 },
    { id: "b", x: 4000, y: 4000 },
  ],
  walls: [{ id: "w", from: "a", to: "b", thickness: 150, origin: "user" }],
};
const diag = Math.SQRT1_2;
const angled = snapToWall(slant, {
  type: "sofa",
  turnDeg: 0,
  x: 2000 + 600 * diag,
  y: 2000 - 600 * diag,
})!;
assert.equal(angled.turnDeg, 225);
const off = (angled.x - angled.y) * diag;
assert.ok(Math.abs(off - (75 + sofaBack)) < 0.5, `${off}`);
assert.ok(Math.abs(angled.x + angled.y - 4000) < 1e-6);

// A free-standing wall along y = 0 from x = 0 to 2000, faces at y = ±75.
const stub: Doc = {
  ...slant,
  nodes: [
    { id: "a", x: 0, y: 0 },
    { id: "b", x: 2000, y: 0 },
  ],
};
const stubSnap = (x: number, y: number) =>
  snapToWall(stub, { type: "sofa", turnDeg: 0, x, y });
// Its end (only as long as the wall is thick, like a door's jamb) isn't snapped to.
assert.equal(stubSnap(2300, 0), null);
// Nor is a face's line beyond its end, where there's no wall to stand against.
assert.equal(stubSnap(2300, 400), null);
// Over the face, it is.
assert.equal(stubSnap(1900, 400)?.y, 75 + sofaBack);

console.log("furniture walls and sizes ok");
