// Run from the repo root:
// npm test -- furnish
import assert from "node:assert/strict";
import type { Furniture, FurnitureType } from "@/lib/schema";
import { furnish, local, passable, turnFor, type Wanted } from "./furnish";
import { FURNITURE, backOnWindow, footprint } from "./furniture3d";
import { Layout } from "@/lib/schema";
import { describeFound, detectRooms, nameRooms, roomAtPoint } from "./rooms";
import type { RoomDivider, RoomTag } from "./roomTypes";
import { initialState, reducer } from "./state";
import twoRoom from "./templates/default-2room.json";
import fourRoom from "./templates/default-4room.json";
import { emptyDoc, type Doc, type EditorOpening } from "./types";
import { buildScene, toFloor } from "./walls3d";

/** An 8 m by 4 m flat split into two rooms (1 unit = 1 mm), with furniture. */
function flat(furniture: Furniture[] = [], split = 4000): Doc {
  return {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
    ceilingHeightM: 2.7,
    nodes: [
      { id: "a", x: 0, y: 0 },
      { id: "b", x: split, y: 0 },
      { id: "c", x: 8000, y: 0 },
      { id: "d", x: 8000, y: 4000 },
      { id: "e", x: split, y: 4000 },
      { id: "f", x: 0, y: 4000 },
    ],
    walls: [
      ["a", "b"],
      ["b", "c"],
      ["c", "d"],
      ["d", "e"],
      ["e", "f"],
      ["f", "a"],
      ["b", "e"],
    ].map(([from, to], i) => ({
      id: `w${i}`,
      from,
      to,
      thickness: 100,
      origin: "imported" as const,
    })),
    furniture,
  };
}

const left = { x: 2000, y: 2000 };
const right = { x: 6000, y: 2000 };

/** Furnish with the wanted types per room, by a point in the room. */
function setUp(
  doc: Doc,
  tags: RoomTag[],
  want: [{ x: number; y: number }, FurnitureType[]][],
) {
  const unnamed = detectRooms(doc);
  assert.ok(unnamed, "rooms found");
  const d = describeFound(doc, unnamed, tags, []);
  const found = nameRooms(unnamed, d.of);
  const wanted: Wanted[] = want.flatMap(([at, types]) =>
    types.map((type) => ({
      room: roomAtPoint(doc, found, at),
      type,
      color: "#123456",
    })),
  );
  const inRoom = (f: { x: number; y: number }) => roomAtPoint(doc, found, f);
  return { found, inRoom, ...furnish(doc, found, d.of, d.analysis, wanted) };
}

/** A piece's box on the floor, metres. */
function box(doc: Doc, f: Furniture) {
  const c = toFloor(doc, f)!;
  const pts = footprint(f).map((p) => ({ x: c.x + p.x, y: c.y + p.y }));
  return {
    minX: Math.min(...pts.map((p) => p.x)),
    maxX: Math.max(...pts.map((p) => p.x)),
    minY: Math.min(...pts.map((p) => p.y)),
    maxY: Math.max(...pts.map((p) => p.y)),
  };
}
const overlaps = (doc: Doc, a: Furniture, b: Furniture) => {
  const [p, q] = [box(doc, a), box(doc, b)];
  return (
    Math.min(p.maxX, q.maxX) - Math.max(p.minX, q.minX) > 0.15 &&
    Math.min(p.maxY, q.maxY) - Math.max(p.minY, q.minY) > 0.15
  );
};

