// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/roomFloors.test.ts
import assert from "node:assert/strict";
import {
  detectRooms,
  roomAtPoint,
  roomFloors,
  roomPaintQuads,
  roomSeed,
} from "./rooms";
import { emptyDoc, type Doc } from "./types";

/** 1 unit = 1 mm. A 6 m × 3 m flat, with a partition at x = 3 m and a door in it. */
const flat = (door: boolean): Doc => ({
  ...emptyDoc,
  scale: { metresPerUnit: 0.001, source: "user" },
  ceilingHeightM: 2.6,
  nodes: [
    { id: "a", x: 0, y: 0 },
    { id: "b", x: 6000, y: 0 },
    { id: "c", x: 6000, y: 3000 },
    { id: "d", x: 0, y: 3000 },
    { id: "e", x: 3000, y: 0 },
    { id: "f", x: 3000, y: 3000 },
  ],
  walls: [
    ["a", "e"],
    ["e", "b"],
    ["b", "c"],
    ["c", "f"],
    ["f", "d"],
    ["d", "a"],
    ["e", "f"],
  ].map(([from, to], i) => ({
    id: `w${i}`,
    from,
    to,
    thickness: 100,
    origin: "imported" as const,
  })),
  openings: door
    ? [
        {
          id: "o1",
          wallId: "w6",
          type: "door",
          offset: 1000,
          width: 900,
          origin: "imported",
        },
      ]
    : [],
});

for (const door of [true, false]) {
  const doc = flat(door);
  const found = detectRooms(doc)!;
  // A door doesn't join two rooms into one.
  assert.equal(found.rooms.length, 2, `door=${door}`);
  assert.deepEqual(
    found.rooms.map((r) => r.name),
    ["Room 1", "Room 2"],
  );
  // Left to right.
  assert.ok(found.rooms[0].centre.x < found.rooms[1].centre.x);
  assert.ok(Math.abs(found.rooms[0].areaM2 - 8) < 1.5);

  const left = roomAtPoint(doc, found, { x: 1500, y: 1500 });
  const right = roomAtPoint(doc, found, { x: 4500, y: 1500 });
  assert.deepEqual([left, right], [0, 1]);
  assert.equal(roomAtPoint(doc, found, { x: 3000, y: 500 }), -1); // in the wall
  assert.equal(roomAtPoint(doc, found, { x: -2000, y: 1500 }), -1); // outside

  // A seed point is inside its own room.
  for (const r of [0, 1]) {
    assert.equal(roomAtPoint(doc, found, roomSeed(doc, found, r)!), r);
  }

  // A room's own floor beats the plan's; the other room keeps the plan's.
  const seed = roomSeed(doc, found, 1)!;
  const dressed: Doc = {
    ...doc,
    floor: { color: "#111111", pattern: "plain" },
    roomFloors: [
      { id: "rf1", ...seed, floor: { color: "#222222", pattern: "tile" } },
    ],
  };
  assert.deepEqual(
    roomFloors(dressed, found).map((f) => f.color),
    ["#111111", "#222222"],
  );

  // The right room's own paint goes on the faces looking into it only: x is
  // centred on the flat, so they all sit right of the partition.
  const painted: Doc = {
    ...doc,
    roomPaints: [{ id: "rp1", ...seed, color: "#335577" }],
  };
  const quads = roomPaintQuads(painted, found);
  assert.ok(quads.every((q) => q.color === "#335577"));
  assert.ok(quads.every((q) => q.positions.every(([x]) => x > 0)));
  // Four faces; the door cuts the partition's into pieces beside and above it.
  assert.equal(quads.length, door ? 6 : 4);
  assert.equal(roomPaintQuads(doc, found).length, 0);
}
console.log("rooms: ok");
