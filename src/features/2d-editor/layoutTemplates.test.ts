// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/layoutTemplates.test.ts
import assert from "node:assert/strict";
import sample from "@/lib/schema/samples/layout-2room-flexi.json";
import { Layout } from "@/lib/schema";
import { pieceCorners } from "./furniture3d";
import {
  LAYOUTS,
  SIZES,
  areaBox,
  layoutPieces,
  outlineOf,
  slotsFor,
} from "./layoutTemplates";
import { wallEnds } from "./geometry";
import { initialState, reducer } from "./state";
import { toFloor } from "./walls3d";

const start = reducer(initialState, {
  type: "load-layout",
  layout: Layout.parse(sample),
});
const doc = start.doc;
const away = { x: 1, y: 1 }; // clear of every wall in the sample

// Every layout's pieces stay inside its outline, at every size, however it's turned.
for (const layout of LAYOUTS) {
  for (const size of SIZES) {
    const box = outlineOf(slotsFor(layout, size));
    for (const turn of [0, 90]) {
      const pieces = layoutPieces(doc, layout, size, away, turn)!;
      assert.equal(pieces.length, layout.pieces.length);
      assert.equal(new Set(pieces.map((p) => p.id)).size, pieces.length);
      const c = toFloor(doc, away)!;
      const [hw, hd] =
        turn === 0 ? [box.w / 2, box.d / 2] : [box.d / 2, box.w / 2];
      for (const p of pieces) {
        for (const q of pieceCorners(doc, p)!) {
          const f = toFloor(doc, q)!;
          assert.ok(
            Math.abs(f.x - c.x) <= hw + 1e-6 &&
              Math.abs(f.y - c.y) <= hd + 1e-6,
            `${layout.id} ${size} at ${turn}°: ${p.type} is outside the layout`,
          );
        }
      }
    }
  }
}

// An area's box is its size, and swaps sides when turned a quarter.
for (const turn of [0, 90]) {
  const corners = pieceCorners(doc, areaBox(away, "L", turn))!.map((q) =>
    toFloor(doc, q)!,
  );
  const span = (k: "x" | "y") =>
    Math.max(...corners.map((c) => c[k])) -
    Math.min(...corners.map((c) => c[k]));
  const [w, d] = turn === 0 ? [2.5, 3] : [3, 2.5];
  assert.ok(Math.abs(span("x") - w) < 1e-6 && Math.abs(span("y") - d) < 1e-6);
}

// A small desk is stored at its own width; the usual size isn't stored.
const desk = LAYOUTS.find((l) => l.id === "desk-shelf")!;
assert.equal(layoutPieces(doc, desk, "S", away, 0)![0].w, 1.2);
assert.equal(layoutPieces(doc, desk, "M", away, 0)![0].w, undefined);

// Adding a layout is one undo step.
let s = reducer(start, {
  type: "add-furnitures",
  add: layoutPieces(doc, desk, "M", away, 0)!,
});
assert.equal(s.doc.furniture?.length, 2);
s = reducer(s, { type: "undo" });
assert.equal(s.doc.furniture?.length ?? 0, 0);

// Across a wall, none of it goes in.
const [a, b] = wallEnds(doc, doc.walls[0])!;
const onWall = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
s = reducer(start, {
  type: "add-furnitures",
  add: layoutPieces(doc, desk, "M", onWall, 0)!,
});
assert.equal(s.doc.furniture?.length ?? 0, 0);
assert.ok(s.error);

console.log("layout templates ok");
