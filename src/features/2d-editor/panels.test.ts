// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/panels.test.ts
import assert from "node:assert/strict";
import { snapPoint } from "./geometry";
import { addOpening, setOpeningWidth, type Op } from "./ops";
import { countPanels, fillSpan } from "./panels";
import { emptyDoc, type Doc, type EditorOpening, type Origin } from "./types";

assert.deepEqual(fillSpan(50), { panels: {}, gapMm: 50 });
assert.deepEqual(fillSpan(950), { panels: { 900: 1 }, gapMm: 50 });
assert.deepEqual(fillSpan(1200), { panels: { 900: 1, 300: 1 }, gapMm: 0 });
assert.deepEqual(fillSpan(2450), {
  panels: { 900: 2, 600: 1 },
  gapMm: 50,
});
assert.deepEqual(fillSpan(4350), {
  panels: { 900: 4, 600: 1, 150: 1 },
  gapMm: 0,
});
assert.deepEqual(fillSpan(37), { panels: {}, gapMm: 37 });
assert.deepEqual(fillSpan(0), { panels: {}, gapMm: 0 });

/** A doc at 1 unit = 1 mm. Points are [x, y]; walls are [from, to] or [from, to, origin]. */
function doc(
  points: Record<string, readonly [number, number]>,
  walls: [string, string, Origin?][],
  openings: Omit<EditorOpening, "id" | "origin">[] = [],
): Doc {
  return {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
    nodes: Object.entries(points).map(([id, [x, y]]) => ({ id, x, y })),
    walls: walls.map(([from, to, origin = "user"], i) => ({
      id: `w${i}`,
      from,
      to,
      thickness: 100,
      origin,
    })),
    openings: openings.map((o, i) => ({ ...o, id: `o${i}`, origin: "user" })),
  };
}

const none = { adaptors: 0, tJoints: 0, crosses: 0, gapMm: 0 };

// 0..600 solid, 600..1500 door, 1500..2700 solid, 2700..4500 glass, 4500..5400 solid.
assert.deepEqual(
  countPanels(
    doc(
      { a: [0, 0], b: [5400, 0] },
      [["a", "b"]],
      [
        { wallId: "w0", type: "door", offset: 600, width: 900 },
        { wallId: "w0", type: "window", offset: 2700, width: 1800 },
      ],
    ),
  ),
  { ...none, panels: { 900: 2, 600: 1, 300: 1 }, doors: 1, glass: 2 },
);

// Imported walls and their openings are left out.
assert.deepEqual(
  countPanels(
    doc(
      { a: [0, 0], b: [3000, 0], c: [3000, 2000] },
      [
        ["a", "b", "imported"],
        ["b", "c", "imported"],
      ],
      [{ wallId: "w0", type: "door", offset: 0, width: 900 }],
    ),
  ),
  { ...none, panels: {}, doors: 0, glass: 0 },
);

const corners = (d: Doc) => countPanels(d)!.adaptors;
const L = { a: [0, 0], b: [900, 0], c: [900, 900] } as const;
const U = { ...L, d: [0, 900] } as const;
assert.equal(
  corners(
    doc(L, [
      ["a", "b"],
      ["b", "c"],
    ]),
  ),
  1,
);
assert.equal(
  corners(
    doc(U, [
      ["a", "b"],
      ["b", "c"],
      ["c", "d"],
    ]),
  ),
  2,
);
// A user wall turning off an imported one.
assert.equal(
  corners(
    doc(L, [
      ["a", "b", "imported"],
      ["b", "c"],
    ]),
  ),
  0,
);
// A straight wall split in two.
const split = countPanels(
  doc({ a: [0, 0], b: [900, 0], c: [1800, 0] }, [
    ["a", "b"],
    ["b", "c"],
  ]),
)!;
assert.deepEqual([split.adaptors, split.tJoints], [0, 0]);

const plus = {
  o: [900, 900],
  n: [900, 0],
  e: [1800, 900],
  s: [900, 1800],
  w: [0, 900],
} as const;
const T = countPanels(
  doc(plus, [
    ["o", "n"],
    ["o", "e"],
    ["o", "s"],
  ]),
)!;
assert.deepEqual([T.tJoints, T.crosses, T.adaptors], [1, 0, 0]);
const cross = countPanels(
  doc(plus, [
    ["o", "n"],
    ["o", "e"],
    ["o", "s"],
    ["o", "w"],
  ]),
)!;
assert.deepEqual([cross.tJoints, cross.crosses, cross.adaptors], [0, 1, 0]);

