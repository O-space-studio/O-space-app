// Run from the repo root:
// npm test -- labelLayout
import assert from "node:assert/strict";
import { labelClearOf } from "./labelLayout";

const fan = [{ c: { x: 0, y: 0 }, r: 15 }];

// Clear of the fan: stays put.
assert.deepEqual(labelClearOf({ x: 0, y: 100 }, 80, 20, fan, 3), {
  x: 0,
  y: 100,
});

// Right on it: moves just below or above (the nearest way out for a wide
// label), clear of it.
const moved = labelClearOf({ x: 0, y: 0 }, 80, 20, fan, 3);
assert.equal(moved.x, 0);
assert.ok(Math.abs(moved.y) >= 15 + 3 + 10, `moved to ${moved.y}`);

// A fan off to one side of the label: still slides up or down, the short way.
const side = labelClearOf({ x: 30, y: 2 }, 80, 20, fan, 3);
assert.equal(side.x, 30);
assert.ok(side.y > 2, `slid down: ${side.y}`);

// Two fans stacked: it goes somewhere neither covers.
const two = [fan[0], { c: { x: 0, y: 40 }, r: 15 }];
const clear = labelClearOf({ x: 0, y: 0 }, 80, 20, two, 3);
for (const { c, r } of two) {
  const dx = Math.max(Math.abs(c.x - clear.x) - 40, 0);
  const dy = Math.max(Math.abs(c.y - clear.y) - 10, 0);
  assert.ok(Math.hypot(dx, dy) >= r + 3, `clear of ${c.y}: ${clear.y}`);
}

console.log("labelLayout ok");
