// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/isovist.test.ts
import assert from "node:assert/strict";
import { gridFor } from "./airflow";
import { fieldFromVis, layoutScore, roomScores, rooms } from "./analysis";
import { AirSim } from "./fluid";
import { isovist, visibilityField } from "./isovist";
import { DEFAULT_PRIORITIES } from "./roomTypes";
import { emptyDoc, type Doc, type EditorOpening } from "./types";

/**
 * A 4 × 4 m room at 1 unit = 1 mm, centred on the 3D origin, with a window
 * mid-way along the north and south walls. A user partition can run e–f
 * across the middle (z = 0), with or without a door at its west end.
 */
function room(partition?: { door: boolean }): Doc {
  const imported = "imported" as const;
  const walls: [string, string][] = [
    ["a", "b"],
    ["b", "f"],
    ["f", "c"],
    ["c", "d"],
    ["d", "e"],
    ["e", "a"],
  ];
  const openings: Omit<EditorOpening, "id">[] = [
    {
      wallId: "w0",
      type: "window",
      offset: 1500,
      width: 1000,
      origin: imported,
    },
    {
      wallId: "w3",
      type: "window",
      offset: 1500,
      width: 1000,
      origin: imported,
    },
  ];
  if (partition?.door) {
    openings.push({
      wallId: "w9",
      type: "door",
      offset: 300,
      width: 900,
      origin: "user",
    });
  }
  return {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
    ceilingHeightM: 2.7,
    nodes: Object.entries({
      a: [0, 0],
      b: [4000, 0],
      c: [4000, 4000],
      d: [0, 4000],
      e: [0, 2000],
      f: [4000, 2000],
    }).map(([id, [x, y]]) => ({ id, x, y })),
    walls: [
      ...walls.map(([from, to], i) => ({
        id: `w${i}`,
        from,
        to,
        thickness: 100,
        origin: imported,
      })),
      ...(partition
        ? [
            {
              id: "w9",
              from: "e",
              to: "f",
              thickness: 100,
              origin: "user" as const,
            },
          ]
        : []),
    ],
    openings: openings.map((o, i) => ({ ...o, id: `o${i}` })),
  };
}

const near = (a: number, b: number, tolerance: number, what: string) =>
  assert.ok(Math.abs(a - b) <= tolerance * b, `${what}: ${a} vs ${b}`);

// The inside of the room, between the walls' inner faces: 3.9 m square.
const FLOOR_M2 = 3.9 * 3.9;

const open = gridFor(room())!;
const blocked = gridFor(room({ door: false }))!;
const withDoor = gridFor(room({ door: true }))!;

// From the middle of an empty room, the whole room is seen, and nothing more.
const centre = isovist(open, 0, 0)!;
near(centre.areaM2, FLOOR_M2, 0.08, "empty room");
assert.ok(centre.compactness > 0.7, `square view: ${centre.compactness}`);
for (const p of centre.polygon) {
  assert.ok(
    Math.abs(p.x) < 2.1 && Math.abs(p.z) < 2.1,
    `seen beyond the walls, through a window: ${p.x}, ${p.z}`,
  );
}

// Off the floor: no isovist.
assert.equal(isovist(open, 5, 5), null, "outdoors");
assert.equal(isovist(open, -2, 0), null, "inside a wall");

// A solid partition hides the other half; a door in it shows some of it,
// seen from in front of the door (x −1.7 to −0.8 m).
const half = isovist(blocked, -1.25, -0.5)!;
near(half.areaM2, FLOOR_M2 / 2, 0.12, "half the room");
const throughDoor = isovist(withDoor, -1.25, -0.5)!;
assert.ok(
  throughDoor.areaM2 > half.areaM2 * 1.1,
  `through the door: ${throughDoor.areaM2} vs ${half.areaM2}`,
);
assert.ok(throughDoor.areaM2 < centre.areaM2);

// Rooms: one open room; two once a partition splits it, with or without a door.
assert.equal(rooms(open).count, 1);
assert.equal(rooms(blocked).count, 2);
const doorRooms = rooms(withDoor);
assert.equal(doorRooms.count, 2);
near(doorRooms.areaM2[0], FLOOR_M2 / 2, 0.12, "each half");

// The field matches the single isovist, and a partition shrinks every view.
const field = visibilityField(open);
const k = open.at(0, 0);
near(field.area[k], centre.areaM2, 0.1, "field at the centre");
const split = visibilityField(blocked);
assert.ok(split.meanAreaM2 < field.meanAreaM2 * 0.7, "partition shrinks views");
const range = fieldFromVis(field);
assert.ok(range.min > 0 && range.max >= range.min);

// Room scores line up with the grid, and airflow joins in when it's known.
const visOnly = roomScores(open, rooms(open), field, null);
assert.equal(visOnly.length, 1);
near(visOnly[0].openness, 1, 0.15, "a convex room is seen whole");
assert.equal(visOnly[0].breezeMs, null);

const scored = (d: Doc) => {
  const g = gridFor(d)!;
  const air = new AirSim(d, "N").settle();
  return layoutScore(roomScores(g, rooms(g), visibilityField(g), air));
};
const openScore = scored(room());
const blockedScore = scored(room({ door: false }));
const doorScore = scored(room({ door: true }));
assert.ok(
  openScore > doorScore && doorScore > blockedScore,
  `scores: open ${openScore}, door ${doorScore}, blocked ${blockedScore}`,
);
for (const s of [openScore, blockedScore, doorScore]) {
  assert.ok(s >= 0 && s <= 1, `score in range: ${s}`);
}
// Only sight counts without airflow.
const visScore = layoutScore(visOnly, { ...DEFAULT_PRIORITIES, breeze: 5 });
assert.equal(visScore, layoutScore(visOnly));

// The whole-plan field stays cheap enough to recompute while dragging.
const t0 = performance.now();
for (let s = 0; s < 5; s++) visibilityField(withDoor);
const msPerField = (performance.now() - t0) / 5;

console.log("isovist ok", {
  centre: centre.areaM2.toFixed(2),
  half: half.areaM2.toFixed(2),
  throughDoor: throughDoor.areaM2.toFixed(2),
  scores: [openScore, doorScore, blockedScore].map((s) => s.toFixed(3)),
  msPerField: msPerField.toFixed(1),
});
