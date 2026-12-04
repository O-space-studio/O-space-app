// Run from the repo root:
// npm test -- applianceSettings
import assert from "node:assert/strict";
import { nearestSpeed, pointing, rotate, turnOf } from "./applianceSettings";

// Saved speeds from the old slider light the closest button.
assert.equal(nearestSpeed(), 1);
assert.equal(nearestSpeed(0), 0.35);
assert.equal(nearestSpeed(0.6), 0.65);

// Without a turn, a fan points the way it faces.
assert.equal(turnOf({ facing: "east" }), 90);
assert.equal(turnOf({ facing: "east", turnDeg: 0 }), 0);

// Turning wraps round both ways.
assert.equal(rotate(0, -1), 315);
assert.equal(rotate(315, 1), 0);
assert.equal(rotate(360, 1), 45);

assert.equal(pointing(0), "Up");
assert.equal(pointing(100), "Right");
assert.equal(pointing(350), "Up");

console.log("applianceSettings: ok");
