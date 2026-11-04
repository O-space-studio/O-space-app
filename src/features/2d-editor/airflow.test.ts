// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/airflow.test.ts
import assert from "node:assert/strict";
import { baseDoc, simulateAirflow, solveAirflow } from "./airflow";
import { emptyDoc, type Doc, type EditorOpening } from "./types";

/**
 * A 4 × 4 m plan room at 1 unit = 1 mm, split into nodes so a partition can
 * run e–f across the middle. Windows sit mid-way along the north (w0) and
 * south (w3) walls.
 */
function room(
  windows: boolean,
  partition?: { door: boolean },
  gapInSouthWall = 0, // width in mm
): Doc {
  const imported = "imported" as const;
  const walls: [string, string][] = [
    ["a", "b"],
    ["b", "f"],
    ["f", "c"],
    ["c", "d"],
    ["d", "e"],
    ["e", "a"],
  ];
  // A stretch of the south wall left out, in place of its window.
  if (gapInSouthWall) walls.splice(3, 1, ["c", "g"], ["h", "d"]);
  const openings: Omit<EditorOpening, "id">[] = windows
    ? [
        {
          wallId: "w0",
          type: "window",
          offset: 1500,
          width: 1000,
          origin: imported,
        },
        ...(gapInSouthWall
          ? []
          : [
              {
                wallId: "w3",
                type: "window" as const,
                offset: 1500,
                width: 1000,
                origin: imported,
              },
            ]),
      ]
    : [];
  if (partition?.door) {
    openings.push({
      wallId: "w9",
      type: "door",
      offset: 300,
      width: 900,
      origin: "user",
    });
  }
  return {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
    ceilingHeightM: 2.7,
    nodes: Object.entries({
      a: [0, 0],
      b: [4000, 0],
      c: [4000, 4000],
      d: [0, 4000],
      e: [0, 2000],
      f: [4000, 2000],
      g: [2000 + gapInSouthWall / 2, 4000],
      h: [2000 - gapInSouthWall / 2, 4000],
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

const open = solveAirflow(room(true), "N")!;
assert.ok(open.flow > 0, "air comes through two opposite windows");
assert.ok(open.stillShare < 0.5, `most of the room moves (${open.stillShare})`);

// Wind along the window walls drives much less through than wind straight at them.
assert.ok(solveAirflow(room(true), "E")!.flow < open.flow / 2);

// No openings: nothing moves.
const shut = solveAirflow(room(false), "N")!;
assert.equal(shut.flow, 0);
assert.equal(shut.stillShare, 1);

// A solid user wall across the middle stops it; a door in it lets some through.
const blocked = simulateAirflow(room(true, { door: false }), "N")!;
assert.ok(
  Math.abs(blocked.base.flow - open.flow) < 1e-9,
  "base ignores user walls",
);
assert.ok(blocked.flowPct! < -99, `blocked: ${blocked.flowPct}`);
const withDoor = simulateAirflow(room(true, { door: true }), "N")!;
assert.ok(
  withDoor.flowPct! > -99 && withDoor.flowPct! < 0,
  `door: ${withDoor.flowPct}`,
);
assert.equal(baseDoc(room(true, { door: true })).openings.length, 2);

// A missing stretch of wall works like an opening, however wide: the whole
// room still counts as indoors.
const indoor = (f: { inside: Uint8Array }) =>
  f.inside.reduce((a, b) => a + b, 0);
const gap = solveAirflow(room(true, undefined, 1000), "N")!;
assert.ok(gap.flow > open.flow * 0.5, `gap: ${gap.flow} vs ${open.flow}`);
let before = 0;
for (const width of [1000, 2500, 3600]) {
  const wide = solveAirflow(room(true, undefined, width), "N")!;
  const cells = `${indoor(wide)} vs ${indoor(open)} cells indoors`;
  assert.ok(indoor(wide) > 0.95 * indoor(open), `${width} mm gap: ${cells}`);
  assert.ok(wide.flow > before, `wider gaps let in more air (${width} mm)`);
  before = wide.flow;
}

console.log("airflow ok", {
  open: open.flow.toFixed(2),
  still: open.stillShare.toFixed(2),
  doorPct: withDoor.flowPct!.toFixed(1),
  gap: gap.flow.toFixed(2),
});
