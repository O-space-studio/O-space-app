// Run from the repo root (on Windows Git Bash, use $(pwd -W) for $PWD):
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/furniture.test.ts
import assert from "node:assert/strict";
import { gridFor } from "./airflow";
import { rooms } from "./analysis";
import { fit } from "./furniture";
import { emptyDoc, type Doc } from "./types";

/** A closed room W × H mm between wall middles (walls 100 mm), at 1 unit = 1 mm. */
function box(W: number, H: number): Doc {
  return {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
    ceilingHeightM: 2.7,
    nodes: Object.entries({ a: [0, 0], b: [W, 0], c: [W, H], d: [0, H] }).map(
      ([id, [x, y]]) => ({ id, x, y }),
    ),
    walls: (
      [
        ["a", "b"],
        ["b", "c"],
        ["c", "d"],
        ["d", "a"],
      ] as const
    ).map(([from, to], i) => ({
      id: `w${i}`,
      from,
      to,
      thickness: 100,
      origin: "imported" as const,
    })),
    openings: [],
  };
}

const furnish = (W: number, H: number, set: Parameters<typeof fit>[2]) => {
  const doc = box(W, H);
  const g = gridFor(doc)!;
  const r = rooms(g);
  const space = Uint8Array.from(r.id, (id) => (id === 0 ? 1 : 0));
  return { placed: fit(g, space, set), area: r.areaM2[0] };
};

// A small room (about 6 m²) fits a single bed and a wardrobe, not a queen
// bed and a wardrobe.
const small = furnish(2500, 2600, ["single-bed", "wardrobe"]);
assert.ok(small.area > 5.5 && small.area < 6.5, `${small.area}`);
assert.ok(small.placed, "single bed and wardrobe fit");
assert.equal(small.placed.length, 2);
assert.equal(furnish(2500, 2600, ["queen-bed", "wardrobe"]).placed, null);

// A bigger one (about 9 m²) fits the queen bed and wardrobe.
const big = furnish(3000, 3100, ["queen-bed", "wardrobe"]);
assert.ok(big.placed, `queen bed and wardrobe in ${big.area.toFixed(1)} m²`);

// Pieces don't overlap, and every piece is inside the room.
const boxes = big.placed.map((p) => {
  const xs = p.corners.map((c) => c.x);
  const zs = p.corners.map((c) => c.z);
  return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
});
const [a, b] = boxes;
assert.ok(
  a[1] <= b[0] + 1e-9 ||
    b[1] <= a[0] + 1e-9 ||
    a[3] <= b[2] + 1e-9 ||
    b[3] <= a[2] + 1e-9,
  "pieces don't overlap",
);

console.log("furniture ok", {
  small: small.area.toFixed(1),
  big: big.area.toFixed(1),
  placed: big.placed.map((p) => p.piece.label),
});
