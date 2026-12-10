// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/furniture3d.test.ts
import assert from "node:assert/strict";
import {
  FURNITURE,
  FURNITURE_TYPES,
  footprint,
  furnitureParts,
  shade,
} from "./furniture3d";

assert.equal(shade("#808080", 1), "#808080");
assert.equal(shade("#808080", 2), "#ffffff");
assert.equal(shade("#808080", 0), "#000000");

for (const type of FURNITURE_TYPES) {
  const { w, d } = FURNITURE[type];
  const parts = furnitureParts(type, "#8a9a6a");
  assert.ok(parts.length > 0, type);
  for (const p of parts) {
    assert.match(p.color, /^#[0-9a-f]{6}$/, type);
    // Every part sits on the floor or above it, and inside the footprint
    // (the desk's chair is allowed to pull out a little).
    const slack = type === "desk" ? 0.6 : 0.05;
    const half =
      p.shape === "box" ? [p.size[0] / 2, p.size[2] / 2] : [p.radius, p.radius];
    assert.ok(Math.abs(p.at[0]) + half[0] <= w / 2 + slack, `${type} x`);
    assert.ok(Math.abs(p.at[2]) + half[1] <= d / 2 + slack, `${type} z`);
    const low =
      p.shape === "box" ? p.at[1] - p.size[1] / 2 : p.at[1] - p.radius;
    assert.ok(low >= -1e-9, `${type} below the floor`);
  }
}

// Under a window, a kitchen counter leaves out its wall cabinets.
const tallest = (underWindow: boolean) =>
  Math.max(
    ...furnitureParts("kitchen-counter", "#8a9a6a", undefined, underWindow).map(
      (p) => (p.shape === "box" ? p.at[1] + p.size[1] / 2 : p.at[1]),
    ),
  );
assert.ok(tallest(false) > 1.5);
assert.ok(tallest(true) < 1.5);

// Turning a quarter swaps width and depth; four quarters is where it began.
const turned = footprint({ type: "sofa", turnDeg: 90 });
const xs = turned.map((p) => p.x);
assert.ok(Math.abs(Math.max(...xs) - FURNITURE.sofa.d / 2) < 1e-9);
assert.deepEqual(
  footprint({ type: "sofa", turnDeg: 0 }).map((p) => [p.x, p.y]),
  [
    [-1.1, -0.45],
    [1.1, -0.45],
    [1.1, 0.45],
    [-1.1, 0.45],
  ],
);
console.log("furniture: ok");
