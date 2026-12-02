// Run from the repo root: npm test -- roomItems
import assert from "node:assert/strict";
import { computeFaces, computeSurfaces } from "./faces";
import { paintSurface } from "./ops";
import { countPanels } from "./panels";
import { roomItems } from "./roomItems";
import { CATALOGUE } from "./schema";
import { emptyDoc, type Doc } from "./types";

// A 6 × 4 m flat (1 unit = 1 mm) with a user wall splitting it into two rooms.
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
  ceilingHeightM: 2.4,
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
  furniture: [
    {
      id: "s",
      type: "sofa",
      x: 1500,
      y: 2000,
      turnDeg: 0,
      color: "#8a9a6a",
    },
  ],
};

// The wall between the two rooms is split half each, and nothing is lost.
const [left, right] = roomItems(doc, [], []).rooms;
const whole = countPanels(doc)!;
for (const [width, n] of Object.entries(whole.panels)) {
  assert.equal(left.input.panels[+width], n / 2);
  assert.equal(right.input.panels[+width], n / 2);
  assert.equal(left.shared.panels[+width], n / 2);
}
assert.equal(left.input.starters + right.input.starters, whole.starters);
assert.deepEqual(left.unpriced, ["Flooring", "Sofa"]);
assert.deepEqual(right.unpriced, ["Flooring"]);

// A finish belongs to the room it faces only.
const north = computeSurfaces(doc, computeFaces(doc)).find(
  (s) => s.facing === "south" && s.from < 1000 && Math.abs(s.at - 75) < 1,
)!;
const painted = paintSurface(doc, north, CATALOGUE.materials[0].id);
assert.ok(painted.ok);
if (painted.ok) {
  const { rooms, others } = roomItems(painted.doc, [], []);
  const [a, b] = rooms;
  // Every bit of it is placed, thin strips at the corners included.
  assert.equal(others.finishes.length, 0);
  const area = painted.doc.surfaces[0].finishes.reduce(
    (n, f) => n + (f.to - f.from) * (f.top - f.bottom),
    0,
  );
  assert.ok(Math.abs(a.input.finishes[0].areaSqm - area) < 1e-9);
  assert.equal(a.input.finishes.length, 1);
  assert.equal(b.input.finishes.length, 0);
}

// Nothing until the plan is sized.
assert.deepEqual(roomItems({ ...doc, scale: null }, [], []).rooms, []);

console.log("roomItems ok");
