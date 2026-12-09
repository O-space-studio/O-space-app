// Run from the repo root (on Windows Git Bash, use $(pwd -W) for $PWD):
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/suggest.test.ts
import assert from "node:assert/strict";
import { gridFor, type Grid } from "./airflow";
import { dividerCells, doorZones, rooms, windowRooms } from "./analysis";
import { reachableRooms } from "./circulation";
import { wallLength } from "./geometry";
import { GOALS } from "./goalPresets";
import {
  checkLayout,
  nearOpening,
  ruleContext,
  type Proposal,
} from "./homeRules";
import { addWall } from "./ops";
import { cellCentre, guessTypes, roomBoxes } from "./roomTypes";
import { fromFloor, toFloor } from "./walls3d";
import { suggest, suggestAll, type SuggestRequest } from "./suggest";
import { emptyDoc, type Doc, type EditorOpening } from "./types";

/**
 * A flat W × H mm at 1 unit = 1 mm: a front door at the north wall's west
 * end, a window on the north and south walls, and optionally a solid user
 * partition across the middle (e–f).
 */
function flat(W: number, H: number, partition = false): Doc {
  const imported = "imported" as const;
  const walls: [string, string][] = [
    ["a", "b"],
    ["b", "f"],
    ["f", "c"],
    ["c", "d"],
    ["d", "e"],
    ["e", "a"],
  ];
  const openings: Omit<EditorOpening, "id">[] = [
    { wallId: "w0", type: "door", offset: 300, width: 900, origin: imported },
    {
      wallId: "w0",
      type: "window",
      offset: W / 2,
      width: 1000,
      origin: imported,
    },
    {
      wallId: "w3",
      type: "window",
      offset: W / 2 - 500,
      width: 1000,
      origin: imported,
    },
  ];
  return {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
    ceilingHeightM: 2.7,
    nodes: Object.entries({
      a: [0, 0],
      b: [W, 0],
      c: [W, H],
      d: [0, H],
      e: [0, H / 2],
      f: [W, H / 2],
    }).map(([id, [x, y]]) => ({ id, x, y })),
    walls: [
      ...walls.map(([from, to], i) => ({
        id: `w${i}`,
        from,
        to,
        thickness: 100,
        origin: imported,
      })),
      ...(partition
        ? [
            {
              id: "w9",
              from: "e",
              to: "f",
              thickness: 100,
              origin: "user" as const,
            },
          ]
        : []),
    ],
    openings: openings.map((o, i) => ({ ...o, id: `o${i}` })),
  };
}

const request = (
  doc: Doc,
  goalId: SuggestRequest["goalId"],
  target: { x: number; y: number } | null,
): SuggestRequest => ({
  doc,
  wind: "N",
  goalId,
  target,
  tags: [],
  dividers: [],
  thickness: 100,
});

/** Total length of the plan's imported walls: suggestions may split them, never move or remove them. */
const importedLength = (d: Doc) =>
  d.walls
    .filter((w) => w.origin === "imported")
    .reduce((sum, w) => sum + wallLength(d, w), 0);

/**
 * Whether the cell can be walked to from the front door: split the plan at
 * the cell's row with a boundary, so the far side is its own room, and ask.
 */
function walkable(g: Grid, d: Doc, cell: number) {
  const c = cellCentre(g, cell);
  const p = fromFloor(d, { x: c.x, y: c.z })!;
  const cut = dividerCells(g, d, [
    { id: "probe", a: { x: 0, y: p.y - 700 }, b: { x: 6000, y: p.y - 700 } },
  ]);
  const r = rooms(g, cut);
  return reachableRooms(g, d, r)[r.id[cell]];
}

const big = flat(6000, 5000);
const centre = { x: 3000, y: 2500 };

// A nursery in a big open room: every idea is a room of at least 6.5 m²,
// with a window, offered in each style; a wall with a door splits the room
// in two, and marking it builds nothing.
const nursery = suggestAll(request(big, "nursery", centre));
assert.ok(nursery.ideas.length > 0, `nursery: ${nursery.message}`);
for (const idea of nursery.ideas) {
  assert.ok(idea.room, idea.title);
  assert.ok(idea.room.areaM2 >= 6.5, `${idea.title}: ${idea.room.areaM2}`);
  assert.ok(idea.room.hasWindow, `${idea.title} has daylight`);
  assert.ok(idea.styles.some((v) => v.style === idea.recommended));
  for (const v of idea.styles) {
    assert.ok(v.tag?.visibility === "hidden" && v.tag.type === "bedroom");
    assert.ok(Math.abs(importedLength(v.doc) - importedLength(big)) < 1);
    if (v.style === "mark") {
      assert.equal(v.panelsDelta, 0);
      assert.equal(v.newWallIds.length, 0);
      assert.ok(v.dividers.length > 0, "marked with boundaries");
      continue;
    }
    const g = gridFor(v.doc)!;
    const r = rooms(g, dividerCells(g, v.doc, v.dividers));
    assert.equal(r.count, 2, `${idea.title} (${v.style})`);
    // Daylight: every room keeps a window.
    assert.ok(windowRooms(g, v.doc, r).every(Boolean), `${v.style} is lit`);
    if (v.style === "door") {
      const door = v.doc.openings.find(
        (o) => v.newWallIds.includes(o.wallId) && o.type === "door",
      );
      assert.equal(door?.width, 900, `${idea.title} has a door`);
    }
  }
}
const firstStyles = nursery.ideas[0].styles.map((v) => v.style);
assert.ok(firstStyles.includes("mark"), `${firstStyles}`);
assert.ok(
  firstStyles.includes("door") || firstStyles.includes("screen"),
  `${firstStyles}`,
);

