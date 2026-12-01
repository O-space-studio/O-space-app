// Run from the repo root:
// npm test -- panels
import assert from "node:assert/strict";
import { snapPoint } from "./geometry";
import { addOpening, doorSlots, setOpeningWidth, type Op } from "./ops";
import {
  countPanels,
  fillSpan,
  nearestBuildable,
  planSpan,
  wallPieces,
} from "./panels";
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

const none = {
  adaptors: 0,
  tJoints: 0,
  crosses: 0,
  caps: 0,
  starters: 0,
  gapMm: 0,
};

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
  {
    ...none,
    panels: { 900: 2, 600: 1, 300: 1 },
    doors: 1,
    glass: { 1200: 1, 600: 1 },
  },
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
  { ...none, panels: {}, doors: 0, glass: {} },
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
// 2450 is built: a 50 mm starter on the building wall, then 2400 of panels.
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
  glass: {},
  starters: 1,
});

// 1237 mm with no building wall at either end leaves 37 mm uncovered.
assert.deepEqual(countPanels(doc({ a: [0, 0], b: [1237, 0] }, [["a", "b"]])), {
  ...none,
  panels: { 900: 1, 300: 1 },
  doors: 0,
  glass: {},
  gapMm: 37,
});

assert.equal(countPanels({ ...doc({}, []), scale: null }), null);

// A door on a user wall is the 900 mm module; glass is a run of 600, 900 and
// 1200 mm panels, so whole 300 mm steps from 600. Plan walls keep any width.
const docOf = (op: Op) => (assert.ok(op.ok, !op.ok ? op.error : ""), op.doc);
const long = doc({ a: [0, 0], b: [5400, 0] }, [["a", "b"]]);
const add = (d: Doc, type: "door" | "window", width: number) =>
  docOf(addOpening(d, "edit", { wallId: "w0", type, centre: 2700, width }));
assert.equal(add(long, "door", 1200).openings[0].width, 900);
const glass = add(long, "window", 1300);
assert.equal(glass.openings[0].width, 1200);
const resized = (mm: number) =>
  docOf(setOpeningWidth(glass, "edit", glass.openings[0].id, mm)).openings[0]
    .width;
assert.equal(resized(1500), 1500);
assert.equal(resized(1640), 1500);
assert.equal(resized(200), 600);
// 1500 mm of glass is a 900 and a 600 panel, counted by size.
assert.deepEqual(
  countPanels(docOf(setOpeningWidth(glass, "edit", glass.openings[0].id, 1500)))
    ?.glass,
  {
    900: 1,
    600: 1,
  },
);
// A partition too short for the glass asked for gets the widest run that fits.
const short = doc({ a: [0, 0], b: [750, 0] }, [["a", "b"]]);
assert.equal(
  docOf(
    addOpening(short, "edit", {
      wallId: "w0",
      type: "window",
      centre: 375,
      width: 900,
    }),
  ).openings[0].width,
  600,
);
const tiny = addOpening(doc({ a: [0, 0], b: [450, 0] }, [["a", "b"]]), "edit", {
  wallId: "w0",
  type: "window",
  centre: 225,
  width: 900,
});
assert.ok(!tiny.ok && /at least 600 mm/.test(tiny.error));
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

