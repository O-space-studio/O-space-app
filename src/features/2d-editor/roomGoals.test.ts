// Run from the repo root (on Windows Git Bash, use $(pwd -W) for $PWD):
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/roomGoals.test.ts
import assert from "node:assert/strict";
import { gridFor } from "./airflow";
import {
  doorsShut,
  exposureField,
  publicPoints,
  roomScores,
  rooms,
} from "./analysis";
import { circulation } from "./circulation";
import { visibilityField } from "./isovist";
import { addOpening, addWall } from "./ops";
import { goalsMet, roomGoals } from "./roomGoals";
import { describeRooms, type RoomTag, type Visibility } from "./roomTypes";
import { sightChecks } from "./sightChecks";
import { emptyDoc, type Doc } from "./types";

/**
 * A 6 × 5 m flat at 1 unit = 1 mm: the front door at the north wall's west
 * end, a window in each of the north and south walls, and a wall across the
 * middle with a door in it. The south room is a study.
 */
function flat({ southWindow = 1 as number | null } = {}): Doc {
  const base: Doc = {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
    ceilingHeightM: 2.7,
    nodes: Object.entries({
      a: [0, 0],
      b: [6000, 0],
      c: [6000, 5000],
      d: [0, 5000],
    }).map(([id, [x, y]]) => ({ id, x, y })),
    walls: (
      [
        ["a", "b"],
        ["b", "c"],
        ["c", "d"],
        ["d", "a"],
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
        offset: 300,
        width: 900,
        origin: "imported",
      },
      {
        id: "o1",
        wallId: "w0",
        type: "window",
        offset: 3000,
        width: 1000,
        origin: "imported",
      },
      ...(southWindow === null
        ? []
        : [
            {
              id: "o2",
              wallId: "w2",
              type: "window" as const,
              offset: 2500,
              width: 1000,
              origin: "imported" as const,
              open: southWindow,
            },
          ]),
    ],
  };
  const walled = addWall(base, "edit", {
    from: { x: 0, y: 2500 },
    to: { x: 6000, y: 2500 },
    thickness: 100,
  });
  assert.ok(walled.ok);
  const wall = walled.doc.walls.find((w) => w.origin === "user")!;
  const door = addOpening(walled.doc, "edit", {
    wallId: wall.id,
    type: "door",
    centre: 4500,
    width: 900,
  });
  assert.ok(door.ok);
  return door.doc;
}

function goalsFor(
  doc: Doc,
  visibility: Visibility,
  extra: Partial<RoomTag> = {},
) {
  const g = gridFor(doc)!;
  const r = rooms(g);
  const tags: RoomTag[] = [
    { x: 3000, y: 4000, type: "study", visibility, ...extra },
  ];
  const infos = describeRooms(g, doc, r, tags);
  const points = publicPoints(g, doc, r, infos);
  const seen = exposureField(g, points);
  const shut = doorsShut(g, doc);
  assert.notEqual(shut, g, "the inside door can be shut");
  const scores = roomScores(g, r, visibilityField(g), null, infos, seen, {
    doc,
    seenShut: exposureField(shut, points),
  });
  const study = scores.find((s) => s.type === "study")!;
  const living = scores.find((s) => s.type === "living")!;
  const checks = sightChecks(g, doc, r, infos, circulation(g, doc, r));
  return { goals: roomGoals(scores, infos, checks), study, living };
}

// A study wanted fully private, behind a door: private, because the door
// can be shut. The front door isn't a door of the living room's own.
const hidden = goalsFor(flat(), "hidden");
assert.ok(hidden.study.hasDoor);
assert.ok(!hidden.living.hasDoor, "the front door doesn't count");
assert.ok(hidden.study.shutHelps, "shutting the door hides it");
const privacy = hidden.goals.find(
  (g) => g.kind === "privacy" && g.room === hidden.study.room,
)!;
assert.equal(privacy.label, "Nobody walking past can see into Study");
assert.equal(privacy.met, true);

// Wanted in view of the living room: judged with the door open.
const open = goalsFor(flat(), "in-full-view");
assert.ok(!open.study.shutHelps);
assert.match(
  open.goals.find((g) => g.kind === "privacy" && g.room === open.study.room)!
    .label,
  /see into Study/,
);

// Daylight and fresh air: with its window open, fine (air is still being
// worked out without airflow); with it shut, no fresh air once the door is
// shut; with no window, no daylight either.
const goal = (doc: Doc, kind: string, extra: Partial<RoomTag> = {}) => {
  const a = goalsFor(doc, "private", extra);
  return a.goals.find((g) => g.kind === kind && g.room === a.study.room);
};
assert.equal(goal(flat(), "daylight")?.met, true);
assert.equal(goal(flat(), "air")?.met, null);
assert.equal(goal(flat({ southWindow: 0 }), "air")?.met, false);
assert.match(goal(flat({ southWindow: 0 }), "air")!.detail, /window is closed/);
assert.equal(goal(flat({ southWindow: null }), "daylight")?.met, false);
assert.match(goal(flat({ southWindow: null }), "air")!.detail, /no window/);

// The user can say daylight doesn't matter in a room.
assert.equal(
  goal(flat({ southWindow: null }), "daylight", { wants: { daylight: false } }),
  undefined,
);

// Counting leaves out goals still being worked out.
const count = goalsMet(hidden.goals);
assert.ok(count.total > 0 && count.pending > 0, JSON.stringify(count));

console.log(
  "roomGoals ok",
  count,
  hidden.goals.map(
    (g) => `${g.met === null ? "…" : g.met ? "✓" : "✗"} ${g.label}`,
  ),
);
