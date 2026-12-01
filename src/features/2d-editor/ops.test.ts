// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/ops.test.ts
import assert from "node:assert/strict";
import type { WallKind } from "@/lib/schema";
import {
  addOpening,
  addWall,
  deleteOpening,
  deleteWall,
  doorSlots,
  isWallLocked,
  setWallLength,
  slideWall,
  type Op,
} from "./ops";
import { wallPieces } from "./panels";
import { initialState, reducer } from "./state";
import { emptyDoc, type Doc, type EditorOpening, type Origin } from "./types";

/** A doc at 1 unit = 1 mm. Walls are [from, to, origin?, kind?]. */
function doc(
  points: Record<string, readonly [number, number]>,
  walls: [string, string, Origin?, WallKind?][],
  openings: Omit<EditorOpening, "id">[] = [],
): Doc {
  return {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
    nodes: Object.entries(points).map(([id, [x, y]]) => ({ id, x, y })),
    walls: walls.map(([from, to, origin = "user", kind], i) => ({
      id: `w${i}`,
      from,
      to,
      thickness: 100,
      origin,
      ...(kind ? { kind } : {}),
    })),
    openings: openings.map((o, i) => ({ ...o, id: `o${i}` })),
  };
}

const docOf = (op: Op) => (assert.ok(op.ok, !op.ok ? op.error : ""), op.doc);
const refused = (op: Op) => assert.ok(!op.ok, "expected a refusal");

// ---- locking: after Confirm only non-structural plan walls can change.
const plan = doc({ a: [0, 0], b: [3000, 0], c: [0, 2000], d: [3000, 2000] }, [
  ["a", "b", "imported", "structural"],
  ["c", "d", "imported", "non-structural"],
  ["a", "c", "imported"], // kind unknown: treated as structural
]);
assert.equal(isWallLocked("edit", plan.walls[0]), true);
assert.equal(isWallLocked("edit", plan.walls[1]), false);
assert.equal(isWallLocked("edit", plan.walls[2]), true);
// Before Confirm everything can still be fixed.
assert.equal(isWallLocked("review", plan.walls[0]), false);
refused(deleteWall(plan, "edit", "w0"));
refused(deleteWall(plan, "edit", "w2"));
docOf(deleteWall(plan, "edit", "w1"));
docOf(deleteWall(plan, "review", "w0"));
// A free-standing non-structural wall slides; a structural one doesn't.
const apart = doc({ a: [0, 0], b: [3000, 0], c: [0, 2000], d: [3000, 2000] }, [
  ["a", "b", "imported", "structural"],
  ["c", "d", "imported", "non-structural"],
]);
docOf(slideWall(apart, "edit", "w1", 300));
refused(slideWall(apart, "edit", "w0", 300));

// Doors and windows from the plan can be moved, resized and deleted, even
// on a structural wall.
const planDoors = doc(
  { a: [0, 0], b: [3000, 0], c: [0, 2000], d: [3000, 2000] },
  [
    ["a", "b", "imported", "structural"],
    ["c", "d", "imported", "non-structural"],
  ],
  [
    { wallId: "w0", type: "door", offset: 100, width: 900, origin: "imported" },
    { wallId: "w1", type: "door", offset: 100, width: 900, origin: "imported" },
  ],
);
docOf(deleteOpening(planDoors, "edit", "o0"));
docOf(deleteOpening(planDoors, "edit", "o1"));
// Only non-structural plan walls take new openings after Confirm.
const addDoor = (d: Doc, wallId: string) =>
  addOpening(d, "edit", { wallId, type: "door", centre: 2000, width: 800 });
refused(addDoor(apart, "w0"));
docOf(addDoor(apart, "w1"));

// ---- door slots: 900 mm panels with a 150 mm return either side.
const partition = doc({ a: [0, 0], b: [3000, 0] }, [["a", "b"]]);
assert.deepEqual(doorSlots(partition, partition.walls[0]), [150, 1050, 1950]);
const withDoor = docOf(
  addOpening(partition, "edit", {
    wallId: "w0",
    type: "door",
    centre: 1500,
    width: 900,
  }),
);
assert.equal(withDoor.openings[0].offset, 1050);
assert.deepEqual(doorSlots(withDoor, withDoor.walls[0]), [150, 1950]);
// 1200 mm is the shortest wall a door fits on.
const short = doc({ a: [0, 0], b: [1100, 0] }, [["a", "b"]]);
assert.deepEqual(doorSlots(short, short.walls[0]), []);
const tooShort = addOpening(short, "edit", {
  wallId: "w0",
  type: "door",
  centre: 550,
  width: 900,
});
assert.ok(!tooShort.ok && tooShort.error.includes("1 200"));
// Plan walls don't offer slots.
assert.deepEqual(doorSlots(plan, plan.walls[1]), []);

