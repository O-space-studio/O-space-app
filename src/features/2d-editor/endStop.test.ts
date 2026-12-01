// Run from the repo root:
// npm test -- endStop
import assert from "node:assert/strict";
import { nearMissText, resolveEnd, wallLengthStop } from "./endStop";
import { emptyDoc, type Doc } from "./types";

const wallAt = (mm: number) => ({ mm, takesStarter: true });

// From a joint, 1845 mm to a building wall: a starter there would be 45 mm,
// too short, so the end stays on whole panels and says why.
const short = resolveEnd({
  rawMm: 1830,
  fixedOnWall: false,
  target: wallAt(1845),
  reachMm: 100,
});
assert.equal(short.reached, false);
assert.equal(short.mm, 1800);
assert.deepEqual(short.nearMiss, { toWallMm: 1845, starterMm: 45, fitMm: 5 });
assert.match(nearMissText(short.nearMiss!), /45 mm for a starter/);
assert.match(
  nearMissText(short.nearMiss!),
  /other end moves 5 mm away from it/,
);

// 1870 mm: a 70 mm starter on the wall's tracks reaches it.
const reach = resolveEnd({
  rawMm: 1830,
  fixedOnWall: false,
  target: wallAt(1870),
  reachMm: 100,
});
assert.equal(reach.reached, true);
assert.equal(reach.mm, 1870);
assert.deepEqual(reach.plan.starters, [70]);
assert.equal(reach.nearMiss, null);

// Too far from the wall to reach it: whole panels, nothing to say.
const far = resolveEnd({
  rawMm: 1500,
  fixedOnWall: false,
  target: wallAt(1845),
  reachMm: 100,
});
assert.deepEqual([far.mm, far.reached, far.nearMiss], [1500, false, null]);

// Dragged past a wall it can't reach: it stops short, not inside it.
const past = resolveEnd({
  rawMm: 3000,
  fixedOnWall: false,
  target: wallAt(1845),
  reachMm: 100,
});
assert.equal(past.mm, 1800);
assert.notEqual(past.nearMiss, null);

// Typed well past the wall: left as typed, to be refused, not changed.
const typedPast = resolveEnd({
  rawMm: 3000,
  fixedOnWall: false,
  target: wallAt(1845),
  reachMm: 10,
  typed: true,
});
assert.deepEqual([typedPast.mm, typedPast.nearMiss], [3000, null]);

// From a building wall to another: two starters make up any length.
const between = resolveEnd({
  rawMm: 1830,
  fixedOnWall: true,
  target: wallAt(1845),
  reachMm: 100,
});
assert.equal(between.reached, true);
assert.deepEqual(between.plan.starters, [98, 97]);

// From a building wall, on open floor: whole panels or a starter more.
assert.equal(
  resolveEnd({ rawMm: 1830, fixedOnWall: true, target: null, reachMm: 100 }).mm,
  1850,
);

/** A doc at 1 unit = 1 mm: a free user wall along x, and a building wall across it at `x`. */
function withWallAt(x: number): Doc {
  return {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
    nodes: [
      { id: "a", x: 0, y: 0 },
      { id: "b", x: 1000, y: 0 },
      { id: "n", x, y: -1000 },
      { id: "s", x, y: 1000 },
    ],
    walls: [
      { id: "u", from: "a", to: "b", thickness: 75, origin: "user" },
      { id: "w", from: "n", to: "s", thickness: 100, origin: "imported" },
    ],
  };
}

// Typing a length close to the building wall's face (1880 mm away) reaches
// it, with an 80 mm starter.
{
  const d = withWallAt(1930);
  const stop = wallLengthStop(d, d.walls[0], "to", 1875);
  assert.equal(stop?.reached, true);
  assert.equal(stop?.units, 1880);
  assert.deepEqual(stop?.plan.starters, [80]);
}

// The face 1840 mm away: a starter would be 40 mm, so whole panels instead.
{
  const d = withWallAt(1890);
  const stop = wallLengthStop(d, d.walls[0], "to", 1840);
  assert.equal(stop?.reached, false);
  assert.equal(stop?.units, 1800);
  assert.deepEqual(stop?.nearMiss, {
    toWallMm: 1840,
    starterMm: 40,
    fitMm: 10,
  });
}
