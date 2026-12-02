// Run from the repo root:
// npm test -- suggestAppliance
import assert from "node:assert/strict";
import { gridFor, placed, type AirField } from "./airflow";
import { rooms } from "./analysis";
import { computeFaces, computeSurfaces } from "./faces";
import { suggestAppliances } from "./suggestAppliance";
import { emptyDoc, type Doc } from "./types";

/** A 4 × 4 m room at 1 unit = 1 mm, with 100 mm walls on the drawn lines. */
const doc: Doc = {
  ...emptyDoc,
  scale: { metresPerUnit: 0.001, source: "user" },
  ceilingHeightM: 2.7,
  nodes: Object.entries({
    a: [0, 0],
    b: [4000, 0],
    c: [4000, 4000],
    d: [0, 4000],
  }).map(([id, [x, y]]) => ({ id, x, y })),
  walls: [
    ["a", "b"],
    ["b", "c"],
    ["c", "d"],
    ["d", "a"],
  ].map(([from, to], i) => ({
    id: `w${i}`,
    from,
    to,
    thickness: 100,
    origin: "imported" as const,
  })),
};
const grid = gridFor(doc)!;
const surfaces = computeSurfaces(doc, computeFaces(doc));
const roomMap = rooms(grid);
const bedroom = [{ room: 0, type: "bedroom" as const, name: "Bedroom" }];
const suggest = (
  d: Doc,
  list: Parameters<typeof suggestAppliances>[4] = bedroom,
  air: AirField | null = null,
) => suggestAppliances(d, grid, surfaces, roomMap, list, air);

// An empty bedroom: one aircon, on a wall's inner face, inside the room.
const [first, ...rest] = suggest(doc);
assert.equal(rest.length, 0);
assert.equal(first.spot.type, "aircon");
assert.ok(
  [first.spot.x, first.spot.y].some((v) => v === 50 || v === 3950),
  JSON.stringify(first.spot),
);
const withAircon: Doc = {
  ...doc,
  appliances: [{ ...first.spot, id: "a1", on: true }],
};
assert.equal(placed(withAircon, grid).length, 1);

// Rooms that don't need cooling get nothing, and nor does a plan with no scale.
assert.deepEqual(
  suggest(doc, [{ room: 0, type: "bathroom" as const, name: "Bathroom" }]),
  [],
);
assert.deepEqual(suggest({ ...doc, scale: null }), []);

// It has an aircon, switched on or off: no second one, and no fan until the
// airflow is known.
assert.deepEqual(suggest(withAircon), []);
assert.deepEqual(
  suggest({ ...doc, appliances: [{ ...first.spot, id: "a1", on: false }] }),
  [],
);

// With still air everywhere, a floor fan on open floor.
const still: AirField = {
  nx: grid.nx,
  nz: grid.nz,
  cell: grid.cell,
  x0: grid.minX,
  z0: grid.minZ,
  inside: new Uint8Array(grid.n),
  vx: new Float32Array(grid.n),
  vz: new Float32Array(grid.n),
  speed: new Float32Array(grid.n),
  temp: null,
  airconRoom: null,
  fanOn: false,
  ach: 0,
  breezeMs: 0,
  stillShare: 1,
  meanTempC: null,
  coolShare: null,
  elapsedMin: null,
  tempSettled: false,
};
const [fan] = suggest(withAircon, bedroom, still);
assert.equal(fan.spot.type, "floor-fan");
assert.ok(fan.spot.x > 0 && fan.spot.x < 4000);
assert.ok(fan.spot.y > 0 && fan.spot.y < 4000);

// A breeze everywhere: nothing for a fan to do.
const breezy = { ...still, speed: new Float32Array(grid.n).fill(1) };
assert.deepEqual(suggest(withAircon, bedroom, breezy), []);

console.log("suggestAppliance: ok");