// Starting on a 200 mm building wall's centreline: 100 mm of it is inside, so
// 2450 is built, which leaves 50 mm off the 150 mm grid.
const onBuilding = doc(
  { n: [0, -1000], s: [0, 1000], a: [0, 0], b: [2550, 0] },
  [
    ["n", "s", "imported"],
    ["a", "b"],
  ],
);
onBuilding.walls[0].thickness = 200;
assert.deepEqual(countPanels(onBuilding), {
  ...none,
  panels: { 900: 2, 600: 1 },
  doors: 0,
  glass: 0,
  gapMm: 50,
});

// 1237 mm leaves 37 mm uncovered.
assert.deepEqual(countPanels(doc({ a: [0, 0], b: [1237, 0] }, [["a", "b"]])), {
  ...none,
  panels: { 900: 1, 300: 1 },
  doors: 0,
  glass: 0,
  gapMm: 37,
});

assert.equal(countPanels({ ...doc({}, []), scale: null }), null);

// Openings on user walls come in whole 900 mm panels; plan walls keep any width.
const docOf = (op: Op) => (assert.ok(op.ok, !op.ok ? op.error : ""), op.doc);
const long = doc({ a: [0, 0], b: [5400, 0] }, [["a", "b"]]);
const add = (d: Doc, type: "door" | "window", width: number) =>
  docOf(addOpening(d, "edit", { wallId: "w0", type, centre: 2700, width }));
assert.equal(add(long, "door", 1200).openings[0].width, 900);
const glass = add(long, "window", 1300);
assert.equal(glass.openings[0].width, 900);
assert.equal(
  docOf(setOpeningWidth(glass, "edit", glass.openings[0].id, 1500)).openings[0]
    .width,
  1800,
);
assert.equal(
  docOf(setOpeningWidth(glass, "edit", glass.openings[0].id, 200)).openings[0]
    .width,
  900,
);
const plan = doc({ a: [0, 0], b: [5400, 0] }, [["a", "b", "imported"]]);
const planWidth = (w: number) =>
  docOf(
    addOpening(plan, "review", {
      wallId: "w0",
      type: "window",
      centre: 2700,
      width: w,
    }),
  ).openings[0].width;
assert.equal(planWidth(1300), 1300);

// Openings on user walls land on the 150 mm grid, counted from the building
// wall's face, so the panels either side leave no gap. A door also keeps a
// 150 mm return of wall either side.
const fromBuilding = doc(
  { p: [0, -1000], q: [0, 1000], a: [0, 0], b: [3250, 0] },
  [
    ["p", "q", "imported"],
    ["a", "b"],
  ],
);
fromBuilding.walls[0].thickness = 200;
const clicked = docOf(
  addOpening(fromBuilding, "edit", {
    wallId: "w1",
    type: "door",
    centre: 1337,
    width: 900,
  }),
);
assert.equal(clicked.openings[0].offset, 850); // 100 + 750, not 887
assert.equal(countPanels(clicked)?.gapMm, 0);
// Pushed against the building wall, it stops a return away from its face.
const pushed = docOf(
  addOpening(fromBuilding, "edit", {
    wallId: "w1",
    type: "door",
    centre: 0,
    width: 900,
  }),
);
assert.equal(pushed.openings[0].offset, 250);

// Drawn walls: a free end lands on the 50 mm grid, past any building wall.
const ortho = (cursor: [number, number], offset = 0, d = doc({}, [])) =>
  snapPoint(d, { x: cursor[0], y: cursor[1] }, 20, {
    from: { x: 0, y: 0 },
    ortho: true,
    grid: { step: 50, offset },
  });
assert.deepEqual(ortho([2437, 12]), { point: { x: 2450, y: 0 }, kind: "none" });
assert.deepEqual(ortho([-12, -2437]).point, { x: 0, y: -2450 });
assert.deepEqual(ortho([2560, 0], 100).point, { x: 2550, y: 0 });
// Ending on a wall keeps the wall's position, off the grid or not.
const target = doc({ p: [2437, -500], q: [2437, 500] }, [["p", "q"]]);
assert.deepEqual(ortho([2445, 0], 0, target), {
  point: { x: 2437, y: 0 },
  kind: "wall",
  wallId: "w0",
});

console.log("panels ok");
