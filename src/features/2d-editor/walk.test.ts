// Run from the repo root:
// npm test -- walk
import assert from "node:assert/strict";
import { Layout } from "@/lib/schema";
import { initialState, reducer } from "./state";
import twoRoom from "./templates/default-2room.json";
import { emptyDoc, type Doc } from "./types";
import { nearLights, walkBlockers, walkStart, walkStep } from "./walk";
import { fromFloor } from "./walls3d";

const flat = reducer(initialState, {
  type: "load-layout",
  layout: Layout.parse(twoRoom),
}).doc;

// The 2-room flat's front door is in its bottom wall (w21, y = 431): the
// walk starts just inside it, facing up into the flat.
{
  const start = walkStart(flat)!;
  assert.ok(start, "a start");
  const p = fromFloor(flat, start.at)!;
  assert.ok(p.y < 431 && p.y > 380, `inside the front door, at y ${p.y}`);
  assert.ok(p.x > 225 && p.x < 290, `in line with it, at x ${p.x}`);
  assert.ok(start.facing.y < -0.99, "facing in");
  assert.equal(start.door, "o9", "the front door");
}

// A room with no door to the outdoors: its middle.
{
  const box: Doc = {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
    ceilingHeightM: 2.7,
    nodes: [
      { id: "a", x: 0, y: 0 },
      { id: "b", x: 4000, y: 0 },
      { id: "c", x: 4000, y: 3000 },
      { id: "d", x: 0, y: 3000 },
    ],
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
  const start = walkStart(box)!;
  assert.ok(Math.hypot(start.at.x, start.at.y) < 0.1, "in the middle");
}

// Walking: stopped by a wall, sliding along it, through a doorway, never
// into furniture.
{
  const blockers = walkBlockers(flat);
  const start = walkStart(flat)!;
  /** Walk `steps` small steps of `move` m from `from`. */
  const walk = (
    from: { x: number; y: number },
    move: { x: number; y: number },
    steps: number,
  ) => {
    let at = from;
    for (let n = 0; n < steps; n++) at = walkStep(at, move, blockers);
    return at;
  };
  // Back out of the front door: the doorway is open, so they leave.
  const out = walk(start.at, { x: 0, y: 0.05 }, 40);
  assert.ok(fromFloor(flat, out)!.y > 431, "out through the front door");
  // Shut, it keeps them in.
  const shut = walkBlockers(flat, ["o9"]);
  let kept = start.at;
  for (let n = 0; n < 40; n++) kept = walkStep(kept, { x: 0, y: 0.05 }, shut);
  assert.ok(fromFloor(flat, kept)!.y < 431, "the shut front door stops them");
  // West across the open kitchen: its far wall (x = 45) stops them.
  const left = walk(start.at, { x: -0.05, y: 0 }, 200);
  const x = fromFloor(flat, left)!.x;
  assert.ok(x > 45 && x < 70, `stopped by the wall, at x ${x}`);
  // Diagonally into that wall: they slide north along it.
  const slid = walk(left, { x: -0.05, y: -0.05 }, 20);
  assert.ok(slid.y < left.y - 0.5, "slid along the wall");
  assert.ok(Math.abs(slid.x - left.x) < 0.01, "and not into it");
  // A sofa in the way stops them short of it.
  const sofa = {
    id: "s",
    type: "sofa" as const,
    x: 240,
    y: 330,
    turnDeg: 0,
    color: "#000000",
  };
  const withSofa = walkBlockers({ ...flat, furniture: [sofa] });
  let at = start.at;
  for (let n = 0; n < 60; n++) at = walkStep(at, { x: 0, y: -0.05 }, withSofa);
  assert.ok(fromFloor(flat, at)!.y > 330, "stopped by the sofa");
}

// No scale: nowhere to stand yet.
assert.equal(walkStart({ ...emptyDoc }), null);

console.log("walk: ok");

// Lights in the walker's room come first, even when another is nearer.
{
  const lights = [
    { at: { x: 5, y: 0 }, room: 0 },
    { at: { x: 1, y: 0 }, room: 1 },
    { at: { x: 2, y: 0 }, room: 1 },
    { at: { x: 4, y: 0 }, room: 0 },
  ];
  assert.deepEqual(
    [...nearLights(lights, { x: 0, y: 0 }, 0, 3)].sort(),
    [0, 1, 3],
  );
  // Outside every room: just the nearest.
  assert.deepEqual(
    [...nearLights(lights, { x: 0, y: 0 }, -1, 2)].sort(),
    [1, 2],
  );
  assert.equal(
    nearLights(lights, { x: 0, y: 0 }, 0, 9).size,
    4,
    "no more than there are",
  );
}