// A bedroom and a study, furnished with what was picked.
{
  const doc = flat();
  const { added, tight, inRoom } = setUp(
    doc,
    [
      { ...left, type: "bedroom" },
      { ...right, type: "study" },
    ],
    [
      [left, ["double-bed", "bedside-table", "wardrobe"]],
      [right, ["desk", "bookshelf", "plant"]],
    ],
  );
  const types = (at: { x: number; y: number }) =>
    added
      .filter((f) => inRoom(f) === inRoom(at))
      .map((f) => f.type)
      .sort();
  // Bedside tables come in a pair.
  assert.deepEqual(types(left), [
    "bedside-table",
    "bedside-table",
    "double-bed",
    "wardrobe",
  ]);
  assert.deepEqual(types(right), ["bookshelf", "desk", "plant"]);
  assert.deepEqual(tight, []);
  assert.ok(added.every((f) => f.color === "#123456"));
  assert.equal(new Set(added.map((f) => f.id)).size, added.length);

  for (const a of added) {
    for (const b of added) {
      if (a !== b)
        assert.ok(!overlaps(doc, a, b), `${a.type} overlaps ${b.type}`);
    }
  }

  // Wall-backed pieces have their back to a wall: just behind is out of the room.
  for (const f of added.filter((f) =>
    ["double-bed", "wardrobe", "desk", "bookshelf"].includes(f.type),
  )) {
    const behind = local(
      f,
      f.turnDeg,
      0,
      -(FURNITURE[f.type].d / 2 + 0.15) * 1000,
    );
    assert.notEqual(
      inRoom(behind),
      inRoom(f),
      `${f.type} isn't against a wall`,
    );
  }

  // Bedside tables sit either side of the bed's head, facing the same way.
  const bed = added.find((f) => f.type === "double-bed")!;
  for (const t of added.filter((f) => f.type === "bedside-table")) {
    assert.equal(t.turnDeg, bed.turnDeg);
    const dx = (t.x - bed.x) / 1000;
    const dy = (t.y - bed.y) / 1000;
    const across = Math.abs(
      dx * Math.cos((bed.turnDeg * Math.PI) / 180) +
        dy * Math.sin((bed.turnDeg * Math.PI) / 180),
    );
    assert.ok(Math.abs(across - (0.8 + 0.05 + 0.25)) < 0.01, "beside the bed");
  }
}

// A living room: the coffee table and rug go in front of the sofa.
{
  const doc = flat();
  const { added } = setUp(
    doc,
    [
      { ...left, type: "living" },
      { ...right, type: "kitchen" },
    ],
    [
      [left, ["sofa", "coffee-table", "rug", "armchair", "plant"]],
      [right, ["dining-table"]],
    ],
  );
  assert.deepEqual(added.map((f) => f.type).sort(), [
    "armchair",
    "coffee-table",
    "dining-table",
    "plant",
    "rug",
    "sofa",
  ]);
  const sofa = added.find((f) => f.type === "sofa")!;
  const table = added.find((f) => f.type === "coffee-table")!;
  assert.equal(table.turnDeg, sofa.turnDeg);
  // In front: along the sofa's facing.
  const front = local({ x: 0, y: 0 }, sofa.turnDeg, 0, 1);
  const ahead = (table.x - sofa.x) * front.x + (table.y - sofa.y) * front.y;
  assert.ok(Math.abs(ahead / 1000 - 1.15) < 0.01);
  // Only the rug may sit under other pieces.
  const solid = added.filter((f) => f.type !== "rug");
  for (const a of solid) {
    for (const b of solid) {
      if (a !== b)
        assert.ok(!overlaps(doc, a, b), `${a.type} overlaps ${b.type}`);
    }
  }
}

// A TV goes on the wall across from the sofa, facing it.
{
  const doc = single(4000, 4000);
  const mid = { x: 2000, y: 2000 };
  const { added } = setUp(
    doc,
    [{ ...mid, type: "living" }],
    [[mid, ["sofa", "tv-console", "coffee-table"]]],
  );
  const sofa = added.find((f) => f.type === "sofa")!;
  const tv = added.find((f) => f.type === "tv-console")!;
  assert.ok(tv, "a TV");
  assert.equal(tv.turnDeg, (sofa.turnDeg + 180) % 360);
  const front = local({ x: 0, y: 0 }, sofa.turnDeg, 0, 1);
  const ahead = ((tv.x - sofa.x) * front.x + (tv.y - sofa.y) * front.y) / 1000;
  assert.ok(ahead > 2.5, `TV is ${ahead} m in front of the sofa`);
}

