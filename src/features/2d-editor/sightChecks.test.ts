// Run from the repo root (on Windows Git Bash, use $(pwd -W) for $PWD):
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/sightChecks.test.ts
import assert from "node:assert/strict";
import { gridFor } from "./airflow";
import { dividerCells, rooms } from "./analysis";
import { circulation } from "./circulation";
import { describeRooms, type RoomDivider, type RoomTag } from "./roomTypes";
import { sightChecks } from "./sightChecks";
import { emptyDoc, type Doc, type EditorOpening } from "./types";

/**
 * A 6 × 5 m flat at 1 unit = 1 mm: the front door in the middle of the
 * north wall, and a wall across at y = 3 m to a bedroom in the south, with
 * its way in at `gapAt` (mm along the wall) either a door or an open gap
 * (marked off with a room boundary).
 */
function flat(gapAt: number, door: boolean): Doc {
  const imported = "imported" as const;
  const inner: Omit<EditorOpening, "id">[] = door
    ? [
        {
          wallId: "w6",
          type: "door",
          offset: gapAt,
          width: 900,
          origin: imported,
        },
      ]
    : [];
  return {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
    ceilingHeightM: 2.7,
    nodes: Object.entries({
      a: [0, 0],
      b: [6000, 0],
      c: [6000, 5000],
      d: [0, 5000],
      e: [0, 3000],
      f: [6000, 3000],
      g: [gapAt, 3000],
      h: [gapAt + 900, 3000],
    }).map(([id, [x, y]]) => ({ id, x, y })),
    walls: (
      (door
        ? [
            ["a", "b"],
            ["b", "f"],
            ["f", "c"],
            ["c", "d"],
            ["d", "e"],
            ["e", "a"],
            ["e", "f"],
          ]
        : [
            ["a", "b"],
            ["b", "f"],
            ["f", "c"],
            ["c", "d"],
            ["d", "e"],
            ["e", "a"],
            ["e", "g"],
            ["h", "f"],
          ]) as [string, string][]
    ).map(([from, to], i) => ({
      id: `w${i}`,
      from,
      to,
      thickness: 100,
      origin: imported,
    })),
    openings: [
      {
        id: "front",
        wallId: "w0",
        type: "door",
        offset: 2550,
        width: 900,
        origin: imported,
      },
      {
        id: "north",
        wallId: "w0",
        type: "window",
        offset: 4500,
        width: 1000,
        origin: imported,
      },
      {
        id: "south",
        wallId: "w3",
        type: "window",
        offset: 2500,
        width: 1000,
        origin: imported,
      },
      ...inner.map((o, i) => ({ ...o, id: `in${i}` })),
    ],
  };
}

const bedroom: RoomTag[] = [
  { x: 3000, y: 4200, type: "bedroom", visibility: "private" },
];

function check(doc: Doc, gapAt: number | null) {
  const dividers: RoomDivider[] =
    gapAt === null
      ? []
      : [
          {
            id: "d1",
            a: { x: gapAt, y: 3000 },
            b: { x: gapAt + 900, y: 3000 },
          },
        ];
  const g = gridFor(doc)!;
  const r = rooms(g, dividerCells(g, doc, dividers));
  const infos = describeRooms(g, doc, r, bedroom);
  const checks = sightChecks(g, doc, r, infos, circulation(g, doc, r));
  const bed = infos.find((i) => i.type === "bedroom")!;
  return checks.find((c) => c.room === bed.room)!;
}

// Straight through an open gap from the front door: a guest sees the bed.
const inLine = check(flat(2550, false), 2550);
assert.ok(inLine, "the bedroom is checked");
assert.equal(inLine.met, false, `${inLine.label}: ${inLine.detail}`);
assert.match(inLine.label, /front door|walking/);

// The same, with a door it can shut: private.
const withDoor = check(flat(2550, true), null);
assert.equal(withDoor.met, true, withDoor.label);
assert.match(withDoor.detail, /shut/i);

// The way in off to the side, away from the front door: the room
// is mostly out of sight.
const aside = check(flat(300, false), 300);
assert.equal(aside.met, true, `${aside.label}: ${aside.detail}`);

console.log("sightChecks ok", {
  details: [inLine.detail, aside.detail],
  inLine: inLine.label,
  withDoor: withDoor.detail,
  aside: aside.label,
});
