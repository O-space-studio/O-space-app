// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/roomBoundaries.test.ts
import assert from "node:assert/strict";
import { describeFound, detectRooms, nameRooms, roomSeed } from "./rooms";
import {
  closeGap,
  dividerEnd,
  moveDivider,
  retag,
  stretchDivider,
  untag,
  type RoomDivider,
} from "./roomTypes";
import { docToLayout, initialState, reducer } from "./state";
import { emptyDoc, type Doc } from "./types";

// A 6 × 4 m flat (1 unit = 1 mm) with no inside walls: one open room.
const P: Record<string, [number, number]> = {
  a: [0, 0],
  b: [6000, 0],
  c: [6000, 4000],
  d: [0, 4000],
};
const doc: Doc = {
  ...emptyDoc,
  scale: { metresPerUnit: 0.001, source: "user" },
  ceilingHeightM: 2.6,
  nodes: Object.entries(P).map(([id, [x, y]]) => ({ id, x, y })),
  walls: (
    [
      ["a", "b"],
      ["b", "c"],
      ["c", "d"],
      ["d", "a"],
    ] as const
  ).map(([from, to], i) => ({
    id: `w${i}`,
    from,
    to,
    thickness: 150,
    origin: "imported" as const,
  })),
};

const whole = detectRooms(doc)!;
assert.equal(whole.rooms.length, 1);

// A boundary down the middle splits it in two, without being a wall.
const cut: RoomDivider[] = [
  { id: "d1", a: { x: 3000, y: 0 }, b: { x: 3000, y: 4000 } },
];
const halves = detectRooms(doc, cut)!;
assert.equal(halves.rooms.length, 2);
assert.ok(Math.abs(halves.rooms[0].areaM2 - halves.rooms[1].areaM2) < 0.5);
// The plain result is still cached separately.
assert.equal(detectRooms(doc)!.rooms.length, 1);

// Boundaries run straight across or down, like walls.
assert.deepEqual(dividerEnd({ x: 0, y: 0 }, { x: 100, y: 20 }), {
  x: 100,
  y: 0,
});
assert.deepEqual(dividerEnd({ x: 0, y: 0 }, { x: 20, y: 100 }), {
  x: 0,
  y: 100,
});

// An L of dividers: down the left, then along the bottom.
const L: RoomDivider[] = [
  { id: "1", a: { x: 0, y: 0 }, b: { x: 0, y: 100 } },
  { id: "2", a: { x: 0, y: 100 }, b: { x: 200, y: 100 } },
];
// Sliding the left one across takes the bottom one's end along.
assert.deepEqual(
  moveDivider(L, 0, 10).map((d) => [d.a, d.b]),
  [
    [
      { x: 10, y: 0 },
      { x: 10, y: 100 },
    ],
    [
      { x: 10, y: 100 },
      { x: 200, y: 100 },
    ],
  ],
);
// A free end just stretches its own line.
assert.deepEqual(stretchDivider(L, 1, "b", { x: 250, y: 140 })[1].b, {
  x: 250,
  y: 100,
});
// The corner end slides the crossing divider instead, keeping it square.
const cornered = stretchDivider(L, 1, "a", { x: -20, y: 100 });
assert.deepEqual(cornered[0].a, { x: -20, y: 0 });
assert.deepEqual(cornered[1].a, { x: -20, y: 100 });

// Closing a gap: from the bottom one's free end up to a dot a little off.
const shut = closeGap(L, { x: 200, y: 100 }, { x: 205, y: 0 })!;
// The bottom one stretches to line up, and the line goes up straight.
assert.deepEqual(shut.from, { x: 205, y: 100 });
assert.deepEqual(shut.to, { x: 205, y: 0 });
assert.deepEqual(shut.dividers[1].b, { x: 205, y: 100 });
// From a wall instead, the dot's own divider moves to meet the line.
const met = closeGap(L, { x: 5, y: 300 }, { x: 0, y: 100 })!;
assert.deepEqual(met.to, { x: 5, y: 100 });
assert.deepEqual(met.dividers[0].b, { x: 5, y: 100 });
// Neither divider runs across the way: nothing to adjust.
assert.equal(closeGap(L, { x: 500, y: 500 }, { x: 500, y: 600 }), null);

// Names come from Check & improve: a guess first, then the user's tag.
let d = describeFound(doc, halves, [], cut);
assert.equal(d.of.length, 2);
assert.ok(d.of.every((info) => info !== null));
const west = halves.rooms.findIndex((r) => r.centre.x < 0);
const info = d.of[west]!;
const at = roomSeed(doc, halves, west)!;
let tags = retag(
  halves.grid,
  doc,
  d.analysis,
  [],
  info.room,
  at,
  { type: "bedroom", name: "Nursery" },
  info,
);
d = describeFound(doc, halves, tags, cut);
assert.equal(nameRooms(halves, d.of).rooms[west].name, "Nursery");
assert.equal(d.of[west]!.type, "bedroom");
assert.equal(d.of[west]!.tagged, true);
// Reset goes back to the guess.
tags = untag(halves.grid, doc, d.analysis, tags, d.of[west]!.room);
d = describeFound(doc, halves, tags, cut);
assert.notEqual(nameRooms(halves, d.of).rooms[west].name, "Nursery");

// A floor set for one half stays in that half, and the other half keeps its own.
let s = reducer(initialState, {
  type: "load-layout",
  layout: docToLayout(doc),
});
const east = 1 - west;
const floorA = { color: "#aabbcc", pattern: "plain" as const };
const floorB = { color: "#112233", pattern: "plank" as const };
s = reducer(s, {
  type: "set-room-floor",
  point: roomSeed(doc, halves, west)!,
  floor: floorA,
  dividers: cut,
});
s = reducer(s, {
  type: "set-room-floor",
  point: roomSeed(doc, halves, east)!,
  floor: floorB,
  dividers: cut,
});
assert.equal(s.doc.roomFloors?.length, 2);

console.log("room boundaries ok");
