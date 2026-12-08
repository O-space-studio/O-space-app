// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/finishable.test.ts
import assert from "node:assert/strict";
import { computeFaces, computeSurfaces, surfaceSnapshot } from "./faces";
import { canFinish } from "./finishable";
import { paintSurface } from "./ops";
import { drawWall } from "./outlineDoc";
import { claddingPanels, fillSpan } from "./panels";
import { CATALOGUE } from "./schema";
import { emptyDoc, type Doc } from "./types";
import { buildScene } from "./walls3d";

// A 6 × 4 m flat (1 unit = 1 mm) from the plan, with a user wall across it.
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
    thickness: 150,
    origin: origin as "imported" | "user",
  })),
};
const surfaces = computeSurfaces(doc, computeFaces(doc));
const plan = surfaces.filter((s) =>
  s.parts.some((p) => p.wall.origin === "imported"),
);
const find = (facing: string, at: number) =>
  plan.find((s) => s.facing === facing && Math.abs(s.at - at) < 1)!;

// The plan's walls take a finish on the inside, not the outside.
assert.equal(canFinish(doc, find("south", 75)), true); // north wall, inside
assert.equal(canFinish(doc, find("north", -75)), false); // north wall, outside
assert.equal(canFinish(doc, find("west", 5925)), true); // east wall, inside
assert.equal(canFinish(doc, find("east", 6075)), false); // east wall, outside
// The user's wall, both sides.
const drawn = surfaces.filter((s) =>
  s.parts.every((p) => p.wall.origin === "user"),
);
assert.equal(drawn.length, 2);
assert.ok(drawn.every((s) => canFinish(doc, s)));

// Painting a plan wall's inside works; its outside is refused.
const stone = CATALOGUE.materials[0].id;
const inside = paintSurface(doc, find("south", 75), stone);
assert.ok(inside.ok);
assert.equal(paintSurface(doc, find("north", -75), stone).ok, false);

// Lowering the plan's walls cuts their finishes down with them.
const painted = inside.ok ? inside.doc : doc;
const tops = (low: boolean) =>
  buildScene(painted, low)!.finishes.map((q) =>
    Math.max(...q.positions.map((p) => p[1])),
  );
assert.ok(Math.max(...tops(false)) > 2.5);
assert.ok(Math.max(...tops(true)) <= 1.3 + 0.001);

// Finishes on the plan's walls need cladding: the core panels an ö.Wall the
// same length would use. The user's wall needs none.
const northInside = find("south", 75);
const lengthMm = Math.round(northInside.to - northInside.from);
assert.deepEqual(claddingPanels(painted), fillSpan(lengthMm).panels);
const userOnly = paintSurface(doc, drawn[0], stone);
assert.ok(userOnly.ok);
assert.deepEqual(claddingPanels(userOnly.ok ? userOnly.doc : doc), {});
// A door in the plan wall isn't clad, nor the strip above it.
const withDoor: Doc = {
  ...doc,
  openings: [
    {
      id: "o1",
      wallId: "w0",
      type: "door",
      offset: 1000,
      width: 900,
      origin: "imported",
    },
  ],
};
const doorFace = computeSurfaces(withDoor, computeFaces(withDoor)).find(
  (s) => s.facing === "south" && Math.abs(s.at - 75) < 1 && s.from < 1000,
)!;
const doored = paintSurface(withDoor, doorFace, stone);
assert.ok(doored.ok);
const cladMm = Object.entries(
  claddingPanels(doored.ok ? doored.doc : doc),
).reduce((sum, [w, n]) => sum + Number(w) * n, 0);
assert.ok(cladMm <= doorFace.to - doorFace.from - 900 + 1);
assert.ok(cladMm > doorFace.to - doorFace.from - 900 - 300);

// A plan window is finished below its sill and above its head, and neither
// strip is clad. A user's glass panel is full height, so it gets no strips.
const windowed = (origin: "imported" | "user") => {
  const withWindow: Doc = {
    ...withDoor,
    openings: [{ ...withDoor.openings[0], type: "window", origin }],
  };
  const done = paintSurface(withWindow, doorFace, stone);
  assert.ok(done.ok);
  return done.ok ? done.doc : withWindow;
};
const strips = (d: Doc) =>
  d.surfaces[0].finishes
    .filter((f) => Math.abs(f.to - f.from - 0.9) < 0.001)
    .map((f) => [f.bottom, f.top]);
