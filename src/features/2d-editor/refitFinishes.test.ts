// Run from the repo root: npm test -- refitFinishes
import assert from "node:assert/strict";
import {
  computeFaces,
  computeSurfaces,
  shownSurfaces,
  type SurfaceGeo,
} from "./faces";
import { paintSurface } from "./ops";
import { refitFinishes } from "./refitFinishes";
import { CATALOGUE } from "./schema";
import { initialState, reducer } from "./state";
import { emptyDoc, type Doc } from "./types";

// A 6 × 4 m room (1 unit = 1 mm).
const doc: Doc = {
  ...emptyDoc,
  scale: { metresPerUnit: 0.001, source: "user" },
  ceilingHeightM: 2.4,
  nodes: [
    { id: "a", x: 0, y: 0 },
    { id: "b", x: 6000, y: 0 },
    { id: "c", x: 6000, y: 4000 },
    { id: "d", x: 0, y: 4000 },
  ],
  walls: ["ab", "bc", "cd", "da"].map((ends, i) => ({
    id: `w${i}`,
    from: ends[0],
    to: ends[1],
    thickness: 150,
    origin: "imported" as const,
  })),
};
const north = computeSurfaces(doc, computeFaces(doc)).find(
  (s: SurfaceGeo) => s.facing === "south" && Math.abs(s.at - 75) < 1,
)!;
const painted = paintSurface(doc, north, CATALOGUE.materials[0].id);
assert.ok(painted.ok);
const finished = painted.doc;
const length = (d: Doc) => d.surfaces[0].finishedAgainst.lengthM;
const narrow = (d: Doc, x: number): Doc => ({
  ...d,
  nodes: d.nodes.map((n) => (n.x === 6000 ? { ...n, x } : n)),
});

// A shorter wall: the same finish, trimmed to it, and shown again.
const short = refitFinishes(finished, narrow(finished, 4000));
assert.deepEqual(short.adjusted, [finished.surfaces[0].id]);
assert.equal(short.removed, 0);
assert.equal(short.doc.surfaces[0].id, finished.surfaces[0].id);
assert.equal(length(short.doc), 3.85);
assert.equal(shownSurfaces(short.doc).length, 1);

// The face is gone: the finish goes with it.
const gone = refitFinishes(finished, {
  ...finished,
  walls: finished.walls.filter((w) => w.id !== "w0"),
});
assert.equal(gone.removed, 1);
assert.deepEqual(gone.doc.surfaces, []);

// In the editor it's one step: undo brings back wall and finish together.
let state = {
  ...initialState,
  phase: "review" as const,
  doc: finished,
} as ReturnType<typeof reducer>;
state = reducer(state, { type: "checkpoint" });
// The east wall dragged in, in two moves.
for (const shift of [-1000, -1000]) {
  state = reducer(state, { type: "slide-wall", id: "w1", shift });
}
assert.equal(length(state.doc), 3.85, "refitted after a drag");
assert.equal(state.refit?.adjusted, 1);
assert.equal(state.past.length, 1);
state = reducer(state, { type: "undo" });
assert.equal(state.doc, finished);
assert.equal(state.refit, undefined);
