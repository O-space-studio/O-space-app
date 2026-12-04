// Run from the repo root:
// npm test -- walk
import assert from "node:assert/strict";
import { Layout } from "@/lib/schema";
import { initialState, reducer } from "./state";
import twoRoom from "./templates/default-2room.json";
import { emptyDoc, type Doc } from "./types";
import { walkStart } from "./walk";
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

// No scale: nowhere to stand yet.
assert.equal(walkStart({ ...emptyDoc }), null);

console.log("walk: ok");
