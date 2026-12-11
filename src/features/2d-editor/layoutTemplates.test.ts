// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/layoutTemplates.test.ts
import assert from "node:assert/strict";
import sample from "@/lib/schema/samples/layout-2room-flexi.json";
import { Layout } from "@/lib/schema";
import { pieceCorners } from "./furniture3d";
import { LAYOUTS, layoutPieces, screenRect } from "./layoutTemplates";
import { wallEnds } from "./geometry";
import { initialState, reducer } from "./state";
import { toFloor } from "./walls3d";

const start = reducer(initialState, {
  type: "load-layout",
  layout: Layout.parse(sample),
});
const doc = start.doc;
const away = { x: 1, y: 1 }; // clear of every wall in the sample

// Every layout's pieces stay inside its outline, however it's turned.
for (const layout of LAYOUTS) {
  for (const turn of [0, 90]) {
    const pieces = layoutPieces(doc, layout, away, turn)!;
    assert.equal(pieces.length, layout.slots.length);
    assert.equal(new Set(pieces.map((p) => p.id)).size, pieces.length);
    const c = toFloor(doc, away)!;
    const [hw, hd] =
      turn === 0 ? [layout.w / 2, layout.d / 2] : [layout.d / 2, layout.w / 2];
    for (const p of pieces) {
      for (const q of pieceCorners(doc, p)!) {
        const f = toFloor(doc, q)!;
        assert.ok(
          Math.abs(f.x - c.x) <= hw + 1e-6 && Math.abs(f.y - c.y) <= hd + 1e-6,
          `${layout.id} at ${turn}°: ${p.type} is outside the layout`,
        );
      }
    }
  }
}

// Adding a layout is one undo step.
const desk = LAYOUTS.find((l) => l.id === "desk-shelf")!;
let s = reducer(start, {
  type: "add-furnitures",
  add: layoutPieces(doc, desk, away, 0)!,
});
assert.equal(s.doc.furniture?.length, 2);
s = reducer(s, { type: "undo" });
assert.equal(s.doc.furniture?.length ?? 0, 0);

// Across a wall, none of it goes in.
const [a, b] = wallEnds(doc, doc.walls[0])!;
const onWall = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
s = reducer(start, {
  type: "add-furnitures",
  add: layoutPieces(doc, desk, onWall, 0)!,
});
assert.equal(s.doc.furniture?.length ?? 0, 0);
assert.ok(s.error);

// The screen runs the layout's width along its front, panel-thin; turned a
// quarter, it runs the other way.
const m = doc.scale!.metresPerUnit;
const flat = screenRect(doc, desk, away, 0)!;
assert.ok(Math.abs((flat.x1 - flat.x0) * m - desk.w) < 1e-6);
assert.ok(Math.abs((flat.y1 - flat.y0) * m - 0.075) < 1e-6);
assert.ok(Math.abs(flat.y0 * m - (away.y * m + desk.d / 2)) < 1e-6);
const side = screenRect(doc, desk, away, 90)!;
assert.ok(Math.abs((side.y1 - side.y0) * m - desk.w) < 1e-6);

console.log("layout templates ok");
