// Run from the repo root:
// npm test -- look
import assert from "node:assert/strict";
import { LOOKS } from "@/lib/looks";
import { computeFaces, computeSurfaces } from "./faces";
import { applyLook, finishedLookFaces, surfaceSig } from "./ops";
import { detectRooms, roomInFront } from "./rooms";
import { initialState, reducer } from "./state";
import { emptyDoc, type Doc, type Origin } from "./types";

/** A doc at 1 unit = 1 mm with a 2.7 m ceiling. Walls are [from, to, origin]. */
function doc(
  points: Record<string, readonly [number, number]>,
  walls: [string, string, Origin?][],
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
  };
}

const look = LOOKS[0];
/** Each painted face as "facing length-in-metres material". */
const finishes = (d: Doc) =>
  d.surfaces
    .map((s) => `${s.facing} ${s.to - s.from} ${s.finishes[0].material}`)
    .sort();

// Two separate walls drawn by the user, 4 m and 1.5 m long, plus a 0.6 m stub.
const drawn = doc(
  {
    a: [0, 0],
    b: [4000, 0],
    c: [0, 3000],
    d: [1500, 3000],
    e: [0, 6000],
    f: [600, 6000],
  },
  [
    ["a", "b"],
    ["c", "d"],
    ["e", "f"],
  ],
);
const op = applyLook(drawn, look);
assert.ok(op.ok, !op.ok ? op.error : "");
const faces = finishes(op.doc);
assert.equal(faces.length, 12); // both sides and both ends of every wall
// The highlight goes on both faces of the longest wall, the main finish elsewhere.
assert.equal(faces.filter((f) => f.endsWith(look.highlight)).length, 2);
assert.ok(
  faces.some((f) => f.includes(" 4000 ") && f.endsWith(look.highlight)),
);
// The accent goes on both faces of the shortest wall of at least 1 m: the
// 1.5 m wall, not the stub.
assert.equal(faces.filter((f) => f.endsWith(look.accent)).length, 2);
assert.ok(faces.some((f) => f.includes(" 1500 ") && f.endsWith(look.accent)));
assert.ok(
  faces.filter((f) => f.includes(" 600 ")).every((f) => f.endsWith(look.main)),
);

// A door in an O.space wall takes the main finish; one in the flat's wall doesn't.
const withDoors = applyLook(
  {
    ...drawn,
    nodes: [
      ...drawn.nodes,
      { id: "g", x: 0, y: 8000 },
      { id: "h", x: 3000, y: 8000 },
    ],
    walls: [
      ...drawn.walls,
      { id: "flat", from: "g", to: "h", thickness: 100, origin: "imported" },
    ],
    openings: [
      {
        id: "d1",
        wallId: "w0",
        type: "door",
        offset: 1000,
        width: 900,
        origin: "user",
      },
      {
        id: "d2",
        wallId: "flat",
        type: "door",
        offset: 1000,
        width: 900,
        origin: "imported",
      },
      {
        id: "win",
        wallId: "w0",
        type: "window",
        offset: 2500,
        width: 900,
        origin: "user",
      },
    ],
  },
  look,
);
assert.ok(withDoors.ok);
assert.deepEqual(
  withDoors.doc.openings.map((o) => o.finish),
  [look.main, undefined, undefined],
);

// The flat's own walls (from a sample or the reader) don't take a look.
const imported = doc({ a: [0, 0], b: [4000, 0] }, [["a", "b", "imported"]]);
const refused = applyLook(imported, look);
assert.ok(!refused.ok && refused.error.startsWith("Draw your O.space walls"));

// No scale or ceiling height: nothing to paint yet.
assert.ok(!applyLook({ ...drawn, ceilingHeightM: null }, look).ok);

// Through the reducer: one undo step takes the whole look off.
const editing = { ...initialState, phase: "edit" as const, doc: drawn };
const applied = reducer(editing, { type: "apply-look", lookId: look.id });
assert.equal(applied.doc.surfaces.length, 12);
assert.equal(reducer(applied, { type: "undo" }).doc.surfaces.length, 0);
assert.ok(reducer(editing, { type: "apply-look", lookId: "nope" }).error);

// A divider across a 6 x 4 m room of the plan's walls: each side can take its
// own room's finish; a side nobody chose for takes the other side's.
const split = doc(
  {
    a: [0, 0],
    m: [3000, 0],
    b: [6000, 0],
    c: [6000, 4000],
    n: [3000, 4000],
    d: [0, 4000],
  },
  [
    ["a", "m", "imported"],
    ["m", "b", "imported"],
    ["b", "c", "imported"],
    ["c", "n", "imported"],
    ["n", "d", "imported"],
    ["d", "a", "imported"],
    ["m", "n"],
  ],
);
const sides = (d: Doc) =>
  Object.fromEntries(d.surfaces.map((s) => [s.facing, s.finishes[0].material]));
const found = detectRooms(split)!;
const userFaces = computeSurfaces(split, computeFaces(split)).filter((s) =>
  s.parts.every((p) => p.wall.origin === "user"),
);
const west = userFaces.find((s) => s.facing === "west")!;
const east = userFaces.find((s) => s.facing === "east")!;
assert.notEqual(roomInFront(split, found, west), -1);
assert.notEqual(
  roomInFront(split, found, west),
  roomInFront(split, found, east),
);
const studyRoom = roomInFront(split, found, east);
const byRoom = applyLook(split, look, (s) =>
  roomInFront(split, found, s) === studyRoom ? "accent" : "main",
);
assert.ok(byRoom.ok);
assert.deepEqual(sides(byRoom.doc), { east: look.accent, west: look.main });
const oneKnown = applyLook(split, look, (s) =>
  s.facing === "east" ? "accent" : undefined,
);
assert.ok(oneKnown.ok);
assert.deepEqual(sides(oneKnown.doc), { east: look.accent, west: look.accent });
// Nobody chose: both sides of the only wall take the highlight.
const plain = applyLook(split, look);
assert.ok(plain.ok);
assert.deepEqual(sides(plain.doc), {
  east: look.highlight,
  west: look.highlight,
});

// What a look would replace: nothing on a bare plan, every finished face of
// the user's walls once a look (or a hand-painted wall) is on.
assert.equal(finishedLookFaces(drawn), 0);
assert.equal(finishedLookFaces(op.doc), 12);
const handPainted = reducer(editing, {
  type: "apply-look",
  lookId: look.id,
});
assert.equal(finishedLookFaces(handPainted.doc), 12);
// The signature says when the finishes are still the ones a look left.
assert.equal(surfaceSig(op.doc), surfaceSig(handPainted.doc));
const other = applyLook(op.doc, LOOKS[1]);
assert.ok(other.ok);
assert.notEqual(surfaceSig(other.doc), surfaceSig(op.doc));

console.log("look: all checks passed");
