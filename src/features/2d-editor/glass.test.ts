// Run from the repo root:
// npm test -- glass
import assert from "node:assert/strict";
import { glassRunMm, glassToolTakes, splitGlass } from "./glass";

// Runs round to whole 300 mm steps, never under one 600 mm panel.
assert.equal(glassRunMm(1300), 1200);
assert.equal(glassRunMm(1460), 1500);
assert.equal(glassRunMm(100), 600);

// As few panels as possible, largest first.
assert.deepEqual(splitGlass(600), [600]);
assert.deepEqual(splitGlass(900), [900]);
assert.deepEqual(splitGlass(1200), [1200]);
assert.deepEqual(splitGlass(1500), [900, 600]);
assert.deepEqual(splitGlass(1800), [1200, 600]);
assert.deepEqual(splitGlass(2100), [1200, 900]);
assert.deepEqual(splitGlass(2400), [1200, 1200]);
assert.deepEqual(splitGlass(2700), [1200, 900, 600]);
// Every run adds up to its width.
for (let mm = 600; mm <= 6000; mm += 300) {
  assert.equal(
    splitGlass(mm).reduce((a, b) => a + b, 0),
    mm,
  );
}

// One tool: Window on the flat's own walls, Glass panel on ö.Wall partitions.
assert.equal(glassToolTakes(false, { origin: "imported" }), true);
assert.equal(glassToolTakes(false, { origin: "user" }), false);
assert.equal(glassToolTakes(true, { origin: "user" }), true);
assert.equal(glassToolTakes(true, { origin: "imported" }), false);

console.log("glass ok");
