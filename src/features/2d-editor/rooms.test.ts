// Run from the repo root (on Windows Git Bash, use $(pwd -W) for $PWD):
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/rooms.test.ts
import assert from "node:assert/strict";
import { gridFor } from "./airflow";
import {
  dividerCells,
  exposureField,
  layoutScore,
  publicPoints,
  roomScores,
  rooms,
} from "./analysis";
import { visibilityField } from "./isovist";
import { slideWall } from "./ops";
import {
  describeRooms,
  guessTypes,
  labelRoom,
  retag,
  untag,
  type RoomTag,
} from "./roomTypes";
import { emptyDoc, type Doc, type EditorOpening } from "./types";

/**
 * A 4 × 4 m flat at 1 unit = 1 mm, centred on the 3D origin. The front door
 * is in the north wall's west end (x 300–1200 mm), with a window mid-way
 * along the north and south walls. A user partition can run e–f across the
 * middle, solid or with a door in line with the front door.
 */
function flat(partition?: { door: boolean }): Doc {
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
      offset: 2000,
      width: 1000,
      origin: imported,
    },
    {
      wallId: "w3",
      type: "window",
      offset: 1500,
      width: 1000,
      origin: imported,
    },
  ];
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

/** Everything the Analyse step works out for a plan, without airflow. */
function analyse(doc: Doc, tags: RoomTag[] = []) {
  const g = gridFor(doc)!;
  const r = rooms(g);
  const infos = describeRooms(g, doc, r, tags);
  const seen = exposureField(g, publicPoints(g, doc, r, infos));
  const scores = roomScores(g, r, visibilityField(g), null, infos, seen);
  return { g, r, infos, scores, score: layoutScore(scores) };
}

/** The room south of the partition, by its point in the south half. */
const SOUTH = { x: 2000, y: 3000 };
const south = (a: ReturnType<typeof analyse>) => {
  const k = a.g.at(0, 1);
  return a.scores[a.r.id[k]];
};

// Guessing: one open room is the living room. Split, the half with the
// front door is living and the half with a window and no door a bedroom.
const open = analyse(flat());
assert.deepEqual(
  guessTypes(open.g, flat(), open.r),
  ["living"],
  "open plan is one living room",
);
const blocked = analyse(flat({ door: false }));
assert.equal(blocked.r.count, 2);
assert.equal(south(blocked).type, "bedroom");
assert.ok(blocked.infos.some((i) => i.type === "living"));

// Exposure: nothing south of a solid partition is seen from the living
// room; a door in line with the front door lets it be seen.
assert.ok(south(blocked).exposure! < 0.02, `solid: ${south(blocked).exposure}`);
const withDoor = analyse(flat({ door: true }));
assert.ok(
  south(withDoor).exposure! > 0.15,
  `door: ${south(withDoor).exposure}`,
);
assert.equal(
  withDoor.scores.find((s) => s.type === "living")!.exposure,
  null,
  "living rooms aren't judged on being seen",
);

// What the user wants decides which plan wins. A hidden bedroom in the
// south half: the partition wins. A study in full view there (parents
// keeping an eye on the kids): the open plan wins.
const hidden: RoomTag[] = [{ ...SOUTH, type: "bedroom", visibility: "hidden" }];
const watched: RoomTag[] = [
  { ...SOUTH, type: "study", visibility: "in-full-view" },
];
const score = (doc: Doc, tags: RoomTag[]) => analyse(doc, tags).score;
assert.ok(
  score(flat({ door: false }), hidden) > score(flat(), hidden),
  `hidden: blocked ${score(flat({ door: false }), hidden)} vs open ${score(flat(), hidden)}`,
);
assert.ok(
  score(flat(), watched) > score(flat({ door: false }), watched),
  `watched: open ${score(flat(), watched)} vs blocked ${score(flat({ door: false }), watched)}`,
);

// A room the user hasn't set takes its type's privacy; one they have keeps theirs.
const visibilityOf = (tags: RoomTag[]) => {
  const a = analyse(flat({ door: false }), tags);
  return a.infos[a.r.id[a.g.at(0, 1)]].visibility;
};
assert.equal(visibilityOf([]), "private");
const set: RoomTag[] = [{ ...SOUTH, type: "bedroom", visibility: "open" }];
assert.equal(visibilityOf(set), "open");

// A tag is a point, so it stays with its room when the partition slides.
const slid = slideWall(flat({ door: false }), "edit", "w9", 300);
assert.ok(slid.ok);
const moved = analyse(slid.doc, watched);
assert.equal(moved.r.count, 2);
assert.equal(south(moved).type, "study");
assert.equal(moved.infos.find((i) => i.type === "study")!.tagged, true);

