// Run from the repo root: npm test -- staleFinish
import assert from "node:assert/strict";
import { finishAreas } from "@/lib/pricing/pricing";
import {
  computeFaces,
  computeSurfaces,
  shownSurfaces,
  surfaceNeedsRedo,
} from "./faces";
import { paintSurface } from "./ops";
import { claddingPanels } from "./panels";
import { roomItems } from "./roomItems";
import { CATALOGUE } from "./schema";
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

// Finish the north wall's inner face.
const north = computeSurfaces(doc, computeFaces(doc)).find(
  (s) => s.facing === "south" && Math.abs(s.at - 75) < 1,
)!;
const painted = paintSurface(doc, north, CATALOGUE.materials[0].id);
assert.ok(painted.ok);

// Then make the room narrower: that face is no longer the one finished, so
// the 3D view hides the finish.
const resized: Doc = {
  ...painted.doc,
  nodes: painted.doc.nodes.map((n) => (n.x === 6000 ? { ...n, x: 4000 } : n)),
};
const now = computeSurfaces(resized, computeFaces(resized));
assert.ok(surfaceNeedsRedo(resized, resized.surfaces[0], now), "is hidden");

// A hidden finish isn't charged, by room or in total.
const { rooms, others } = roomItems(resized, [], []);
assert.deepEqual(
  [...rooms.map((r) => r.input), others].flatMap((i) => i.finishes),
  [],
);
assert.deepEqual(finishAreas(shownSurfaces(resized)), []);
assert.deepEqual(claddingPanels(resized), {});
// One still shown is charged.
assert.equal(shownSurfaces(painted.doc).length, 1);
