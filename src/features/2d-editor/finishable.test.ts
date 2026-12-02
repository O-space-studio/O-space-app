// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/finishable.test.ts
import assert from "node:assert/strict";
import { computeFaces, computeSurfaces } from "./faces";
import { canFinish } from "./finishable";
import { paintSurface } from "./ops";
import { claddingPanels, fillSpan } from "./panels";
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

// Finishes on the plan's walls need cladding: the core panels an ö.Wall the
// same length would use. The user's wall needs none.
const northInside = find("south", 75);
const lengthMm = Math.round(northInside.to - northInside.from);
assert.deepEqual(claddingPanels(painted), fillSpan(lengthMm).panels);
const userOnly = paintSurface(doc, drawn[0], stone);
assert.ok(userOnly.ok);
assert.deepEqual(claddingPanels(userOnly.ok ? userOnly.doc : doc), {});
// A door in the plan wall isn't clad, nor the strip above it.
const withDoor: Doc = {
  ...doc,
  openings: [
    {
      id: "o1",
      wallId: "w0",
      type: "door",
      offset: 1000,
      width: 900,
      origin: "imported",
    },
  ],
};
const doorFace = computeSurfaces(withDoor, computeFaces(withDoor)).find(
  (s) => s.facing === "south" && Math.abs(s.at - 75) < 1 && s.from < 1000,
)!;
const doored = paintSurface(withDoor, doorFace, stone);
assert.ok(doored.ok);
const cladMm = Object.entries(
  claddingPanels(doored.ok ? doored.doc : doc),
).reduce((sum, [w, n]) => sum + Number(w) * n, 0);
assert.ok(cladMm <= doorFace.to - doorFace.from - 900 + 1);
assert.ok(cladMm > doorFace.to - doorFace.from - 900 - 300);

// A plan window is finished below its sill and above its head, and neither
// strip is clad. A user's glass panel is full height, so it gets no strips.
const windowed = (origin: "imported" | "user") => {
  const withWindow: Doc = {
    ...withDoor,
    openings: [{ ...withDoor.openings[0], type: "window", origin }],
  };
  const done = paintSurface(withWindow, doorFace, stone);
  assert.ok(done.ok);
  return done.ok ? done.doc : withWindow;
};
const strips = (d: Doc) =>
  d.surfaces[0].finishes
    .filter((f) => Math.abs(f.to - f.from - 0.9) < 0.001)
    .map((f) => [f.bottom, f.top]);
assert.deepEqual(strips(windowed("imported")), [
  [0, 0.9],
  [2.1, 2.6],
]);
assert.deepEqual(strips(windowed("user")), []);
assert.deepEqual(
  claddingPanels(windowed("imported")),
  claddingPanels(windowed("user")),
);

console.log("finishable ok");
