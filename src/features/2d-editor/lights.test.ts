// Run from the repo root:
// npm test -- lights
import assert from "node:assert/strict";
import { autoLights } from "./lights";
import { detectRooms } from "./rooms";
import { emptyDoc, type Doc } from "./types";

// A 4 x 3 m room, walls 100 mm thick.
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
const found = detectRooms(box)!;
assert.equal(found.rooms.length, 1, "one room");
const area = found.rooms[0].areaM2;

/** Inside the room, at least `m` from its walls. */
const inside = (p: { x: number; y: number }, m: number) =>
  p.x > 50 + m * 1000 &&
  p.x < 3950 - m * 1000 &&
  p.y > 50 + m * 1000 &&
  p.y < 2950 - m * 1000;

// A bedroom: a few warm downlights, spread out, in from the walls.
{
  const lights = autoLights(box, found, ["bedroom"]);
  // Enough for 100 lux, filling whole rows of an even grid.
  const needed = Math.max(1, Math.round((area * 100) / 700));
  assert.ok(
    lights.length >= needed && lights.length <= needed * 2,
    `${lights.length} lights for ${needed}`,
  );
  for (const l of lights) {
    assert.equal(l.type, "downlight");
    assert.equal(l.tone, "warm");
    assert.ok(inside(l, 0.4), `in from the walls: ${l.x}, ${l.y}`);
  }
  const xs = new Set(lights.map((l) => Math.round(l.x)));
  assert.ok(xs.size > 1 || lights.length === 1, "spread across the room");
}

// A kitchen is lit brighter and whiter; a room of unknown kind, neutral.
{
  const kitchen = autoLights(box, found, ["kitchen"]);
  assert.ok(kitchen.length > autoLights(box, found, ["bedroom"]).length);
  assert.ok(kitchen.every((l) => l.tone === "warm-white"));
  assert.ok(
    autoLights(box, found, [null]).every((l) => l.tone === "warm-white"),
  );
  assert.ok(
    autoLights(box, found, ["bathroom"]).every((l) => l.tone === "cool"),
  );
}

// A dining table gets a pendant over it, and no downlight right beside it.
{
  const dining: Doc = {
    ...box,
    furniture: [
      {
        id: "t",
        type: "dining-table",
        x: 2000,
        y: 1500,
        turnDeg: 0,
        color: "#8a7f72",
      },
    ],
  };
  const lights = autoLights(dining, detectRooms(dining)!, ["living"]);
  const pendants = lights.filter((l) => l.type === "pendant");
  assert.equal(pendants.length, 1);
  assert.ok(Math.hypot(pendants[0].x - 2000, pendants[0].y - 1500) < 1);
  for (const l of lights.filter((l) => l.type === "downlight")) {
    assert.ok(Math.hypot(l.x - 2000, l.y - 1500) > 800, "clear of the pendant");
  }
}

console.log("lights ok");
