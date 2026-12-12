// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/layoutTemplates.test.ts
import assert from "node:assert/strict";
import sample from "@/lib/schema/samples/layout-2room-flexi.json";
import { Layout } from "@/lib/schema";
import { pieceCorners } from "./furniture3d";
import {
  AREA_ID,
  AREA_SIDE,
  LAYOUTS,
  fits,
  outlineOf,
  slotsFor,
  spaceBox,
  spaceLabel,
  spacePieces,
  spaceSize,
} from "./layoutTemplates";
import { initialState, reducer } from "./state";
import { toFloor } from "./walls3d";

const doc = reducer(initialState, {
  type: "load-layout",
  layout: Layout.parse(sample),
}).doc;
const at = { x: 380, y: 550 };

// A layout's space holds its pieces' outline, with room in front for a
// chair and a way past: two desks need a real study, not a corridor.
for (const layout of LAYOUTS) {
  const o = outlineOf(slotsFor(layout));
  const { w, d } = spaceSize(layout.id);
  assert.equal(w, o.w);
  assert.ok(d >= o.d + 0.9);
}
assert.ok(Math.abs(spaceSize("two-desks").d - 2.4) < 1e-9);
assert.deepEqual(spaceSize(AREA_ID), { w: AREA_SIDE, d: AREA_SIDE });

// Its box is that size, and swaps sides when turned a quarter.
for (const turn of [0, 90]) {
  const { w, d } = spaceSize("desk-shelf");
  const corners = pieceCorners(
    doc,
    spaceBox({ layout: "desk-shelf", ...at, turn }),
  )!.map((q) => toFloor(doc, q)!);
  const span = (k: "x" | "y") =>
    Math.max(...corners.map((c) => c[k])) -
    Math.min(...corners.map((c) => c[k]));
  const [sx, sy] = turn === 0 ? [w, d] : [d, w];
  assert.ok(Math.abs(span("x") - sx) < 1e-6 && Math.abs(span("y") - sy) < 1e-6);
}

// Suggested pieces stay inside their space, however it's turned, and an
// area suggests none.
for (const turn of [0, 90, 180, 270]) {
  for (const layout of LAYOUTS) {
    const space = { layout: layout.id, ...at, turn };
    const inner = pieceCorners(doc, spaceBox(space))!.map((q) =>
      toFloor(doc, q)!,
    );
    const lo = (k: "x" | "y") => Math.min(...inner.map((c) => c[k])) - 1e-6;
    const hi = (k: "x" | "y") => Math.max(...inner.map((c) => c[k])) + 1e-6;
    for (const p of spacePieces(doc, space)!) {
      for (const q of pieceCorners(doc, p)!) {
        const f = toFloor(doc, q)!;
        assert.ok(
          f.x >= lo("x") && f.x <= hi("x") && f.y >= lo("y") && f.y <= hi("y"),
        );
      }
    }
  }
}
assert.equal(spacePieces(doc, { layout: AREA_ID, ...at, turn: 0 }), null);

// Names, sizes and what each fits read plainly.
assert.equal(spaceLabel("desk-shelf"), "Work area · 2.7 × 2.4 m");
assert.equal(spaceLabel(AREA_ID), "New space · 2.0 × 2.0 m");
assert.equal(
  fits(LAYOUTS.find((l) => l.id === "desk-shelf")!),
  "a desk and a bookshelf",
);
assert.equal(
  fits(LAYOUTS.find((l) => l.id === "two-armchairs")!),
  "2 armchairs and a floor lamp",
);

console.log("layout templates ok");
