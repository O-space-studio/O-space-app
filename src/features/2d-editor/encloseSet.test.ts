// Run from the repo root: npm test -- encloseSet
import assert from "node:assert/strict";
import sample from "@/lib/schema/samples/layout-2room-flexi.json";
import { Layout } from "@/lib/schema";
import { openSpace, setSpace, walledSpace } from "./encloseSet";
import { hitsWall } from "./furniture3d";
import { LAYOUTS, layoutPieces, outlineOf, slotsFor } from "./layoutTemplates";
import { detectRooms } from "./rooms";
import { initialState, reducer } from "./state";

const doc = reducer(initialState, {
  type: "load-layout",
  layout: Layout.parse(sample),
}).doc;
const units = (metres: number) => metres / doc.scale!.metresPerUnit;
const layout = LAYOUTS.find((l) => l.id === "desk-shelf")!;
const box = outlineOf(slotsFor(layout));
// The sample's top-left room runs x 291–430, y 432–665 (inside faces).
// Facing east, the set's back is on the west wall.
const backX = 291 + units(box.d / 2) + 0.5;
const middle = layoutPieces(doc, layout, { x: backX, y: 548 }, 270)!;
const corner = layoutPieces(
  doc,
  layout,
  { x: backX, y: 432 + units(box.w / 2) + 0.5 },
  270,
)!;
for (const set of [middle, corner]) {
  assert.ok(!set.some((p) => hitsWall(doc, p)), "test sets clear the walls");
}

// Back on a wall: the back is closed, and the front is the open east side.
const mid = setSpace(doc, middle)!;
assert.deepEqual(mid.open, ["n", "e", "s"]);
assert.equal(mid.front, "e");
// In the corner, the north side is walled too.
assert.deepEqual(setSpace(doc, corner)!.open, ["e", "s"]);

// Its boundaries make one more room.
const before = detectRooms(doc, [])!.rooms.length;
const open = openSpace(doc, corner);
assert.ok("lines" in open);
const dividers = open.lines!.map(([a, b], i) => ({ id: `d${i}`, a, b }));
assert.equal(detectRooms(doc, dividers)!.rooms.length, before + 1);

// Walls go on the open sides with one door, clear of the furniture.
const walled = walledSpace(doc, middle, 8);
assert.ok("doc" in walled);
const built = walled.doc!;
// Three new walls, and the west wall split where two of them meet it.
assert.equal(built.walls.length, doc.walls.length + 5);
assert.equal(built.openings.length, doc.openings.length + 1);
assert.ok(!middle.some((p) => hitsWall(built, p)));
// Meeting the window in the north wall, the corner set can't be walled in.
assert.ok("error" in walledSpace(doc, corner, 8));

// Turned at an angle, it can't be walled or marked.
const askew = corner.map((p) => ({ ...p, turnDeg: 45 }));
assert.equal(setSpace(doc, askew), null);
assert.ok("error" in walledSpace(doc, askew, 8));

console.log("encloseSet ok");