// A door can be shut, so a nursery behind one is private: some idea's
// wall-with-a-door says so.
assert.ok(
  nursery.ideas.some((i) =>
    i.styles.some(
      (v) =>
        v.style === "door" &&
        v.goals.gained.includes("Nobody walking past can see into Nursery"),
    ),
  ),
  JSON.stringify(nursery.ideas.map((i) => i.styles.map((v) => v.goals))),
);

// No new wall comes near a door or window. One can't be drawn through a
// window at all, but one just beside it would cover its frame, and one
// running just in front of it would block it; one well clear of the front
// door (0.3 m past its frame) is fine.
const mm = (metres: number) => metres * 1000;
const onWindow = addWall(big, "user", {
  from: { x: 2980, y: 0 },
  to: { x: 2980, y: 2000 },
  thickness: 100,
});
assert.ok(onWindow.ok);
assert.equal(nearOpening(big, onWindow.doc, mm)?.id, "o1");
// A wall may meet a window wall where two windows meet (a mullion), but not
// in the middle of a pane.
const panes: Doc = {
  ...big,
  openings: big.openings.flatMap((o) =>
    o.id === "o1"
      ? [
          { ...o, id: "o1a", width: 500 },
          { ...o, id: "o1b", offset: o.offset + 500, width: 500 },
        ]
      : [o],
  ),
};
const toWindow = (x: number) => {
  const op = addWall(panes, "user", {
    from: { x, y: 0 },
    to: { x, y: 2000 },
    thickness: 100,
  });
  return op.ok ? nearOpening(panes, op.doc, mm) : "refused";
};
assert.equal(toWindow(3500), null, "at the mullion");
// The editor won't even split a wall through a pane.
assert.equal(toWindow(3200), "refused", "mid-pane");
const beside = toWindow(2960);
assert.ok(
  beside !== "refused" && beside?.id === "o1a",
  "just beside the frame",
);
// One running along the glass, 30 cm in front of it, isn't allowed either.
const inFront = addWall(big, "user", {
  from: { x: 2600, y: 300 },
  to: { x: 4400, y: 300 },
  thickness: 100,
});
assert.ok(inFront.ok);
{
  const g0 = gridFor(big)!;
  const r0 = rooms(g0);
  const ctx = ruleContext(big, g0, r0, GOALS.wfh, mm);
  const g1 = gridFor(inFront.doc)!;
  const proposal: Proposal = {
    doc: inFront.doc,
    kind: "slide",
    builds: true,
    room: -1,
    tag: null,
    lines: [
      [
        { x: 2600, y: 300 },
        { x: 4400, y: 300 },
      ],
    ],
  };
  assert.equal(
    checkLayout(proposal, g1, rooms(g1), ctx),
    "would run along a window",
  );
}
const clear = addWall(big, "user", {
  from: { x: 1800, y: 0 },
  to: { x: 1800, y: 2000 },
  thickness: 100,
});
assert.ok(clear.ok);
assert.equal(nearOpening(big, clear.doc, mm), null);

// A room boundary that runs into both windows: the room can only be marked,
// not walled; and no idea anywhere builds a wall into a window.
const across = suggestAll({
  ...request(big, "wfh", null),
  dividers: [{ id: "d1", a: { x: 3500, y: 0 }, b: { x: 3500, y: 5000 } }],
});
const closed = across.ideas.find((i) => i.title.startsWith("Use "));
assert.ok(closed, across.ideas.map((i) => i.title).join("; "));
assert.deepEqual(
  closed.styles.map((v) => v.style),
  ["mark"],
);
for (const res of [nursery, across]) {
  for (const idea of res.ideas) {
    for (const v of idea.styles) {
      assert.equal(nearOpening(big, v.doc, mm), null, idea.title);
    }
  }
}