// ---- the wall as built, piece by piece.
assert.deepEqual(
  wallPieces(withDoor, withDoor.walls[0])!.map((p) => [p.kind, p.mm]),
  [
    ["panel", 900],
    ["panel", 150],
    ["door", 900],
    ["panel", 900],
    ["panel", 150],
  ],
);
assert.equal(wallPieces(plan, plan.walls[0]), null);

// ---- setting a wall's length moves its free end.
const lengthOf = (d: Doc, id: string) => {
  const w = d.walls.find((x) => x.id === id)!;
  const [p, q] = [w.from, w.to].map((n) => d.nodes.find((m) => m.id === n)!);
  return Math.hypot(q.x - p.x, q.y - p.y);
};
const longer = docOf(setWallLength(partition, "edit", "w0", 4500));
assert.equal(lengthOf(longer, "w0"), 4500);
assert.deepEqual(
  longer.nodes.find((n) => n.id === "a"),
  { id: "a", x: 0, y: 0 },
  "the `from` end stays put when both ends are free",
);
// Only the `from` end is free: it moves, and the door stays where it was.
const corner = docOf(
  addOpening(
    doc({ a: [0, 0], b: [3000, 0], c: [3000, 2000] }, [
      ["a", "b"],
      ["b", "c"],
    ]),
    "edit",
    { wallId: "w0", type: "door", centre: 1500, width: 900 },
  ),
);
const shorter = docOf(setWallLength(corner, "edit", "w0", 2400));
assert.deepEqual(
  shorter.nodes.find((n) => n.id === "a"),
  { id: "a", x: 600, y: 0 },
);
assert.equal(shorter.openings[0].offset, corner.openings[0].offset - 600);
// Both ends joined, too short for its door, or locked: refused.
refused(
  setWallLength(
    doc({ a: [0, 0], b: [3000, 0], c: [0, 2000], d: [3000, 2000] }, [
      ["a", "b"],
      ["a", "c"],
      ["b", "d"],
    ]),
    "edit",
    "w0",
    2000,
  ),
);
refused(setWallLength(withDoor, "edit", "w0", 1500));
refused(setWallLength(apart, "edit", "w0", 2000));
docOf(setWallLength(apart, "edit", "w1", 2000));

// ---- a plan read without a scale can't be confirmed until it has one.
const unscaled = { ...plan, scale: null };
const reviewing = { ...initialState, phase: "review" as const, doc: unscaled };
const tooSoon = reducer(reviewing, { type: "confirm" });
assert.equal(tooSoon.phase, "review");
assert.ok(tooSoon.error?.includes("scale"));
const scaled = reducer(reviewing, {
  type: "set-scale",
  scale: { metresPerUnit: 0.001, source: "user" },
});
assert.equal(reducer(scaled, { type: "confirm" }).phase, "edit");

// New walls can't run into or through other walls (100 mm thick, at 1 mm a
// unit). A wall across a room, from y=0 to y=2000 along x=0 and x=3000.
{
  const room = doc({ a: [0, 0], b: [3000, 0], c: [0, 2000], d: [3000, 2000] }, [
    ["a", "b"],
    ["c", "d"],
  ]);
  const draw = (from: [number, number], to: [number, number]) =>
    addWall(room, "edit", {
      from: { x: from[0], y: from[1] },
      to: { x: to[0], y: to[1] },
      thickness: 100,
    });
  // Straight through the top wall, out the other side.
  assert.ok(!draw([1000, -500], [1000, 1000]).ok, "crossing is refused");
  // Alongside the top wall, inside its thickness.
  assert.ok(!draw([500, 40], [2500, 40]).ok, "inside a wall is refused");
  // From one wall's surface to the other's.
  assert.ok(draw([1000, 50], [1000, 1950]).ok, "surface to surface is fine");
  // From one wall's centre line (it splits there) to the other's: a T.
  assert.ok(draw([1000, 0], [1000, 2000]).ok, "a T-junction is fine");
  // Alongside, just clear of its surface.
  assert.ok(draw([500, 100], [2500, 100]).ok, "clear of a wall is fine");
}

// The flat's own walls, while fixing the plan: sliding one into its
// neighbour is refused, but one that already overlapped it slightly (as a
// read plan can) can still be moved to correct it.
{
  const pair = (gap: number) =>
    doc({ a: [0, 0], b: [0, 1000], c: [gap, 0], d: [gap, 1000] }, [
      ["a", "b", "imported", "non-structural"],
      ["c", "d", "imported", "non-structural"],
    ]);
  assert.ok(
    !slideWall(pair(300), "review", "w1", -250).ok,
    "slid into its neighbour",
  );
  assert.ok(slideWall(pair(300), "review", "w1", -150).ok, "still clear");
  assert.ok(
    slideWall(pair(60), "review", "w1", 100).ok,
    "an overlap from the plan can be corrected",
  );
}

console.log("ops ok");
