// Run from the repo root (on Windows Git Bash, use $(pwd -W) for $PWD):
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/dayMaps.test.ts
import assert from "node:assert/strict";
import { gridFor } from "./airflow";
import { rooms } from "./analysis";
import { dayMaps, spaceFacts } from "./dayMaps";
import { describeRooms, type RoomTag } from "./roomTypes";
import { toFloor } from "./walls3d";
import { emptyDoc, type Doc } from "./types";

/**
 * An 8 × 5 m flat at 1 unit = 1 mm: the front door at the north wall's west
 * end and a living room along the north; across y = 3 m, a bedroom (west)
 * and a bathroom (east), each with a door off the living room.
 */
const imported = "imported" as const;
const flat: Doc = {
  ...emptyDoc,
  scale: { metresPerUnit: 0.001, source: "user" },
  ceilingHeightM: 2.7,
  nodes: Object.entries({
    a: [0, 0],
    b: [8000, 0],
    c: [8000, 5000],
    d: [0, 5000],
    e: [0, 3000],
    f: [8000, 3000],
    g: [5000, 3000],
    h: [5000, 5000],
  }).map(([id, [x, y]]) => ({ id, x, y })),
  walls: (
    [
      ["a", "b"],
      ["b", "f"],
      ["f", "c"],
      ["c", "h"],
      ["h", "d"],
      ["d", "e"],
      ["e", "a"],
      ["e", "g"],
      ["g", "f"],
      ["g", "h"],
    ] as const
  ).map(([from, to], i) => ({
    id: `w${i}`,
    from,
    to,
    thickness: 100,
    origin: imported,
  })),
  openings: [
    {
      id: "front",
      wallId: "w0",
      type: "door",
      offset: 300,
      width: 900,
      origin: imported,
    },
    {
      id: "north",
      wallId: "w0",
      type: "window",
      offset: 3000,
      width: 1500,
      origin: imported,
    },
    {
      id: "bed",
      wallId: "w7",
      type: "door",
      offset: 3800,
      width: 900,
      origin: imported,
    },
    {
      id: "bath",
      wallId: "w8",
      type: "door",
      offset: 1000,
      width: 900,
      origin: imported,
    },
  ],
};
const tags: RoomTag[] = [
  { x: 4000, y: 1500, type: "living" },
  { x: 2500, y: 4000, type: "bedroom" },
  { x: 6500, y: 4000, type: "bathroom" },
];

const g = gridFor(flat)!;
const r = rooms(g);
const infos = describeRooms(g, flat, r, tags);
const maps = dayMaps(g, flat, r, infos);
const at = (x: number, y: number) => {
  const p = toFloor(flat, { x, y })!;
  return g.at(p.x, p.y);
};

// The way from the bedroom door to the bathroom door is busy; the
// bedroom's far corner is quiet.
const between = maps.footfall[at(5000, 2600)];
const corner = maps.footfall[at(400, 4600)];
assert.ok(between >= 4, `between the doors: ${between}`);
assert.equal(corner, 0);

// The sofa sees the middle of the living room, not into the bedroom's corner.
assert.ok(maps.spots.some((s) => s.name === "the sofa"));
assert.ok(maps.seen[at(4000, 1500)] & 1);
assert.equal(maps.seen[at(400, 4600)] & 1, 0);

// A space in the living room's north-east corner, by the window: seen from
// the sofa; few trips pass right by it.
const nook = new Uint8Array(g.n);
for (let x = 6200; x < 7900; x += 50) {
  for (let y = 100; y < 1800; y += 50) nook[at(x, y)] = 1;
}
const facts = spaceFacts(g, maps, nook);
assert.ok(facts.seenFrom.includes("the sofa"), JSON.stringify(facts));

console.log("dayMaps ok", { between, trips: maps.trips, facts });
