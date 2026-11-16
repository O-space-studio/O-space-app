// Run from the repo root (on Windows Git Bash, use $(pwd -W) for $PWD):
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/circulation.test.ts
import assert from "node:assert/strict";
import { gridFor } from "./airflow";
import { rooms } from "./analysis";
import { circulation, keepClear } from "./circulation";
import { GOALS } from "./goalPresets";
import { checkLayout, ruleContext, type Proposal } from "./homeRules";
import { addWall } from "./ops";
import { toFloor } from "./walls3d";
import { emptyDoc, type Doc } from "./types";

/**
 * A 6 × 5 m flat at 1 unit = 1 mm: the front door at the north wall's west
 * end, a window on the north wall, and a wall across at y = 3 m with a door
 * in its middle into a bedroom with a south window.
 */
const imported = "imported" as const;
const flat: Doc = {
  ...emptyDoc,
  scale: { metresPerUnit: 0.001, source: "user" },
  ceilingHeightM: 2.7,
  nodes: Object.entries({
    a: [0, 0],
    b: [6000, 0],
    c: [6000, 5000],
    d: [0, 5000],
    e: [0, 3000],
    f: [6000, 3000],
  }).map(([id, [x, y]]) => ({ id, x, y })),
  walls: (
    [
      ["a", "b"],
      ["b", "f"],
      ["f", "c"],
      ["c", "d"],
      ["d", "e"],
      ["e", "a"],
      ["e", "f"],
    ] as const
  ).map(([from, to], i) => ({
    id: `w${i}`,
    from,
    to,
    thickness: 100,
    origin: imported,
  })),
  openings: [
    {
      id: "front",
      wallId: "w0",
      type: "door",
      offset: 300,
      width: 900,
      origin: imported,
    },
    {
      id: "north",
      wallId: "w0",
      type: "window",
      offset: 3500,
      width: 1200,
      origin: imported,
    },
    {
      id: "bed",
      wallId: "w6",
      type: "door",
      offset: 2550,
      width: 900,
      origin: imported,
    },
    {
      id: "south",
      wallId: "w3",
      type: "window",
      offset: 2500,
      width: 1000,
      origin: imported,
    },
  ],
};

const g = gridFor(flat)!;
const r = rooms(g);
const c = circulation(g, flat, r);

// There's a route from the front door to the bedroom door, about as long as
// walking straight there (from x ≈ 0.75 m to 3 m, and 3 m down).
const toBed = c.routes.find((x) => "door" in x.to && x.to.door === "bed");
assert.ok(toBed, "a route to the bedroom door");
assert.ok(
  toBed.lengthM > 3 && toBed.lengthM < 6,
  `route length ${toBed.lengthM}`,
);
// Its middle is kept clear, and so is the floor in front of the door.
const keep = keepClear(g, c, null);
const mid = toBed.cells[toBed.cells.length >> 1];
assert.equal(keep[mid], 1);
const inFront = toFloor(flat, { x: 3000, y: 2500 })!;
assert.equal(
  keep[g.at(inFront.x, inFront.y)],
  1,
  "in front of the bedroom door",
);

// The rules: a wall that makes people walk all the way round fails; one in
// the far corner, away from every route, is fine.
const ctx = ruleContext(
  flat,
  g,
  r,
  GOALS.wfh,
  (metres) => metres / flat.scale!.metresPerUnit,
);
const room =
  r.id[
    g.at(
      toFloor(flat, { x: 3000, y: 1500 })!.x,
      toFloor(flat, { x: 3000, y: 1500 })!.y,
    )
  ];
const judge = (
  from: { x: number; y: number },
  to: { x: number; y: number },
) => {
  const op = addWall(flat, "edit", { from, to, thickness: 80 });
  assert.ok(op.ok);
  const g2 = gridFor(op.doc)!;
  const proposal: Proposal = {
    doc: op.doc,
    kind: "slide",
    builds: true,
    room,
    tag: null,
    lines: [[from, to]],
  };
  return checkLayout(proposal, g2, rooms(g2), ctx);
};
const across = judge({ x: 0, y: 1500 }, { x: 4500, y: 1500 });
assert.ok(across, "a wall across the way to the bedroom fails");
assert.equal(judge({ x: 5500, y: 0 }, { x: 5500, y: 800 }), null);

console.log("circulation ok", {
  routes: c.routes.map(
    (x) =>
      `${"door" in x.to ? x.to.door : `room ${x.to.room}`} ${x.lengthM.toFixed(1)} m`,
  ),
  across,
});