// The user's own sofa anchors a new coffee table; their desk stays put.
{
  const sofa: Furniture = {
    id: "f1",
    type: "sofa",
    x: 2000,
    y: 500,
    turnDeg: 0,
    color: "#000000",
  };
  const doc = flat([sofa]);
  const { added } = setUp(
    doc,
    [
      { ...left, type: "living" },
      { ...right, type: "study" },
    ],
    [[left, ["coffee-table"]]],
  );
  assert.equal(added.length, 1);
  assert.equal(added[0].type, "coffee-table");
  assert.equal(added[0].x, 2000);
  assert.ok(Math.abs(added[0].y - (500 + 1150)) < 1);
  assert.ok(added.every((f) => f.id !== "f1"));
}

// A 1 m wide room is too small for a bed: nothing added, and it's reported.
{
  const { added, tight } = setUp(
    flat([], 1000),
    [
      { x: 500, y: 2000, type: "bedroom" },
      { x: 4500, y: 2000, type: "kitchen" },
    ],
    [[{ x: 500, y: 2000 }, ["double-bed", "bedside-table"]]],
  );
  assert.deepEqual(added, []);
  assert.equal(tight.length, 1);
  assert.ok(tight[0].pieces.includes("double bed"));
  assert.ok(tight[0].pieces.includes("bedside table"));
}

// A piece that doesn't fit doesn't cost the room the ones after it.
{
  const { added, tight } = setUp(
    flat([], 1000),
    [
      { x: 500, y: 2000, type: "bedroom" },
      { x: 4500, y: 2000, type: "kitchen" },
    ],
    [[{ x: 500, y: 2000 }, ["double-bed", "plant"]]],
  );
  assert.deepEqual(
    added.map((f) => f.type),
    ["plant"],
  );
  assert.deepEqual(tight[0].pieces, ["double bed"]);
}

// A living room too small for the usual clear floor still gets its sofa.
{
  const mid = { x: 1200, y: 1100 };
  const { added, tight } = setUp(
    single(2400, 2200),
    [{ ...mid, type: "living" }],
    [[mid, ["sofa"]]],
  );
  assert.deepEqual(
    added.map((f) => f.type),
    ["sofa"],
  );
  assert.deepEqual(tight, []);
}

// Nothing but a rug stands where a door opens, companions included.
{
  const doc = passThrough(2400);
  const mid = { x: 2000, y: 2000 };
  const { added } = setUp(
    doc,
    [{ ...mid, type: "living" }],
    [[mid, ["sofa", "coffee-table", "tv-console", "armchair", "plant"]]],
  );
  // The front door: 0.3 to 1.2 m along the north wall, 0.9 m deep.
  for (const f of added) {
    const b = box(doc, f);
    const origin = toFloor(doc, { x: 0, y: 0 })!;
    const clear =
      b.minX - origin.x >= 1.15 ||
      b.maxX - origin.x <= 0.35 ||
      b.minY - origin.y >= 0.9;
    assert.ok(clear, `${f.type} is in the front door's swing`);
  }
}

// A room too small for the usual size gets a smaller piece.
for (const [type, room, w, h] of [
  ["vanity", "bathroom", 800, 3500],
  ["dining-table", "living", 1700, 1900],
] as const) {
  const mid = { x: w / 2, y: h / 2 };
  const { added, tight } = setUp(
    single(w, h),
    [{ ...mid, type: room }],
    [[mid, [type]]],
  );
  assert.deepEqual(tight, []);
  assert.ok(added[0].w! < FURNITURE[type].w, `a smaller ${type}`);
}

