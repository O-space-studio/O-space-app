// Run from the repo root (on Windows Git Bash, use $(pwd -W) for $PWD):
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/roomDetection.test.ts
import assert from "node:assert/strict";
import { gridFor } from "./airflow";
import { rooms } from "./analysis";
import { addWall } from "./ops";
import { describeRooms, retag } from "./roomTypes";
import { describeFound, detectRooms, nameRooms } from "./rooms";
import { emptyDoc, type Doc } from "./types";
import { fromFloor } from "./walls3d";

/**
 * Rooms drawn on New walls are found as the user drew them, the same in the
 * editor and the 3D view, down to a small store room, and each can be named.
 */

// A 6 × 4 m flat (1 unit = 1 mm), its own walls 200 mm thick.
const base: Doc = {
  ...emptyDoc,
  scale: { metresPerUnit: 0.001, source: "user" },
  ceilingHeightM: 2.6,
  nodes: [
    { id: "a", x: 0, y: 0 },
    { id: "b", x: 6000, y: 0 },
    { id: "c", x: 6000, y: 4000 },
    { id: "d", x: 0, y: 4000 },
  ],
  walls: [
    ["a", "b"],
    ["b", "c"],
    ["c", "d"],
    ["d", "a"],
  ].map(([from, to], i) => ({
    id: `w${i}`,
    from,
    to,
    thickness: 200,
    origin: "imported" as const,
    kind: "structural" as const,
  })),
  openings: [],
};

/** Draw a 100 mm partition, as on New walls. */
const add = (doc: Doc, from: [number, number], to: [number, number]) => {
  const op = addWall(doc, "edit", {
    from: { x: from[0], y: from[1] },
    to: { x: to[0], y: to[1] },
    thickness: 100,
  });
  if (!op.ok) throw new Error(op.error);
  return op.doc;
};

/** The editor's rooms and the 3D view's, which should always agree. */
const both = (doc: Doc) => {
  const g = gridFor(doc)!;
  return { editor: rooms(g), found: detectRooms(doc)! };
};

const cases: [string, Doc, number][] = [
  ["an empty flat", base, 1],
  ["a partition across", add(base, [3000, 100], [3000, 3900]), 2],
  [
    "a second partition ending on the first",
    add(add(base, [3000, 100], [3000, 3900]), [3050, 2000], [5900, 2000]),
    3,
  ],
];

// A store room in a corner, 1.2 × 1.4 m: about 1.3 m² of floor inside its
// walls, like an HDB store room or household shelter.
const store = add(
  add(base, [1300, 100], [1300, 1500]),
  [100, 1500],
  [1250, 1500],
);
cases.push(["a small store room in a corner", store, 2]);

// A 0.6 m gap closed off between two walls is a duct, not a room.
const duct = add(add(base, [600, 100], [600, 1500]), [100, 1500], [550, 1500]);
cases.push(["a duct in a corner", duct, 1]);

for (const [what, doc, count] of cases) {
  const { editor, found } = both(doc);
  assert.equal(editor.count, count, `${what}: the editor finds ${count}`);
  assert.equal(found.rooms.length, count, `${what}: 3D finds ${count}`);
  // Room for room, cell for cell: each 3D room is exactly one editor room.
  for (const r of found.rooms) {
    const ids = new Set(r.cells.map((k) => editor.id[k]));
    assert.equal(ids.size, 1, `${what}: ${r.name} is one editor room`);
    assert.ok(!ids.has(-1), `${what}: ${r.name} is an editor room`);
  }
}

// The store room can be named on New walls, and 3D calls it the same.
{
  const g = gridFor(store)!;
  const r = rooms(g);
  const infos = describeRooms(g, store, r, []);
  const small = r.areaM2.findIndex((a) => a < 2);
  assert.ok(small >= 0, "the store room is a room");
  const info = infos[small];
  const at = fromFloor(store, { x: info.anchor.x, y: info.anchor.z })!;
  const tags = retag(g, store, r, [], small, at, { name: "Store" }, info);
  assert.equal(describeRooms(g, store, r, tags)[small].name, "Store");

  const found = detectRooms(store)!;
  const named = nameRooms(found, describeFound(store, found, tags, []).of);
  assert.ok(
    named.rooms.some((room) => room.name === "Store"),
    "the 3D view names it too",
  );
}

console.log("room detection ok");
