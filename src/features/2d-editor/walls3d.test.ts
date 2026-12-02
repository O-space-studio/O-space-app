// Run from the repo root:
// npm test -- walls3d
import assert from "node:assert/strict";
import { computeFaces, computeSurfaces } from "./faces";
import { paintSurface, type Op } from "./ops";
import { CATALOGUE } from "./schema";
import { docFromLayout, docToLayout, initialState, reducer } from "./state";
import { emptyDoc, type Doc, type EditorOpening, type Origin } from "./types";
import { canFinish } from "./finishable";
import { buildScene, surfaceAtHit } from "./walls3d";

/** A doc at 1 unit = 1 mm with a 2.7 m ceiling. Walls are [from, to] or [from, to, origin]. */
function doc(
  points: Record<string, readonly [number, number]>,
  walls: [string, string, Origin?][],
  openings: Omit<EditorOpening, "id" | "origin">[] = [],
): Doc {
  return {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
    ceilingHeightM: 2.7,
    nodes: Object.entries(points).map(([id, [x, y]]) => ({ id, x, y })),
    walls: walls.map(([from, to, origin = "user"], i) => ({
      id: `w${i}`,
      from,
      to,
      thickness: 100,
      origin,
    })),
    openings: openings.map((o, i) => ({ ...o, id: `o${i}`, origin: "user" })),
  };
}

const docOf = (op: Op) => (assert.ok(op.ok, !op.ok ? op.error : ""), op.doc);
const face = (d: Doc, facing: string) =>
  computeSurfaces(d, computeFaces(d)).find((s) => s.facing === facing)!;
const rects = (d: Doc) =>
  d.surfaces.flatMap((s) =>
    s.finishes.map((f) => [f.from, f.to, f.bottom, f.top]),
  );
const stone = CATALOGUE.materials.find((m) => m.series === "stone")!.id;
const hue = CATALOGUE.materials.find((m) => m.series === "hue")!.id;

assert.ok(CATALOGUE.materials.length > 0);

// A 3 m wall with a door from 1.0 to 1.9 m.
const withDoor = doc(
  { a: [0, 0], b: [3000, 0] },
  [["a", "b"]],
  [{ wallId: "w0", type: "door", offset: 1000, width: 900 }],
);
const painted = docOf(paintSurface(withDoor, face(withDoor, "south"), stone));
assert.deepEqual(rects(painted), [
  [0, 1, 0, 2.7],
  [1, 1.9, 2.1, 2.7],
  [1.9, 3, 0, 2.7],
]);
assert.equal(painted.surfaces[0].facing, "south");
assert.equal(docToLayout(painted).surfaces.length, 1); // valid as a Layout

// Glass is full height: nothing above it.
const withGlass = doc(
  { a: [0, 0], b: [3000, 0] },
  [["a", "b"]],
  [{ wallId: "w0", type: "window", offset: 1000, width: 900 }],
);
assert.deepEqual(
  rects(docOf(paintSurface(withGlass, face(withGlass, "north"), stone))),
  [
    [0, 1, 0, 2.7],
    [1.9, 3, 0, 2.7],
  ],
);

// Repainting replaces; null removes; the other face is left alone.
const both = docOf(paintSurface(painted, face(painted, "north"), stone));
const repainted = docOf(paintSurface(both, face(both, "south"), hue));
assert.equal(repainted.surfaces.length, 2);
assert.deepEqual(
  repainted.surfaces.map((s) => [s.facing, s.finishes[0].material]),
  [
    ["north", stone],
    ["south", hue],
  ],
);
const removed = docOf(paintSurface(repainted, face(repainted, "south"), null));
assert.deepEqual(
  removed.surfaces.map((s) => s.facing),
  ["north"],
);

// Plan walls can't be finished, and without a height nothing can.
const plan = doc({ a: [0, 0], b: [3000, 0] }, [["a", "b", "imported"]]);
assert.equal(paintSurface(plan, face(plan, "south"), stone).ok, false);
assert.equal(
  paintSurface(
    { ...withDoor, ceilingHeightM: null },
    face(withDoor, "south"),
    stone,
  ).ok,
  false,
);

// 3D: two solid pieces and a lintel from the door head to the ceiling.
const scene = buildScene(withDoor)!;
assert.deepEqual(
  scene.prisms.map((p) => [p.bottom, p.top]),
  [
    [0, 2.7],
    [0, 2.7],
    [2.1, 2.7],
  ],
);
// Centred on the layout: x runs -1.5..1.5, the door from -0.5 to 0.4.
const xs = (i: number) => scene.prisms[i].outline.map((p) => +p.x.toFixed(3));
assert.deepEqual([Math.min(...xs(0)), Math.max(...xs(0))], [-1.5, -0.5]);
assert.deepEqual([Math.min(...xs(2)), Math.max(...xs(2))], [-0.5, 0.4]);
assert.equal(buildScene({ ...withDoor, ceilingHeightM: null }), null);

// The door itself: centred in its gap, as tall as the head, finish passed through.
const [door] = scene.doors;
assert.equal(scene.doors.length, 1);
assert.deepEqual(
  [...door.base, door.width, door.height, door.thickness].map(
    (v) => +v.toFixed(3) || 0,
  ),
  [-0.05, 0, 0, 0.9, 2.1, 0.1],
);
assert.equal(door.finish, undefined);
assert.deepEqual(scene.size, [3, 0]);
assert.equal(buildScene(withGlass)!.doors.length, 0);

