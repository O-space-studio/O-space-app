// Run from the repo root (on Windows Git Bash, use $(pwd -W) for $PWD):
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/suggest.test.ts
import assert from "node:assert/strict";
import { gridFor } from "./airflow";
import { reachableRooms, rooms } from "./analysis";
import { wallLength } from "./geometry";
import { DEFAULT_PRIORITIES, guessTypes, roomBoxes } from "./roomTypes";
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
  priorities: DEFAULT_PRIORITIES,
  thickness: 100,
});

/** Total length of the plan's imported walls: suggestions may split them, never move or remove them. */
const importedLength = (d: Doc) =>
  d.walls
    .filter((w) => w.origin === "imported")
    .reduce((sum, w) => sum + wallLength(d, w), 0);

const big = flat(6000, 5000);
const centre = { x: 3000, y: 2500 };

// A nursery in a big open room: every idea splits it into two rooms of at
// least 6.5 m², each new wall has a door, and the score goes up.
const nursery = suggestAll(request(big, "nursery", centre));
assert.ok(nursery.suggestions.length > 0, `nursery: ${nursery.message}`);
for (const s of nursery.suggestions) {
  assert.equal(s.kind, "split");
  assert.ok(s.delta >= 0.02, `gain ${s.delta}`);
  const g = gridFor(s.doc)!;
  const r = rooms(g);
  assert.equal(r.count, 2, s.label);
  for (const a of r.areaM2) assert.ok(a >= 6.5, `${s.label}: ${a} m²`);
  assert.equal(s.newWallIds.length, 1);
  const door = s.doc.openings.find(
    (o) => o.wallId === s.newWallIds[0] && o.type === "door",
  );
  assert.ok(door, `${s.label} has a door`);
  assert.equal(door.width, 900);
  assert.ok(s.tag && s.tag.visibility === "hidden" && s.tag.type === "bedroom");
  assert.ok(s.why.includes("nursery"), s.why);
  assert.ok(Math.abs(importedLength(s.doc) - importedLength(big)) < 1);
}

// A guest bedroom needs 7.5 m² each side: a 4 × 3 m flat is too small.
const small = suggestAll(
  request(flat(4000, 3000), "bedroom", { x: 2000, y: 1500 }),
);
assert.equal(small.suggestions.length, 0);
assert.match(small.message ?? "", /too small/);

// A WFH nook may be solid or open-ended, and needs only 4 m² each side.
const wfh = suggestAll(request(big, "wfh", centre));
assert.ok(wfh.suggestions.length > 0, `wfh: ${wfh.message}`);
for (const s of wfh.suggestions) {
  if (s.kind !== "split") continue;
  const extra = s.divider ? [s.divider] : [];
  assert.ok(s.tag?.type === "study", s.label);
  assert.ok(extra.length === 0 || s.label.includes("open"), s.label);
}

// Opening up a flat with a solid partition takes it out; nothing is added.
const divided = flat(6000, 5000, true);
const open = suggestAll(request(divided, "open", null));
assert.ok(open.suggestions.length > 0, `open: ${open.message}`);
assert.equal(open.suggestions[0].kind, "delete");
assert.deepEqual(open.suggestions[0].removedWallIds, ["w9"]);
for (const s of open.suggestions) {
  assert.ok(s.kind === "delete" || s.kind === "widen");
  assert.equal(s.newWallIds.length, 0);
}

// Clicking outside any room asks for a room.
const outside = suggestAll(request(big, "nursery", { x: -2000, y: -2000 }));
assert.equal(outside.suggestions.length, 0);
assert.match(outside.message ?? "", /inside a room/);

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
  for (const s of res.suggestions) {
    const g = gridFor(s.doc)!;
    const r = rooms(g);
    assert.ok(
      reachableRooms(g, s.doc, r).every(Boolean),
      `${goalId}: ${s.label} cuts a room off`,
    );
    const boxes = roomBoxes(g, r);
    for (let i = 0; i < r.count; i++) {
      assert.ok(
        boxes[i].shortM >= 1.15,
        `${goalId}: ${s.label} leaves a ${boxes[i].shortM} m-wide room`,
      );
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

// The search reports progress as it goes, so it can be cancelled between steps.
const run = suggest(request(big, "screen", centre));
const progress: number[] = [];
for (let step = run.next(); !step.done; step = run.next()) {
  progress.push(step.value);
}
assert.ok(progress.length > 5);
assert.ok(progress.every((p, i) => i === 0 || p >= progress[i - 1]));

const t0 = performance.now();
suggestAll(request(big, "nursery", centre));
console.log("suggest ok", {
  nursery: nursery.suggestions.map((s) => `${s.label} ${s.delta.toFixed(3)}`),
  why: nursery.suggestions[0].why,
  wfh: wfh.suggestions.map((s) => s.label),
  open: open.suggestions.map((s) => `${s.label} ${s.delta.toFixed(3)}`),
  msNursery: (performance.now() - t0).toFixed(0),
});
