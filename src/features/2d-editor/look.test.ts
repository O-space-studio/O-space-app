// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/look.test.ts
import assert from "node:assert/strict";
import { LOOKS } from "@/lib/looks";
import { applyLook } from "./ops";
import { initialState, reducer } from "./state";
import { emptyDoc, type Doc, type Origin } from "./types";

/** A doc at 1 unit = 1 mm with a 2.7 m ceiling. Walls are [from, to, origin]. */
function doc(
  points: Record<string, readonly [number, number]>,
  walls: [string, string, Origin?][],
): Doc {
  return {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
    ceilingHeightM: 2.7,
    nodes: Object.entries(points).map(([id, [x, y]]) => ({ id, x, y })),
    walls: walls.map(([from, to, origin = "user"], i) => ({
      id: `w${i}`,
      from,
      to,
      thickness: 100,
      origin,
    })),
  };
}

const look = LOOKS[0];
/** Each painted face as "facing length-in-metres material". */
const finishes = (d: Doc) =>
  d.surfaces
    .map((s) => `${s.facing} ${s.to - s.from} ${s.finishes[0].material}`)
    .sort();

// Two separate walls drawn by the user, 4 m and 1.5 m long, plus a 0.6 m stub.
const drawn = doc(
  {
    a: [0, 0],
    b: [4000, 0],
    c: [0, 3000],
    d: [1500, 3000],
    e: [0, 6000],
    f: [600, 6000],
  },
  [
    ["a", "b"],
    ["c", "d"],
    ["e", "f"],
  ],
);
const op = applyLook(drawn, look);
assert.ok(op.ok, !op.ok ? op.error : "");
const faces = finishes(op.doc);
assert.equal(faces.length, 6); // both sides of every wall
// The highlight goes on one face of the longest wall, the main finish elsewhere.
assert.equal(faces.filter((f) => f.endsWith(look.highlight)).length, 1);
assert.ok(
  faces.some((f) => f.includes(" 4000 ") && f.endsWith(look.highlight)),
);
// The accent goes on the shortest face of at least 1 m: the 1.5 m wall, not the stub.
assert.equal(faces.filter((f) => f.endsWith(look.accent)).length, 1);
assert.ok(faces.some((f) => f.includes(" 1500 ") && f.endsWith(look.accent)));
assert.ok(
  faces.filter((f) => f.includes(" 600 ")).every((f) => f.endsWith(look.main)),
);

// The flat's own walls (from a sample or the reader) don't take a look.
const imported = doc({ a: [0, 0], b: [4000, 0] }, [["a", "b", "imported"]]);
const refused = applyLook(imported, look);
assert.ok(!refused.ok && refused.error.startsWith("Draw your O.space walls"));

// No scale or ceiling height: nothing to paint yet.
assert.ok(!applyLook({ ...drawn, ceilingHeightM: null }, look).ok);

// Through the reducer: one undo step takes the whole look off.
const editing = { ...initialState, phase: "edit" as const, doc: drawn };
const applied = reducer(editing, { type: "apply-look", lookId: look.id });
assert.equal(applied.doc.surfaces.length, 6);
assert.equal(reducer(applied, { type: "undo" }).doc.surfaces.length, 0);
assert.ok(reducer(editing, { type: "apply-look", lookId: "nope" }).error);

console.log("look: all checks passed");
