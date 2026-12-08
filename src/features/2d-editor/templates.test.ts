// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/templates.test.ts
//
// The layouts are read straight from their JSON: templates.ts also imports
// the plan images, which only the Next.js bundler can load.
import assert from "node:assert/strict";
import { Layout } from "@/lib/schema";
import { isWallLocked } from "./ops";
import { docOutlines } from "./outlineDoc";
import {
  docFromLayout,
  initialState,
  planIssues,
  quizBlocker,
  reducer,
} from "./state";
import type { Doc } from "./types";
import default2 from "./templates/default-2room.json";
import default3 from "./templates/default-3room.json";
import default4 from "./templates/default-4room.json";
import default5 from "./templates/default-5room.json";
import white3 from "./templates/white-3room.json";
import white4 from "./templates/white-4room.json";

const underlay = { src: "/plan.png", width: 1000, height: 1000, opacity: 0.4 };
/** The walls' outline corners, per kind, as sorted strings. */
const outlineOf = (doc: Doc) =>
  docOutlines(doc)
    .map(
      (s) =>
        `${s.group} ${s.corners
          .map((c) => `${c.p.x.toFixed(3)},${c.p.y.toFixed(3)}`)
          .sort()
          .join(" ")}`,
    )
    .sort();
const layouts = { default2, default3, default4, default5, white3, white4 };

for (const [name, json] of Object.entries(layouts)) {
  const layout = Layout.parse({ ...json, underlay });
  const state = reducer(initialState, { type: "load-layout", layout });

  // Opens straight into editing: confirmed, to scale, with a ceiling height.
  assert.equal(state.phase, "edit", name);
  assert.ok(state.doc.scale, `${name}: scale`);
  assert.equal(state.doc.ceilingHeightM, 2.6, name);
  // Nothing is lost making the walls blocks on the way in: the same outline,
  // in a wall per block, so never more walls than before.
  assert.deepEqual(
    outlineOf(state.doc),
    outlineOf(docFromLayout(layout)),
    `${name}: walls`,
  );
  assert.ok(state.doc.walls.length <= layout.walls.length, `${name}: blocks`);
  assert.equal(
    state.doc.openings.length,
    layout.openings.length,
    `${name}: openings`,
  );
  // Every wall is the flat's own; the structural ones are locked.
  for (const wall of state.doc.walls) {
    assert.equal(wall.origin, "imported", `${name}: ${wall.id}`);
    if (wall.kind === "structural") {
      assert.ok(isWallLocked(state.phase, wall), `${name}: ${wall.id} locked`);
    }
  }
  // Every opening sits inside its wall.
  const nodes = new Map(state.doc.nodes.map((n) => [n.id, n]));
  for (const opening of state.doc.openings) {
    const wall = state.doc.walls.find((w) => w.id === opening.wallId);
    assert.ok(wall, `${name}: ${opening.id} has a wall`);
    const a = nodes.get(wall.from)!;
    const b = nodes.get(wall.to)!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    assert.ok(opening.offset >= 0, `${name}: ${opening.id} offset`);
    assert.ok(
      opening.offset + opening.width <= length + 1e-6,
      `${name}: ${opening.id} fits`,
    );
  }
  // Picked as a template, it opens to be looked over, then confirms as is.
  const picked = reducer(initialState, {
    type: "load-layout",
    layout,
    template: true,
  });
  assert.equal(picked.phase, "review", `${name}: picked`);
  assert.ok(picked.checkSizes, `${name}: sizes to check`);
  const confirmed = reducer(reducer(picked, { type: "sizes-checked" }), {
    type: "confirm",
  });
  assert.equal(confirmed.phase, "edit", `${name}: confirmed`);
  assert.equal(confirmed.doc.walls, picked.doc.walls, `${name}: same walls`);

  // Nothing blocks the quiz; without a partition the editor only asks first.
  assert.equal(quizBlocker(state), null, name);
  assert.deepEqual(planIssues(state), [], name);

  // Without its scale and ceiling height, both are listed, in that order.
  const bare = {
    ...state,
    doc: { ...state.doc, scale: null, ceilingHeightM: null },
  };
  assert.deepEqual(
    planIssues(bare).map((i) => i.id),
    ["scale-length", "ceiling"],
    `${name}: issues`,
  );
}

console.log("templates: all passed");