// ---- starter panels: 50–100 mm, only at an end on a building wall, as few
// as will do, two sharing what's left evenly.
assert.deepEqual(planSpan(1800, 0), {
  starters: [],
  panels: [900, 900],
  gapMm: 0,
});
// One end on a wall: whole steps, or the 50 mm after each.
assert.deepEqual(planSpan(1800, 1).starters, []);
assert.deepEqual(planSpan(1872, 1), {
  starters: [72],
  panels: [900, 900],
  gapMm: 0,
});
assert.equal(planSpan(1820, 1).gapMm, 20);
assert.equal(planSpan(1930, 1).gapMm > 0, true);
// Both ends on walls: any length. One starter when that does it...
assert.deepEqual(planSpan(1900, 2), {
  starters: [100],
  panels: [900, 900],
  gapMm: 0,
});
// ...two when it doesn't, sharing what's left.
assert.deepEqual(planSpan(1925, 2), {
  starters: [63, 62],
  panels: [900, 900],
  gapMm: 0,
});
assert.deepEqual(planSpan(1820, 2), {
  starters: [85, 85],
  panels: [900, 600, 150],
  gapMm: 0,
});
// Only starters, between two walls close together.
assert.deepEqual(planSpan(130, 2), {
  starters: [65, 65],
  panels: [],
  gapMm: 0,
});
for (let mm = 50; mm <= 3000; mm++) {
  assert.equal(planSpan(mm, 2).gapMm, 0, `${mm} mm between two walls`);
}

// The nearest length that can be built.
assert.equal(nearestBuildable(1820, 0), 1800);
assert.equal(nearestBuildable(1880, 0), 1950);
assert.equal(nearestBuildable(1820, 1), 1800);
assert.equal(nearestBuildable(1840, 1), 1850);
assert.equal(nearestBuildable(1872, 1), 1872);
assert.equal(nearestBuildable(1930, 1), 1950);
assert.equal(nearestBuildable(1931.5, 2), 1931.5);
assert.equal(nearestBuildable(20, 0), 150);
assert.equal(nearestBuildable(20, 1), 50);

// A wall from one building wall to another: starters at both ends.
const across = doc(
  {
    p: [0, -1000],
    q: [0, 1000],
    r: [2000, -1000],
    t: [2000, 1000],
    a: [100, 0],
    b: [1900, 0],
  },
  [
    ["p", "q", "imported"],
    ["r", "t", "imported"],
    ["a", "b"],
  ],
);
across.walls[0].thickness = 200;
across.walls[1].thickness = 200;
// 1800 mm: whole panels, no starter needed.
assert.deepEqual(countPanels(across), {
  ...none,
  panels: { 900: 2 },
  doors: 0,
  glass: {},
});
// 1925 mm: a starter at each end.
across.nodes[1 + 3] = { id: "a", x: 37.5, y: 0 };
across.nodes[5] = { id: "b", x: 1962.5, y: 0 };
across.walls[0].thickness = 75;
across.walls[1].thickness = 75;
const ends = wallPieces(across, across.walls[2])!;
assert.deepEqual(
  ends.map((p) => [p.kind, p.mm]),
  [
    ["starter", 63],
    ["panel", 900],
    ["panel", 900],
    ["starter", 62],
  ],
);
// One starter that either end could take goes at the left one.
across.nodes[5] = { id: "b", x: 1937.5, y: 0 };
assert.deepEqual(
  wallPieces(across, across.walls[2])!.map((p) => p.kind),
  ["starter", "panel", "panel"],
);

// Doors and windows line up with the panels after a starter. 3200 mm from a
// building wall's face is a 50 mm starter and 3150 of panels, so doors go
// 50 mm further along than they would without it.
const withStarter = doc(
  { p: [0, -1000], q: [0, 1000], a: [0, 0], b: [3300, 0] },
  [
    ["p", "q", "imported"],
    ["a", "b"],
  ],
);
withStarter.walls[0].thickness = 200;
assert.equal(countPanels(withStarter)!.starters, 1);
// The face is at 100; then the starter, then a 150 mm return.
assert.deepEqual(
  doorSlots(withStarter, withStarter.walls[1]),
  [300, 1200, 2100],
);
const doored = docOf(
  addOpening(withStarter, "edit", {
    wallId: "w1",
    type: "door",
    centre: 1337,
    width: 900,
  }),
);
assert.equal(doored.openings[0].offset, 900); // 300 + 4 steps, not 887
assert.deepEqual(
  [countPanels(doored)!.starters, countPanels(doored)!.gapMm],
  [1, 0],
);

console.log("panels ok");
