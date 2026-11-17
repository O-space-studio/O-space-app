// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/visualiser.test.ts
import assert from "node:assert/strict";
import sample from "@/lib/schema/samples/layout-2room-flexi.json";
import { Layout } from "@/lib/schema";
import { detectRooms, roomSeed } from "./rooms";
import {
  docFromLayout,
  docToLayout,
  initialState,
  reducer,
  type EditorState,
} from "./state";

const layout = Layout.parse(sample);
const start: EditorState = reducer(initialState, {
  type: "load-layout",
  layout,
});
const doc0 = start.doc;
const found = detectRooms(doc0);
assert.ok(found && found.rooms.length >= 2, "the sample has two rooms");

// Furniture: add, move, turn, recolour, remove, undo.
let s = reducer(start, {
  type: "add-furniture",
  id: "f1",
  kind: "sofa",
  at: { x: 1, y: 1 },
});
assert.equal(s.doc.furniture?.length, 1);
s = reducer(s, {
  type: "set-furniture",
  id: "f1",
  change: { x: 2, turnDeg: 90, color: "#112233" },
});
assert.deepEqual(
  [
    s.doc.furniture?.[0].x,
    s.doc.furniture?.[0].turnDeg,
    s.doc.furniture?.[0].color,
  ],
  [2, 90, "#112233"],
);
s = reducer(s, { type: "delete-furniture", id: "f1" });
assert.equal(s.doc.furniture?.length, 0);
s = reducer(s, { type: "undo" });
assert.equal(s.doc.furniture?.length, 1);
s = reducer(s, { type: "clear-furniture" });
assert.equal(s.doc.furniture?.length, 0);

// Rotating freely: a live drag makes one undo step, and any 5° step is kept.
s = reducer(start, {
  type: "add-furniture",
  id: "f2",
  kind: "desk",
  at: { x: 1, y: 1 },
});
const before = s.past.length;
s = reducer(s, { type: "checkpoint" });
for (const deg of [5, 40, 135, 355]) {
  s = reducer(s, {
    type: "set-furniture",
    id: "f2",
    change: { turnDeg: deg },
    live: true,
  });
}
assert.equal(s.past.length, before + 1);
assert.equal(s.doc.furniture?.[0].turnDeg, 355);
s = reducer(s, { type: "undo" });
assert.equal(s.doc.furniture?.[0].turnDeg, 0);

// Sockets: ids are made, then removed.
s = reducer(start, {
  type: "place-socket",
  socket: { type: "usb", x: 1000, y: 0, facing: "south", heightM: 0.3 },
});
assert.equal(s.doc.sockets?.length, 1);
const id = s.doc.sockets![0].id;
// Moving a placed socket along the walls, then undoing the move.
s = reducer(s, { type: "checkpoint" });
s = reducer(s, {
  type: "set-socket",
  id,
  change: { x: 2000, facing: "north", heightM: 1.1 },
  live: true,
});
assert.deepEqual(
  [s.doc.sockets![0].x, s.doc.sockets![0].facing, s.doc.sockets![0].heightM],
  [2000, "north", 1.1],
);
s = reducer(s, { type: "undo" });
assert.equal(s.doc.sockets![0].x, 1000);
s = reducer(s, { type: "delete-socket", id });
assert.equal(s.doc.sockets?.length, 0);

// Floors: one room, then all rooms, then the plan's floor again.
const floor = { color: "#aabbcc", pattern: "plain" as const };
const all = reducer(start, { type: "set-all-floors", floor });
s = all;
assert.equal(s.doc.floor?.color, "#aabbcc");
const seed = roomSeed(doc0, found!, 0);
assert.ok(seed, "room 0 has a point inside it");
s = reducer(start, { type: "set-room-floor", point: seed!, floor });
assert.equal(s.doc.roomFloors?.length, 1);
s = reducer(s, { type: "set-room-floor", point: seed!, floor: null });
assert.equal(s.doc.roomFloors?.length, 0);

// The new fields survive a save and load.
const round = docFromLayout(docToLayout(all.doc));
assert.equal(round.floor?.color, "#aabbcc");
console.log("visualiser ok");