/** One room of w by h millimetres. */
function single(w: number, h: number): Doc {
  return {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
    ceilingHeightM: 2.7,
    nodes: [
      { id: "a", x: 0, y: 0 },
      { id: "b", x: w, y: 0 },
      { id: "c", x: w, y: h },
      { id: "d", x: 0, y: h },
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
      thickness: 100,
      origin: "imported" as const,
    })),
    furniture: [],
  };
}

// A 2.4 m by 2 m bathroom gets a toilet, a basin and a shower, against
// walls and clear of each other.
{
  const doc = single(2400, 2000);
  const mid = { x: 1200, y: 1000 };
  const { added, tight, inRoom } = setUp(
    doc,
    [{ ...mid, type: "bathroom" }],
    [[mid, ["toilet", "vanity", "shower"]]],
  );
  assert.deepEqual(added.map((f) => f.type).sort(), [
    "shower",
    "toilet",
    "vanity",
  ]);
  assert.deepEqual(tight, []);
  for (const a of added) {
    for (const b of added) {
      if (a !== b)
        assert.ok(!overlaps(doc, a, b), `${a.type} overlaps ${b.type}`);
    }
    const behind = local(
      a,
      a.turnDeg,
      0,
      -(FURNITURE[a.type].d / 2 + 0.15) * 1000,
    );
    assert.notEqual(
      inRoom(behind),
      inRoom(a),
      `${a.type} isn't against a wall`,
    );
  }
}

// A 2.2 m by 1.8 m bathroom with its door in a corner: the toilet and
// basin, put in first, make room for the shower (the basin goes down a
// size) rather than leave it out.
{
  const doc: Doc = {
    ...single(2200, 1800),
    openings: [
      {
        id: "door",
        wallId: "w0",
        type: "door",
        offset: 100,
        width: 700,
        origin: "imported",
      },
    ],
  };
  const mid = { x: 1100, y: 900 };
  const { added, tight } = setUp(
    doc,
    [{ ...mid, type: "bathroom" }],
    [[mid, ["toilet", "vanity", "shower"]]],
  );
  assert.deepEqual(tight, []);
  assert.deepEqual(added.map((f) => f.type).sort(), [
    "shower",
    "toilet",
    "vanity",
  ]);
  for (const a of added) {
    for (const b of added) {
      if (a !== b)
        assert.ok(!overlaps(doc, a, b), `${a.type} overlaps ${b.type}`);
    }
  }
}

// A kitchen: the stove stands in line at the end of the counter.
{
  const doc = single(3500, 3000);
  const mid = { x: 1750, y: 1500 };
  const { added, tight } = setUp(
    doc,
    [{ ...mid, type: "kitchen" }],
    [[mid, ["kitchen-counter", "stove", "fridge"]]],
  );
  assert.deepEqual(added.map((f) => f.type).sort(), [
    "fridge",
    "kitchen-counter",
    "stove",
  ]);
  assert.deepEqual(tight, []);
  const counter = added.find((f) => f.type === "kitchen-counter")!;
  const stove = added.find((f) => f.type === "stove")!;
  assert.equal(stove.turnDeg, counter.turnDeg);
  // 1.2 m apart along the counter, level with it front to back.
  const across = local({ x: 0, y: 0 }, counter.turnDeg, 1, 0);
  const front = local({ x: 0, y: 0 }, counter.turnDeg, 0, 1);
  const dx = (stove.x - counter.x) / 1000;
  const dy = (stove.y - counter.y) / 1000;
  assert.ok(Math.abs(Math.abs(dx * across.x + dy * across.y) - 1.2) < 0.01);
  assert.ok(Math.abs(dx * front.x + dy * front.y) < 0.01);
  for (const a of added) {
    for (const b of added) {
      if (a !== b)
        assert.ok(!overlaps(doc, a, b), `${a.type} overlaps ${b.type}`);
    }
  }
}

