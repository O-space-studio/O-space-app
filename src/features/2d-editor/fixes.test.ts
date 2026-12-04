// Run from the repo root (on Windows Git Bash, use $(pwd -W) for $PWD):
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/fixes.test.ts
import assert from "node:assert/strict";
import { gridFor } from "./airflow";
import {
  dividerCells,
  exposureField,
  publicPoints,
  roomScores,
  rooms,
} from "./analysis";
import { fixesFor } from "./fixes";
import { AirSim } from "./fluid";
import { visibilityField } from "./isovist";
import { roomGoals } from "./roomGoals";
import { sightChecks } from "./sightChecks";
import { circulation } from "./circulation";
import { describeRooms, type RoomDivider, type RoomTag } from "./roomTypes";
import { emptyDoc, type Doc } from "./types";

/**
 * A 6 × 5 m flat at 1 unit = 1 mm: the front door at the north wall's west
 * end, a window in the north wall and one in the south wall (shut unless
 * `open`), and a room boundary across the middle.
 */
function flat(southWindowOpen = 1): Doc {
  const W = 6000;
  const H = 5000;
  return {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
    ceilingHeightM: 2.7,
    nodes: Object.entries({ a: [0, 0], b: [W, 0], c: [W, H], d: [0, H] }).map(
      ([id, [x, y]]) => ({ id, x, y }),
    ),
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
      {
        id: "o2",
        wallId: "w2",
        type: "window",
        offset: 2500,
        width: 1000,
        origin: "imported",
        open: southWindowOpen,
      },
    ],
  };
}

const boundary: RoomDivider = {
  id: "d1",
  a: { x: 0, y: 2500 },
  b: { x: 6000, y: 2500 },
};
/** A study in the south half that the user wants mostly private. */
const study: RoomTag[] = [
  { x: 3000, y: 4000, type: "study", visibility: "private" },
];

function fixes(
  doc: Doc,
  tags: RoomTag[],
  dividers: RoomDivider[],
  air = false,
) {
  const g = gridFor(doc)!;
  const r = rooms(g, dividerCells(g, doc, dividers));
  const infos = describeRooms(g, doc, r, tags);
  const seen = exposureField(g, publicPoints(g, doc, r, infos));
  const field = air ? new AirSim(doc, "N").settle(800) : null;
  const scores = roomScores(g, r, visibilityField(g), field, infos, seen, {
    doc,
  });
  const goals = roomGoals(
    scores,
    infos,
    sightChecks(g, doc, r, infos, circulation(g, doc, r)),
  );
  return {
    list: fixesFor(g, doc, r, infos, scores, goals, dividers),
    scores,
    goals,
  };
}

// A study marked off with a boundary but in full view: the first fix is to
// make it more private, and its button looks for ideas in that room.
const exposed = fixes(flat(), study, [boundary]);
const privacy = exposed.list.find((f) => f.id.startsWith("privacy-"));
assert.ok(privacy, exposed.list.map((f) => f.title).join("; "));
assert.match(privacy.title, /can see into Study/);
assert.equal(privacy.action?.kind, "ideas");
assert.equal(
  privacy.action?.kind === "ideas" && privacy.action.goalId,
  "privacy",
);

// The same with no boundary: the plan sees one big living room, so the fix
// is to mark the room first.
const merged = fixes(flat(), [], []);
assert.ok(
  merged.list.some((f) => f.action?.kind === "boundary"),
  merged.list.map((f) => f.title).join("; "),
);

// A study by the front door, walled off from the rest with a door of its
// own: shutting it doesn't hide it from the front door, and with no boundary
// of the user's along it, the fix asks for its open side to be drawn, then
// looks for privacy ideas there.
const walled: Doc = (() => {
  const d = flat();
  return {
    ...d,
    nodes: [
      ...d.nodes,
      { id: "e", x: 0, y: 2500 },
      { id: "f", x: 6000, y: 2500 },
    ],
    walls: [
      ...d.walls,
      { id: "w9", from: "e", to: "f", thickness: 100, origin: "user" as const },
    ],
    openings: [
      ...d.openings,
      {
        id: "o9",
        wallId: "w9",
        type: "door" as const,
        offset: 2500,
        width: 900,
        origin: "user" as const,
      },
    ],
  };
})();
const byDoor = fixes(
  walled,
  [{ x: 3000, y: 1000, type: "study", visibility: "hidden" }],
  [],
);
const guided = byDoor.list.find((f) => f.id.startsWith("privacy-"));
assert.ok(guided, byDoor.list.map((f) => f.title).join("; "));
assert.equal(guided.actionLabel, "Show ways to fix");
assert.ok(
  guided.action?.kind === "boundary" &&
    guided.action.then?.goalId === "privacy",
  JSON.stringify(guided.action),
);

// A south room whose only window is shut: stuffy, and the fix opens it.
const stuffy = fixes(flat(0), study, [boundary], true);
const air = stuffy.list.find(
  (f) => f.id.startsWith("air-") && f.title.startsWith("Study"),
);
assert.ok(air, stuffy.list.map((f) => f.title).join("; "));
assert.deepEqual(air.action, { kind: "open-window", openingId: "o2" });

// Every goal met: one plain message, no button.
const g = gridFor(flat())!;
const r = rooms(g);
const allMet = [
  {
    room: 0,
    kind: "daylight" as const,
    label: "Living gets daylight",
    met: true,
    detail: "",
  },
];
const fine = fixesFor(g, flat(), r, [], [], allMet, []);
assert.equal(fine.length, 1);
assert.match(fine[0].title, /Every room goal is met/);
assert.equal(fine[0].action, undefined);

// A closed-in living room with no walls of the user's: look at knock-downs.
const closed = [
  {
    room: 0,
    kind: "space" as const,
    label: "Living feels open",
    met: false,
    detail: "",
  },
];
const flatRooms = describeRooms(g, flat(), r, []);
const { scores } = fixes(flat(), [], []);
const [open] = fixesFor(g, flat(), r, flatRooms, scores, closed, []);
assert.deepEqual(open.action, {
  kind: "ideas",
  goalId: "open",
  target: null,
  knockDown: true,
});

console.log("fixes ok", {
  exposed: exposed.list.map((f) => f.title),
  stuffy: stuffy.list.map((f) => f.title),
});