// Door finish: set, saved with the layout, and undone in one step.
const editing = { ...initialState, phase: "edit" as const, doc: withDoor };
const oak = reducer(editing, {
  type: "set-door-finish",
  id: "o0",
  material: hue,
});
assert.equal(buildScene(oak.doc)!.doors[0].finish, hue);
assert.equal(docToLayout(oak.doc).openings[0].finish, hue);
assert.equal(reducer(oak, { type: "undo" }).doc.openings[0].finish, undefined);
const dressed = reducer(
  reducer(oak, {
    type: "set-floor",
    floor: { color: "#dcc9a6", pattern: "plank" },
  }),
  { type: "set-wall-paint", color: "#f3f1ec" },
).doc;
const reloaded = docFromLayout(docToLayout(dressed));
assert.deepEqual(
  [reloaded.floor, reloaded.wallPaint],
  [{ color: "#dcc9a6", pattern: "plank" }, "#f3f1ec"],
);

// Windows light the scene: the user's glass is full height, plan windows
// run from the sill to the door head. The 3 m wall is centred, door at 1.0..1.9.
const pane = buildScene(withGlass)!.windows;
assert.equal(pane.length, 1);
assert.deepEqual(
  [pane[0].centre.map((v) => +v.toFixed(3)), pane[0].normal.map(Math.abs)],
  [
    [-0.05, 1.35, 0],
    [0, 0, 1],
  ],
);
assert.deepEqual(
  [pane[0].width, pane[0].height, pane[0].depth].map((v) => +v.toFixed(3)),
  [0.9, 2.7, 0.05],
);
const planWindow = doc({ a: [0, 0], b: [3000, 0] }, [["a", "b", "imported"]]);
planWindow.openings = [
  {
    id: "o0",
    wallId: "w0",
    type: "window",
    offset: 1000,
    width: 900,
    origin: "imported",
  },
];
const sill = buildScene(planWindow, true)!.windows[0];
assert.deepEqual([sill.centre[1], +sill.height.toFixed(3)], [1.5, 1.2]); // kept when lowered
assert.equal(buildScene(withDoor)!.windows.length, 0);

// Lowering the plan's walls halves them and drops what was above half height;
// the user's walls stay full height.
const mixed = doc(
  { a: [0, 0], b: [3000, 0], c: [0, 2000], d: [3000, 2000] },
  [
    ["a", "b", "imported"],
    ["c", "d"],
  ],
  [{ wallId: "w0", type: "door", offset: 1000, width: 900 }],
);
const tops = (low: boolean) =>
  buildScene(mixed, low)!.prisms.map((p) => [p.origin, p.top]);
assert.deepEqual(tops(false), [
  ["imported", 2.7],
  ["imported", 2.7],
  ["imported", 2.7],
  ["user", 2.7],
]);
assert.deepEqual(tops(true), [
  ["imported", 1.35],
  ["imported", 1.35],
  ["user", 2.7],
]);

// An L corner cut by a door keeps its mitred outer corner at (1050, -50).
const L = doc(
  { a: [0, 0], b: [1000, 0], c: [1000, 1000] },
  [
    ["a", "b"],
    ["b", "c"],
  ],
  [{ wallId: "w0", type: "door", offset: 200, width: 300 }],
);
const hasCorner = (outline: { x: number; y: number }[]) =>
  outline.some(
    (p) => Math.abs(p.x - 0.55) < 1e-9 && Math.abs(p.y - -0.55) < 1e-9,
  );
assert.ok(hasCorner(buildScene(L)!.prisms[1].outline)); // at w0's `to` end
// …and at the `from` end of a wall cut near its start.
const L2 = { ...L, openings: [{ ...L.openings[0], wallId: "w1" }] };
assert.ok(hasCorner(buildScene(L2)!.prisms[1].outline));

// Finishes face out of their face: the winding's normal points the way it looks.
const normal = (q: [number, number, number][]) => {
  const [p0, p1, p2] = q;
  const a = p1.map((v, i) => v - p0[i]);
  const b = p2.map((v, i) => v - p0[i]);
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ].map((v) => Math.sign(Math.round(v * 1e9)));
};
const quads = buildScene(both)!.finishes;
assert.equal(quads.length, 6);
const facingOut = new Set(quads.map((q) => normal(q.positions).join()));
assert.deepEqual(facingOut, new Set(["0,0,1", "0,0,-1"])); // south, north
const box = doc({ a: [0, 0], b: [0, 2000] }, [["a", "b"]]);
const east = docOf(paintSurface(box, face(box, "east"), stone));
assert.deepEqual(normal(buildScene(east)!.finishes[0].positions), [1, 0, 0]);
const west = docOf(paintSurface(box, face(box, "west"), stone));
assert.deepEqual(normal(buildScene(west)!.finishes[0].positions), [-1, 0, 0]);

// Clicking a face finds it: the south face of the 3 m wall is at z = 0.05.
const hit = surfaceAtHit(withDoor, [-1, 1, 0.05], [0, 0, 1])!;
assert.equal(hit.facing, "south");
assert.ok(canFinish(withDoor, hit));
assert.equal(surfaceAtHit(withDoor, [-1, 2.7, 0], [0, 1, 0]), null); // the top
assert.equal(surfaceAtHit(withDoor, [-1, 1, 0.5], [0, 0, 1]), null); // in the air
// A lone plan wall with no home around it faces outdoors on both sides.
assert.ok(!canFinish(plan, surfaceAtHit(plan, [-1, 1, -0.05], [0, 0, -1])!));

// Scenes are reused while the geometry is the same, and rebuilt when it changes.
const built = buildScene(withDoor);
assert.equal(buildScene(withDoor), built);
assert.equal(buildScene({ ...withDoor, furniture: [] }), built);
assert.notEqual(buildScene({ ...withDoor, walls: [...withDoor.walls] }), built);
assert.notEqual(buildScene(withDoor, true), built);

console.log("walls3d ok");
