// Run from the repo root: npm test -- encloseSet
import assert from "node:assert/strict";
import sample from "@/lib/schema/samples/layout-2room-flexi.json";
import { Layout } from "@/lib/schema";
import { FRONT_M, setOutline } from "./encloseSet";
import { pieceCorners } from "./furniture3d";
import { LAYOUTS, layoutPieces } from "./layoutTemplates";
import { initialState, reducer } from "./state";
import { toFloor } from "./walls3d";

const doc = reducer(initialState, {
  type: "load-layout",
  layout: Layout.parse(sample),
}).doc;
const layout = LAYOUTS.find((l) => l.id === "desk-shelf")!;
const floor = (vs: { x: number; y: number }[]) =>
  vs.map((v) => toFloor(doc, v)!);
const span = (vs: { x: number; y: number }[], k: "x" | "y") => [
  Math.min(...vs.map((v) => v[k])),
  Math.max(...vs.map((v) => v[k])),
];

// Facing south (0°) the outline reaches FRONT_M past the pieces' front; facing
// west (90°) it reaches past their west side. It holds every piece.
for (const [turn, k, sign] of [
  [0, "y", 1],
  [90, "x", -1],
] as const) {
  const pieces = layoutPieces(doc, layout, { x: 380, y: 550 }, turn)!;
  const outline = floor(setOutline(doc, pieces)!.corners);
  const all = floor(pieces.flatMap((p) => pieceCorners(doc, p)!));
  const [lo, hi] = span(outline, k);
  const [plo, phi] = span(all, k);
  const reach = sign > 0 ? hi - phi : plo - lo;
  assert.ok(Math.abs(reach - FRONT_M) < 1e-6, `${turn}°: room in front`);
  for (const axis of ["x", "y"] as const) {
    const [a, b] = span(outline, axis);
    for (const c of all) {
      assert.ok(c[axis] >= a - 1e-6 && c[axis] <= b + 1e-6, "holds the set");
    }
  }
}

// Pieces turned different ways have no one outline.
const pieces = layoutPieces(doc, layout, { x: 380, y: 550 }, 0)!;
assert.equal(setOutline(doc, [pieces[0], { ...pieces[1], turnDeg: 90 }]), null);

console.log("encloseSet ok");