// A guest bedroom needs 7.5 m² each side: a 4 × 3 m flat is too small.
const small = suggestAll(
  request(flat(4000, 3000), "bedroom", { x: 2000, y: 1500 }),
);
assert.equal(small.ideas.length, 0);
assert.match(small.message ?? "", /too small/);

// A home office needs only 4 m², and is tagged as a study.
const wfh = suggestAll(request(big, "wfh", centre));
assert.ok(wfh.ideas.length > 0, `wfh: ${wfh.message}`);
for (const idea of wfh.ideas) {
  for (const v of idea.styles) assert.equal(v.tag?.type, "study", idea.title);
}

// Opening up a flat with a solid partition takes it out; nothing is added.
const divided = flat(6000, 5000, true);
const open = suggestAll(request(divided, "open", null));
assert.ok(open.ideas.length > 0, `open: ${open.message}`);
assert.equal(open.ideas[0].styles[0].style, "change");
assert.deepEqual(open.ideas[0].styles[0].removedWallIds, ["w9"]);
for (const idea of open.ideas) {
  assert.equal(idea.room, null);
  for (const v of idea.styles) assert.equal(v.newWallIds.length, 0);
}

// Clicking outside any room asks for a room.
const outside = suggestAll(request(big, "nursery", { x: -2000, y: -2000 }));
assert.equal(outside.ideas.length, 0);
assert.match(outside.message ?? "", /inside a room/);

// Every door keeps room to open: its swing zone covers the floor just inside
// it, not the far side of the room.
{
  const g = gridFor(big)!;
  const zone = doorZones(g, big).get("o0")!;
  const near = toFloor(big, { x: 750, y: 500 })!;
  const far = toFloor(big, { x: 750, y: 2500 })!;
  assert.ok(zone.has(g.at(near.x, near.y)), "just inside the front door");
  assert.ok(!zone.has(g.at(far.x, far.y)), "not across the room");
}

// A squeeze too narrow to walk cuts the far room off; a doorway-wide gap doesn't.
for (const [gapMm, open] of [
  [250, false],
  [1000, true],
] as const) {
  const d = flat(6000, 5000);
  const walled: Doc = {
    ...d,
    nodes: [...d.nodes, { id: "z", x: 6000 - gapMm - 50, y: 2500 }],
    walls: [
      ...d.walls,
      { id: "w9", from: "e", to: "z", thickness: 100, origin: "user" },
    ],
  };
  const g = gridFor(walled)!;
  const r = rooms(g);
  const reach = reachableRooms(g, walled, r);
  assert.equal(r.count, 1, "a gap joins the rooms");
  // The whole room counts as reached either way; check the far half's cells.
  const southCell = (() => {
    const p = toFloor(walled, { x: 3000, y: 4000 })!;
    return g.at(p.x, p.y);
  })();
  assert.ok(reach[r.id[southCell]], "same room");
  assert.equal(
    walkable(g, walled, southCell),
    open,
    `${gapMm} mm gap ${open ? "lets you through" : "is a squeeze"}`,
  );
}

// Hallways are protected. A 6 × 5 m flat whose front door opens into a
// 1.2 m-wide hallway running down the west side to the main room: no idea
// boxes the hallway off as a room, and every room can still be reached from
// the front door.
const hallway: Doc = {
  ...emptyDoc,
  scale: { metresPerUnit: 0.001, source: "user" },
  ceilingHeightM: 2.7,
  nodes: Object.entries({
    a: [0, 0],
    h: [1200, 0],
    b: [6000, 0],
    c: [6000, 5000],
    d: [0, 5000],
    e: [1200, 3800],
  }).map(([id, [x, y]]) => ({ id, x, y })),
  walls: (
    [
      ["a", "h"],
      ["h", "b"],
      ["b", "c"],
      ["c", "d"],
      ["d", "a"],
      ["h", "e"],
    ] as const
  ).map(([from, to], i) => ({
    id: `w${i}`,
    from,
    to,
    thickness: 100,
    origin: "imported" as const,
  })),
  openings: [
    {
      id: "o0",
      wallId: "w0",
      type: "door",
      offset: 150,
      width: 900,
      origin: "imported",
    },
    {
      id: "o1",
      wallId: "w1",
      type: "window",
      offset: 2000,
      width: 1000,
      origin: "imported",
    },
    {
      id: "o2",
      wallId: "w3",
      type: "window",
      offset: 2000,
      width: 1000,
      origin: "imported",
    },
  ],
};
for (const goalId of ["wfh", "nursery"] as const) {
  const res = suggestAll(request(hallway, goalId, null));
  for (const idea of res.ideas) {
    for (const v of idea.styles) {
      if (v.style === "mark") continue;
      const g = gridFor(v.doc)!;
      const r = rooms(g);
      assert.ok(
        reachableRooms(g, v.doc, r).every(Boolean),
        `${goalId}: ${idea.title} (${v.style}) cuts a room off`,
      );
      const boxes = roomBoxes(g, r);
      for (let i = 0; i < r.count; i++) {
        assert.ok(
          boxes[i].shortM >= 1.15,
          `${goalId}: ${idea.title} leaves a ${boxes[i].shortM} m-wide room`,
        );
      }
    }
  }
}