assert.deepEqual(strips(windowed("imported")), [
  [0, 0.9],
  [2.1, 2.6],
]);
assert.deepEqual(strips(windowed("user")), []);
assert.deepEqual(
  claddingPanels(windowed("imported")),
  claddingPanels(windowed("user")),
);

// A wall butting into a plan wall partway along, with no node there, ends the
// face either side of it, as a node does.
const bar: Doc = {
  ...emptyDoc,
  scale: { metresPerUnit: 0.001, source: "user" },
  ceilingHeightM: 2.6,
  nodes: [
    { id: "a", x: 0, y: 0 },
    { id: "b", x: 6000, y: 0 },
  ],
  walls: [{ id: "w0", from: "a", to: "b", thickness: 150, origin: "imported" }],
};
const eastWest = (d: Doc) =>
  computeSurfaces(d, computeFaces(d))
    .filter((s) => s.runs === "east-west")
    .map((s) => [s.facing, s.from, s.to]);
// An ö.Wall drawn out from the plan wall's face.
const drawnInto = drawWall(bar, "user", {
  x0: 3000,
  y0: 75,
  x1: 3075,
  y1: 2475,
});
assert.ok(drawnInto.ok);
const tee = drawnInto.ok ? drawnInto.doc : bar;
assert.deepEqual(eastWest(tee), [
  ["north", 0, 6000], // the far side is still one face
  ["south", 0, 3000],
  ["south", 3075, 6000],
  ["south", 3000, 3075], // the ö.Wall's far end, standing in the room
]);
// A plan T the plan left unsplit: the stem ends on the bar's centreline.
const stem = (d: Doc, from: string): Doc => ({
  ...d,
  nodes: [
    ...d.nodes,
    { id: "c", x: 3000, y: 0 },
    { id: "f", x: 3000, y: 3000 },
  ],
  walls: [
    ...d.walls,
    { id: "w9", from, to: "f", thickness: 150, origin: "imported" },
  ],
});
assert.deepEqual(eastWest(stem(bar, "c")), [
  ["north", 0, 6000],
  ["south", 0, 2925],
  ["south", 3075, 6000],
  ["south", 2925, 3075], // the stem's far end
]);
// Split at a node, it comes out the same.
const split: Doc = {
  ...bar,
  walls: [
    { id: "w0", from: "a", to: "c", thickness: 150, origin: "imported" },
    { id: "w1", from: "c", to: "b", thickness: 150, origin: "imported" },
  ],
};
assert.deepEqual(eastWest(stem(split, "c")), eastWest(stem(bar, "c")));
// A wall crossing the run right where two of its walls meet, from its own
// node on the far face: without the cut, the two faces would join across it.
const across = stem(
  { ...split, nodes: [...split.nodes, { id: "g", x: 3000, y: -75 }] },
  "g",
);
assert.deepEqual(eastWest(across), [
  ["north", 0, 6000],
  ["south", 0, 2925],
  ["south", 3075, 6000],
  ["south", 2925, 3075], // the far end of the wall across
]);
// Each piece holds only its own openings.
const teeWindow: Doc = {
  ...tee,
  openings: [
    {
      id: "o1",
      wallId: "w0",
      type: "window",
      offset: 4000,
      width: 1000,
      origin: "imported",
    },
  ],
};
const pieces = computeSurfaces(teeWindow, computeFaces(teeWindow)).filter(
  (s) => s.facing === "south",
);
assert.deepEqual(surfaceSnapshot(teeWindow, pieces[0])!.openings, []);
assert.deepEqual(surfaceSnapshot(teeWindow, pieces[1])!.openings, [
  { id: "o1", from: 0.925, to: 1.925 },
]);
// In the flat, painting the plan wall on one side of an ö.Wall leaves the
// other side bare.
const room = drawWall(doc, "user", { x0: 1500, y0: 75, x1: 1575, y1: 2000 });
assert.ok(room.ok);
const roomDoc = room.ok ? room.doc : doc;
const sides = computeSurfaces(roomDoc, computeFaces(roomDoc)).filter(
  (s) => s.facing === "south" && Math.abs(s.at - 75) < 1,
);
assert.equal(sides.length, 3); // either side of the ö.Wall, and past the user wall
const west = paintSurface(roomDoc, sides[0], stone);
assert.ok(west.ok);
const westDoc = west.ok ? west.doc : roomDoc;
assert.equal(westDoc.surfaces.length, 1);
assert.equal(westDoc.surfaces[0].to, sides[0].to);
assert.ok(westDoc.surfaces[0].to <= 1500 + 0.01);

console.log("finishable ok");