// A partition with a 1.5 m gap and no door drawn: the plan sees one room,
// as with a kitchen open to the living room. A divider across the gap
// splits it for the analysis, without changing what can be seen.
const gapped: Doc = (() => {
  const d = flat();
  return {
    ...d,
    nodes: [...d.nodes, { id: "g", x: 2500, y: 2000 }],
    walls: [
      ...d.walls,
      { id: "w9", from: "e", to: "g", thickness: 100, origin: "user" },
    ],
  };
})();
const gg = gridFor(gapped)!;
assert.equal(rooms(gg).count, 1, "a gap with no door joins the rooms");
const cut = dividerCells(gg, gapped, [
  { id: "d1", a: { x: 2550, y: 2000 }, b: { x: 3950, y: 2000 } },
]);
const split = rooms(gg, cut);
assert.equal(split.count, 2, "the divider splits them");
for (const a of split.areaM2) assert.ok(a > 5, `each part: ${a} m²`);
assert.equal(
  visibilityField(gg).meanAreaM2,
  visibilityField(gridFor(gapped)!).meanAreaM2,
  "sight ignores dividers",
);

// Naming a room, changing its type, and forgetting what was said about it.
{
  const a = analyse(flat({ door: false }));
  const room = a.r.id[a.g.at(0, 1)];
  const name = (tags: RoomTag[]) =>
    describeRooms(a.g, flat({ door: false }), a.r, tags)[room].name;
  const d = flat({ door: false });
  const set = (tags: RoomTag[], change: Parameters<typeof retag>[6]) =>
    retag(a.g, d, a.r, tags, room, SOUTH, change, a.infos[room]);
  // Only an "other" room is the user's to name.
  const nursery = set([], { type: "other", name: "Nursery" });
  assert.equal(name(nursery), "Nursery");
  const study = set(nursery, { type: "study" });
  assert.equal(name(study), "Study", "a new type drops the old name");
  assert.equal(
    name(set(study, { name: "Den" })),
    "Study",
    "a typed room keeps its type's name",
  );
  assert.equal(name(set(nursery, { name: " " })), "Room");
  assert.deepEqual(
    untag(a.g, d, a.r, study, room),
    [],
    "reset forgets the tag",
  );
}

// Names printed on the plan name its rooms; a note isn't a room, and a
// space the plan prints three kinds of room in is left for the user to fix.
assert.deepEqual(labelRoom("MAIN BEDROOM"), {
  type: "bedroom",
  name: "Master bedroom",
});
assert.deepEqual(labelRoom("BEDROOM 3"), {
  type: "bedroom",
  name: "Bedroom 3",
});
assert.equal(labelRoom("BATH / WC")?.type, "bathroom");
assert.equal(labelRoom("HOUSEHOLD SHELTER")?.type, "storage");
assert.equal(labelRoom("SUGGESTED STUDY"), null);
{
  const d = flat({ door: false });
  const g = gridFor(d)!;
  const r = rooms(g);
  const south = r.id[g.at(0, 1)];
  const named = (labels: { text: string; x: number; y: number }[]) =>
    describeRooms(g, { ...d, labels }, r, [])[south];
  const study = named([{ text: "STUDY", ...SOUTH }]);
  assert.equal(study.type, "study");
  assert.equal(study.name, "Study");
  assert.ok(study.fromPlan && !study.tagged);
  const open = named([
    { text: "LIVING / DINING", ...SOUTH },
    { text: "KITCHEN", x: SOUTH.x + 500, y: SOUTH.y },
  ]);
  assert.equal(open.type, "living");
  assert.deepEqual(open.alsoMarked, ["Kitchen"]);
  const merged = named([
    { text: "BEDROOM 2", ...SOUTH },
    { text: "KITCHEN", x: SOUTH.x + 500, y: SOUTH.y },
    { text: "BATH", x: SOUTH.x - 500, y: SOUTH.y },
  ]);
  assert.ok(merged.planMerged && !merged.fromPlan);
}

console.log("rooms ok", {
  exposure: [south(blocked).exposure, south(withDoor).exposure].map((e) =>
    e!.toFixed(2),
  ),
  hidden: [score(flat(), hidden), score(flat({ door: false }), hidden)].map(
    (s) => s.toFixed(3),
  ),
  watched: [score(flat(), watched), score(flat({ door: false }), watched)].map(
    (s) => s.toFixed(3),
  ),
});
