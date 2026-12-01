// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/finishable.test.ts
import assert from "node:assert/strict";
import { computeFaces, computeSurfaces } from "./faces";
import { canFinish } from "./finishable";
import { paintSurface } from "./ops";
import { CATALOGUE } from "./schema";
import { emptyDoc, type Doc } from "./types";
import { buildScene } from "./walls3d";

// A 6 × 4 m flat (1 unit = 1 mm) from the plan, with a user wall across it.
const P: Record<string, [number, number]> = {
  a: [0, 0],
  b: [6000, 0],
  c: [6000, 4000],
  d: [0, 4000],
  e: [3000, 0],
  f: [3000, 4000],
};
const doc: Doc = {
  ...emptyDoc,
  scale: { metresPerUnit: 0.001, source: "user" },
  ceilingHeightM: 2.6,
  nodes: Object.entries(P).map(([id, [x, y]]) => ({ id, x, y })),
  walls: [
    ["a", "e", "imported"],
    ["e", "b", "imported"],
    ["b", "c", "imported"],
    ["c", "f", "imported"],
    ["f", "d", "imported"],
    ["d", "a", "imported"],
    ["e", "f", "user"],
  ].map(([from, to, origin], i) => ({
    id: `w${i}`,
    from,
    to,
    thickness: 150,
    origin: origin as "imported" | "user",
  })),
};
const surfaces = computeSurfaces(doc, computeFaces(doc));
const plan = surfaces.filter((s) =>
  s.parts.some((p) => p.wall.origin === "imported"),
);
const find = (facing: string, at: number) =>
  plan.find((s) => s.facing === facing && Math.abs(s.at - at) < 1)!;

// The plan's walls take a finish on the inside, not the outside.
assert.equal(canFinish(doc, find("south", 75)), true); // north wall, inside
assert.equal(canFinish(doc, find("north", -75)), false); // north wall, outside
assert.equal(canFinish(doc, find("west", 5925)), true); // east wall, inside
assert.equal(canFinish(doc, find("east", 6075)), false); // east wall, outside
// The user's wall, both sides.
const drawn = surfaces.filter((s) =>
  s.parts.every((p) => p.wall.origin === "user"),
);
assert.equal(drawn.length, 2);
assert.ok(drawn.every((s) => canFinish(doc, s)));

// Painting a plan wall's inside works; its outside is refused.
const stone = CATALOGUE.materials[0].id;
const inside = paintSurface(doc, find("south", 75), stone);
assert.ok(inside.ok);
assert.equal(paintSurface(doc, find("north", -75), stone).ok, false);

// Lowering the plan's walls cuts their finishes down with them.
const painted = inside.ok ? inside.doc : doc;
const tops = (low: boolean) =>
  buildScene(painted, low)!.finishes.map((q) =>
    Math.max(...q.positions.map((p) => p[1])),
  );
assert.ok(Math.max(...tops(false)) > 2.5);
assert.ok(Math.max(...tops(true)) <= 1.3 + 0.001);

console.log("finishable ok");