// A solid wall with no door cuts the far room off from the front door.
{
  const g = gridFor(divided)!;
  const r = rooms(g);
  const reach = reachableRooms(g, divided, r);
  assert.equal(reach.filter(Boolean).length, 1, "only the entrance side");
}

// A narrow room with two ways in is a hallway; with one door, it isn't.
{
  const corridor = (doors: number): Doc => {
    const d = flat(6000, 5000);
    return {
      ...d,
      nodes: [
        ...d.nodes,
        { id: "p", x: 1200, y: 0 },
        { id: "q", x: 1200, y: 5000 },
      ],
      walls: [
        ...d.walls.filter((w) => w.id !== "w0" && w.id !== "w3"),
        { id: "n1", from: "a", to: "p", thickness: 100, origin: "imported" },
        { id: "n2", from: "p", to: "b", thickness: 100, origin: "imported" },
        { id: "s1", from: "c", to: "q", thickness: 100, origin: "imported" },
        { id: "s2", from: "q", to: "d", thickness: 100, origin: "imported" },
        { id: "mid", from: "p", to: "q", thickness: 100, origin: "imported" },
      ],
      openings: [
        {
          id: "f",
          wallId: "n2",
          type: "door",
          offset: 300,
          width: 900,
          origin: "imported",
        },
        {
          id: "x1",
          wallId: "mid",
          type: "door",
          offset: 400,
          width: 900,
          origin: "imported",
        },
        ...(doors > 1
          ? [
              {
                id: "x2",
                wallId: "mid",
                type: "door" as const,
                offset: 3600,
                width: 900,
                origin: "imported" as const,
              },
            ]
          : []),
      ],
    };
  };
  for (const [doors, isHall] of [
    [2, true],
    [1, false],
  ] as const) {
    const d = corridor(doors);
    const g = gridFor(d)!;
    const r = rooms(g);
    const types = guessTypes(g, d, r);
    const k = g.at(-2.4, 0);
    assert.equal(
      types[r.id[k]] === "corridor",
      isHall,
      `${doors} door(s): ${types[r.id[k]]}`,
    );
  }
}

// A space the user describes: a small room with a door for work. Each
// option is buildable, has its desk drawn in, says what it's best at, and
// gives plain facts; an open play area is only marked, never walled.
const study = suggestAll({
  ...request(big, "space", null),
  space: { kind: "enclosed", size: "S", purpose: "work" },
});
assert.ok(study.ideas.length > 0, study.message ?? "");
for (const idea of study.ideas) {
  assert.ok(idea.badge, idea.title);
  assert.ok(
    idea.facts && idea.facts.fits.includes("Desk and chair"),
    idea.title,
  );
  assert.ok(idea.facts.areaM2 >= 0.9 * 5 && idea.facts.areaM2 <= 1.15 * 7);
  assert.equal(idea.recommended, "door");
  assert.ok(idea.furniture && idea.furniture.length >= 2);
}
const play = suggestAll({
  ...request(big, "space", null),
  space: { kind: "open", size: "M", purpose: "kids" },
});
assert.ok(play.ideas.length > 0, play.message ?? "");
assert.ok(play.ideas.every((i) => i.styles.every((v) => v.style === "mark")));
assert.match(play.ideas[0].facts!.why, /keep an eye|Out of view/);

// The search reports progress as it goes, so it can be cancelled between steps.
const run = suggest(request(big, "nursery", centre));
const progress: number[] = [];
for (let step = run.next(); !step.done; step = run.next()) {
  progress.push(step.value);
}
assert.ok(progress.length > 5);
assert.ok(progress.every((p, i) => i === 0 || p >= progress[i - 1]));

const t0 = performance.now();
suggestAll(request(big, "nursery", centre));
console.log("suggest ok", {
  nursery: nursery.ideas.map(
    (i) => `${i.title} ${i.room?.areaM2.toFixed(1)} m² (${i.recommended})`,
  ),
  why: nursery.ideas[0].styles.map((v) => v.why),
  wfh: wfh.ideas.map((i) => i.title),
  study: study.ideas.map((i) => `${i.badge}: ${i.facts?.why}`),
  open: open.ideas.map((i) => i.title),
  msNursery: (performance.now() - t0).toFixed(0),
});
