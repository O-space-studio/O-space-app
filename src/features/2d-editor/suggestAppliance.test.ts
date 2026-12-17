// Run from the repo root:
// npm test -- suggestAppliance
import assert from "node:assert/strict";
import { gridFor, placed, type AirField } from "./airflow";
import { rooms } from "./analysis";
import { computeFaces, computeSurfaces } from "./faces";
import { suggestAppliances, wantsFor, type Want } from "./suggestAppliance";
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
const want = (need: Want["need"]) => [{ room: 0, name: "Bedroom", need }];
const suggest = (
  d: Doc,
  need: Want["need"] = "warm",
  air: AirField | null = null,
) => suggestAppliances(d, grid, surfaces, roomMap, want(need), air);

// A warm bedroom with none: one aircon, on a wall's inner face. The same
// when the user asks for an aircon.
const [first, ...rest] = suggest(doc);
assert.equal(rest.length, 0);
assert.equal(first.spot.type, "aircon");
assert.ok(
  [first.spot.x, first.spot.y].some((v) => v === 50 || v === 3950),
  JSON.stringify(first.spot),
);
assert.deepEqual(suggest(doc, "aircon"), [first]);
const withAircon: Doc = {
  ...doc,
  appliances: [{ ...first.spot, id: "a1", on: true }],
};
assert.equal(placed(withAircon, grid).length, 1);

// Nothing asked about, or a plan with no scale: nothing.
assert.deepEqual(suggestAppliances(doc, grid, surfaces, roomMap, [], null), []);
assert.deepEqual(suggest({ ...doc, scale: null }), []);

// Never over a window: a wide one across the middle of a wall.
const windows = (walls: number[]): Doc => ({
  ...doc,
  openings: walls.map((i) => ({
    id: `o${i}`,
    wallId: `w${i}`,
    type: "window" as const,
    offset: 200,
    width: 3600,
    origin: "imported" as const,
  })),
});
const [clear] = suggest(windows([0]));
assert.ok(clear.spot.y !== 50, JSON.stringify(clear.spot));
// Windows on every wall leave nowhere for it.
assert.deepEqual(suggest(windows([0, 1, 2, 3])), []);

// It has an aircon, switched on or off: no second one.
assert.deepEqual(suggest(withAircon, "aircon"), []);
assert.deepEqual(
  suggest(
    { ...doc, appliances: [{ ...first.spot, id: "a1", on: false }] },
    "aircon",
  ),
  [],
);

// With still air everywhere, a standing fan on open floor.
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
// Stuffy wants a fan, never an aircon: a floor and a ceiling one, apart.
// Warm with an aircon already, the same.
const [fan, ceiling, ...others] = suggest(doc, "stuffy", still);
assert.equal(fan.spot.type, "floor-fan");
assert.ok(fan.spot.x > 0 && fan.spot.x < 4000);
assert.ok(fan.spot.y > 0 && fan.spot.y < 4000);
assert.equal(others.length, 0);
assert.equal(ceiling.spot.type, "ceiling-fan");
assert.notEqual(ceiling.id, fan.id);
assert.ok(
  Math.hypot(ceiling.spot.x - fan.spot.x, ceiling.spot.y - fan.spot.y) >= 1000,
);
assert.deepEqual(
  suggest(withAircon, "warm", still).map((s) => s.spot.type),
  ["floor-fan", "ceiling-fan"],
);
// Taking one of them drops the other.
assert.deepEqual(
  suggest(
    { ...doc, appliances: [{ ...ceiling.spot, id: "f1", on: true }] },
    "stuffy",
    still,
  ),
  [],
);

// No fan until the airflow is known, or when there's already a breeze.
assert.deepEqual(suggest(doc, "stuffy"), []);
const breezy = { ...still, speed: new Float32Array(grid.n).fill(1) };
assert.deepEqual(suggest(doc, "stuffy", breezy), []);

// Nothing is suggested until asked; then only what was asked for.
const infos = [
  { room: 0, name: "Bedroom", type: "bedroom" },
  { room: 1, name: "Kitchen", type: "kitchen" },
];
assert.deepEqual(wantsFor(infos, null, null), []);
assert.deepEqual(wantsFor(infos, null, { room: 1, need: "stuffy" }), [
  { room: 1, name: "Kitchen", need: "stuffy" },
]);
assert.deepEqual(wantsFor(infos, null, { room: 0, need: "aircon" }), [
  { room: 0, name: "Bedroom", need: "aircon" },
]);
assert.deepEqual(wantsFor(infos, "floor-fan", { room: 1, need: "stuffy" }), []);
assert.deepEqual(wantsFor(infos, "aircon", null), [
  { room: 0, name: "Bedroom", need: "aircon" },
]);

console.log("suggestAppliance: ok");
