// Run from the repo root:
// npm test -- placeAppliance
import assert from "node:assert/strict";
import { gridFor } from "./airflow";
import { computeFaces, computeSurfaces } from "./faces";
import { airconSpot, fanSpot } from "./placeAppliance";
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
const grid = gridFor(doc);
assert.ok(grid, "the room has a grid");
const surfaces = computeSurfaces(doc, computeFaces(doc));

// Near the north wall, inside: on its inner face, blowing south.
assert.deepEqual(airconSpot(doc, surfaces, grid, { x: 2000, y: 200 }), {
  type: "aircon",
  x: 2000,
  y: 50,
  facing: "south",
});

// On the wall itself: still the inner face, not the outside one.
assert.equal(
  airconSpot(doc, surfaces, grid, { x: 2000, y: 20 })?.facing,
  "south",
);

// Near the east wall: on it, blowing west.
assert.deepEqual(airconSpot(doc, surfaces, grid, { x: 3700, y: 2000 }), {
  type: "aircon",
  x: 3950,
  y: 2000,
  facing: "west",
});

// Into a corner: the nearer face, kept a half-aircon from its end.
assert.deepEqual(airconSpot(doc, surfaces, grid, { x: 200, y: 120 }), {
  type: "aircon",
  x: 450,
  y: 50,
  facing: "south",
});
assert.equal(
  airconSpot(doc, surfaces, grid, { x: 60, y: 200 })?.facing,
  "east",
);

// Mid-room, or well outside: no wall in reach.
assert.equal(airconSpot(doc, surfaces, grid, { x: 2000, y: 2000 }), null);
assert.equal(airconSpot(doc, surfaces, grid, { x: 2000, y: -500 }), null);

// Fans go on open floor indoors only.
assert.deepEqual(fanSpot(doc, grid, "floor-fan", { x: 1000, y: 1000 }), {
  type: "floor-fan",
  x: 1000,
  y: 1000,
  facing: "south",
  turnDeg: 180,
});
assert.ok(fanSpot(doc, grid, "ceiling-fan", { x: 2000, y: 2000 }));
assert.equal(fanSpot(doc, grid, "floor-fan", { x: -500, y: 1000 }), null);
assert.equal(fanSpot(doc, grid, "floor-fan", { x: 0, y: 1000 }), null);

console.log("placeAppliance: ok");