// A stove with no counter to stand by isn't placed, and it's reported.
{
  const doc = single(3500, 3000);
  const mid = { x: 1750, y: 1500 };
  const { added, tight } = setUp(
    doc,
    [{ ...mid, type: "kitchen" }],
    [[mid, ["stove"]]],
  );
  assert.deepEqual(added, []);
  assert.deepEqual(tight[0].pieces, ["stove"]);
}

/**
 * A row of three rooms (1 unit = 1 mm): a 4 m living room, a kitchen
 * `kw` wide and a 1.5 m yard, all 4 m deep, plus any `extra` openings.
 * The front door is in the living room's north wall, the kitchen's door
 * from it near the north end and its door to the yard near the south end,
 * so the way to the yard cuts across the kitchen.
 */
function passThrough(kw: number, extra: EditorOpening[] = []): Doc {
  const x1 = 4000;
  const x2 = x1 + kw;
  const x3 = x2 + 1500;
  const at: Record<string, [number, number]> = {
    a: [0, 0],
    b: [x1, 0],
    c: [x2, 0],
    d: [x3, 0],
    e: [x3, 4000],
    f: [x2, 4000],
    g: [x1, 4000],
    h: [0, 4000],
  };
  const imported = "imported" as const;
  return {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
    ceilingHeightM: 2.7,
    nodes: Object.entries(at).map(([id, [x, y]]) => ({ id, x, y })),
    walls: [
      ["a", "b"],
      ["b", "c"],
      ["c", "d"],
      ["d", "e"],
      ["e", "f"],
      ["f", "g"],
      ["g", "h"],
      ["h", "a"],
      ["b", "g"],
      ["c", "f"],
    ].map(([from, to], i) => ({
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
        offset: 300,
        width: 900,
        origin: imported,
      },
      {
        id: "in",
        wallId: "w8",
        type: "door",
        offset: 200,
        width: 900,
        origin: imported,
      },
      {
        id: "yard",
        wallId: "w9",
        type: "door",
        offset: 2900,
        width: 900,
        origin: imported,
      },
      ...extra,
    ],
    furniture: [],
  };
}

// A narrow kitchen people walk through to the yard still gets its counter,
// stove and fridge: they may stand where the drawn route cut across, as
// long as there's a way from door to door.
{
  const doc = passThrough(2000);
  const mid = { x: 5000, y: 2000 };
  const { added, tight } = setUp(
    doc,
    [{ ...mid, type: "kitchen" }],
    [[mid, ["kitchen-counter", "stove", "fridge"]]],
  );
  assert.deepEqual(tight, []);
  assert.deepEqual(added.map((f) => f.type).sort(), [
    "fridge",
    "kitchen-counter",
    "stove",
  ]);
  for (const a of added) {
    for (const b of added) {
      if (a !== b)
        assert.ok(!overlaps(doc, a, b), `${a.type} overlaps ${b.type}`);
    }
  }
}

// A counter may stand under a window; a fridge still needs solid wall.
{
  // A window along nearly all of the kitchen's north wall (w1).
  const doc = passThrough(2400, [
    {
      id: "win",
      wallId: "w1",
      type: "window",
      offset: 100,
      width: 2200,
      origin: "imported",
    },
  ]);
  const mid = { x: 5200, y: 2000 };
  const { added } = setUp(
    doc,
    [{ ...mid, type: "kitchen" }],
    [[mid, ["kitchen-counter", "fridge"]]],
  );
  const counter = added.find((f) => f.type === "kitchen-counter");
  const fridge = added.find((f) => f.type === "fridge");
  assert.ok(counter && fridge, "counter and fridge placed");
  assert.ok(fridge.y > 1000, "the fridge isn't under the north window");
}

// Tall pieces (a wardrobe, a filing cabinet, a dresser's mirror) never stand
// across a window, even in part.
{
  const window = (id: string, wallId: string): EditorOpening => ({
    id,
    wallId,
    type: "window",
    offset: 700,
    width: 2600,
    origin: "imported",
  });
  const doc = {
    ...flat(),
    openings: [window("north", "w0"), window("west", "w5")],
  };
  const { added } = setUp(
    doc,
    [{ ...left, type: "bedroom" }],
    [[left, ["wardrobe", "filing-cabinet", "dresser"]]],
  );
  assert.ok(added.length > 0, "something placed");
  const panes = buildScene(doc)!.windows;
  for (const f of added) {
    assert.ok(
      !backOnWindow(f, toFloor(doc, f)!, panes),
      `${f.type} on a window`,
    );
  }
}

// Pieces touch, as a kitchen run does, or leave a walk between them: never
// a strip too narrow to walk through.
for (const w of [2000, 2200, 2600, 3000, 3600]) {
  const doc = passThrough(w);
  const mid = { x: 4000 + w / 2, y: 2000 };
  const { added } = setUp(
    doc,
    [{ ...mid, type: "kitchen" }],
    [[mid, ["kitchen-counter", "stove", "fridge", "dining-table"]]],
  );
  for (const a of added) {
    for (const b of added) {
      if (a === b) continue;
      const [p, q] = [box(doc, a), box(doc, b)];
      const gx = Math.max(p.minX - q.maxX, q.minX - p.maxX);
      const gy = Math.max(p.minY - q.maxY, q.minY - p.maxY);
      const along =
        gx > gy
          ? Math.min(p.maxY, q.maxY) - Math.max(p.minY, q.minY)
          : Math.min(p.maxX, q.maxX) - Math.max(p.minX, q.minX);
      const gap = Math.max(gx, gy);
      assert.ok(
        along <= 0.01 || gap <= 0.06 || gap >= 0.59,
        `${a.type} and ${b.type} are ${gap.toFixed(2)} m apart (${w} wide)`,
      );
    }
  }
}

// The way-through check: a strip along one wall leaves a way; a piece
// across the whole room doesn't.
{
  const doc = single(3000, 2000);
  const found = detectRooms(doc)!;
  const g = found.grid;
  const space = new Uint8Array(g.n);
  for (const k of found.rooms[0].cells) space[k] = 1;
  const cell = (x: number, y: number) => {
    const p = toFloor(doc, { x, y })!;
    return g.at(p.x, p.y);
  };
  const ends = [cell(200, 1000), cell(2800, 1000)];
  const keep = new Uint8Array(g.n);
  /** The floor between two corners (drawing units) taken by a piece. */
  const occ = (x0: number, x1: number, y0: number, y1: number) => {
    const a = toFloor(doc, { x: x0, y: y0 })!;
    const b = toFloor(doc, { x: x1, y: y1 })!;
    const o = new Uint8Array(g.n);
    for (let k = 0; k < g.n; k++) {
      if (!space[k]) continue;
      const i = k % g.nx;
      const x = g.minX + (i + 0.5) * g.cell;
      const y = g.minZ + ((k - i) / g.nx + 0.5) * g.cell;
      if (x > a.x && x < b.x && y > a.y && y < b.y) o[k] = 1;
    }
    return o;
  };
  assert.ok(passable(g, space, new Uint8Array(g.n), ends, keep));
  assert.ok(passable(g, space, occ(500, 2500, 0, 650), ends, keep));
  assert.ok(!passable(g, space, occ(1200, 1800, 0, 2000), ends, keep));
  // A gap of 0.4 m is too narrow to walk.
  assert.ok(!passable(g, space, occ(1200, 1800, 0, 1550), ends, keep));
  // A piece's front must be reachable, not sealed off behind another.
  const wall = occ(1200, 1800, 0, 2000);
  const near = [ends[0]];
  assert.ok(passable(g, space, wall, near, keep, [[cell(800, 1000)]]));
  assert.ok(!passable(g, space, wall, near, keep, [[cell(2400, 1000)]]));
}

// The HDB 2-room flat, its bedroom and kitchen split off the living room
// as the user would: the bedroom (2.1 by 2.4 m inside) gets a bed with its
// foot to the open side, and the kitchen one run along its solid wall.
{
  const doc = reducer(initialState, {
    type: "load-layout",
    layout: Layout.parse(twoRoom),
  }).doc;
  const dividers: RoomDivider[] = [
    { id: "bed", a: { x: 207, y: 72 }, b: { x: 207, y: 170 } },
    { id: "kitchen", a: { x: 206, y: 342 }, b: { x: 206, y: 431 } },
  ];
  const bedroom = { x: 140, y: 90 };
  const kitchen = { x: 120, y: 400 };
  const unnamed = detectRooms(doc, dividers)!;
  const d = describeFound(
    doc,
    unnamed,
    [
      { ...bedroom, type: "bedroom" },
      { ...kitchen, type: "kitchen" },
      { x: 280, y: 120, type: "living" },
    ],
    dividers,
  );
  const found = nameRooms(unnamed, d.of);
  const want = (at: typeof bedroom, types: FurnitureType[]) =>
    types.map((type) => ({
      room: roomAtPoint(doc, found, at),
      type,
      color: "#123456",
    }));
  const { added } = furnish(doc, found, d.of, d.analysis, [
    ...want(bedroom, ["double-bed", "bedside-table", "wardrobe"]),
    ...want(kitchen, ["kitchen-counter", "stove", "fridge"]),
  ]);
  const of = (t: FurnitureType) => added.find((f) => f.type === t);
  assert.ok(of("double-bed"), "the bedroom gets its bed");
  // Fridge, counter and stove stand in a row, backs to one wall, touching.
  const run = (["fridge", "kitchen-counter", "stove"] as const).map((t) =>
    of(t)!,
  );
  assert.ok(run.every(Boolean), "a whole kitchen run");
  assert.ok(run.every((f) => f.turnDeg === run[0].turnDeg));
  const boxes = run.map((f) => box(doc, f)).sort((a, b) => a.minX - b.minX);
  for (let n = 1; n < boxes.length; n++) {
    assert.ok(Math.abs(boxes[n].minX - boxes[n - 1].maxX) < 0.06, "touching");
  }
  // The fridge is at an end, not between the counter and the stove.
  const fridge = box(doc, run[0]);
  assert.ok([boxes[0].minX, boxes[2].minX].includes(fridge.minX), "at an end");
}

assert.equal(turnFor([0, 1]), 0);
assert.equal(turnFor([1, 0]), 270);
// The front of a piece turned 90° faces west (-x), as in View3D.
const west = local({ x: 0, y: 0 }, 90, 0, 1);
assert.ok(Math.abs(west.x + 1) < 1e-9 && Math.abs(west.y) < 1e-9);

// The HDB 4-room flat's two bathrooms each get a toilet, a basin and a
// shower: in front of a bathroom's door only 0.6 m is kept clear (and its
// swing), not the 1 m other rooms keep.
{
  const doc = reducer(initialState, {
    type: "load-layout",
    layout: Layout.parse(fourRoom),
  }).doc;
  const unnamed = detectRooms(doc)!;
  const d = describeFound(doc, unnamed, [], []);
  const found = nameRooms(unnamed, d.of);
  for (const name of ["Bathroom 1", "Bathroom 2"]) {
    const room = d.of.findIndex((info) => info?.name === name);
    assert.ok(room >= 0, `${name} found`);
    const { added, tight } = furnish(
      doc,
      found,
      d.of,
      d.analysis,
      (["toilet", "vanity", "shower"] as const).map((type) => ({
        room,
        type,
        color: "#123456",
      })),
    );
    assert.deepEqual(tight, [], `${name} has room for everything`);
    assert.equal(added.length, 3);
  }
}

console.log("furnish: ok");
