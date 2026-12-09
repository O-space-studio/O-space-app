// Run with: npm test -- explode
import assert from "node:assert/strict";
import { explodeAt, spring } from "./explode";
import { INSIDE_PASS_MS, LAYER_DURATIONS_MS, layerOffset } from "./story";

const values = (ms: number) => {
  const e = explodeAt(ms);
  return [e.brackets, ...e.finish, ...e.connectors];
};
const near = (a: number, b: number, eps = 0.01) =>
  assert.ok(Math.abs(a - b) < eps, `${a} is not near ${b}`);

// Whole at the start of every pass, risen out of the flat once the first lift ends.
values(0).forEach((v) => near(v, 0));
near(explodeAt(0).lift, 0);
near(explodeAt(INSIDE_PASS_MS).lift, 1);
values(INSIDE_PASS_MS).forEach((v) => near(v, 0));

// Whole again just before each pass ends, so the loop joins without a jump.
for (const last of [INSIDE_PASS_MS - 150, 2 * INSIDE_PASS_MS - 150]) {
  values(last).forEach((v) => near(v, 0));
}

// Each kind of piece is out, and settled, by the end of its caption.
const end = (i: number) => layerOffset(i) + LAYER_DURATIONS_MS[i] - 1;
near(explodeAt(INSIDE_PASS_MS + end(0)).brackets, 1);
explodeAt(INSIDE_PASS_MS + end(1)).finish.forEach((v) => near(v, 1));
explodeAt(INSIDE_PASS_MS + end(2)).connectors.forEach((v) => near(v, 1));
// The whole wall holds a moment before the brackets pop.
near(explodeAt(INSIDE_PASS_MS + 1000).brackets, 0);
// ... and the connectors are still in while the finish panels' caption starts.
explodeAt(INSIDE_PASS_MS + layerOffset(1) + 500).connectors.forEach((v) =>
  near(v, 0),
);

// The spring overshoots a little, never much, and settles.
let peak = 0;
for (let ms = 0; ms <= 1500; ms += 5) peak = Math.max(peak, spring(ms));
assert.ok(peak > 1.03 && peak < 1.15, `overshoot ${peak}`);
assert.equal(spring(1200), 1);

// After the first pass's lift, every pass moves the same way.
for (let ms = 1200; ms < INSIDE_PASS_MS; ms += 37) {
  assert.deepEqual(explodeAt(ms), explodeAt(ms + INSIDE_PASS_MS));
}

console.log("explode: ok");
