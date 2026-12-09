// Run from the repo root:
// npm test -- style
import assert from "node:assert/strict";
import { z } from "zod";
import { FLOORS, LOOKS, SOFAS } from "@/lib/looks";
import { describeFound, detectRooms, nameRooms } from "./rooms";
import { initialState, reducer } from "./state";
import {
  cleanPick,
  enforceAnswers,
  faceRoles,
  fallbackPick,
  optionsFor,
  roomBrief,
  StylePickWire,
  StyleRequest,
  textureWord,
  type StylePick,
} from "./style";
import { emptyDoc, type Doc } from "./types";

// A 6 m by 3 m flat split into two rooms by a wall at 3 m (1 unit = 1 mm).
const flat: Doc = {
  ...emptyDoc,
  scale: { metresPerUnit: 0.001, source: "user" },
  ceilingHeightM: 2.7,
  nodes: [
    { id: "a", x: 0, y: 0 },
    { id: "b", x: 3000, y: 0 },
    { id: "c", x: 6000, y: 0 },
    { id: "d", x: 6000, y: 3000 },
    { id: "e", x: 3000, y: 3000 },
    { id: "f", x: 0, y: 3000 },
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
    // The middle wall is the user's O.space wall; the rest is the flat.
    origin: i === 6 ? ("user" as const) : ("imported" as const),
  })),
  furniture: [
    {
      id: "f1",
      type: "double-bed",
      x: 1500,
      y: 1500,
      turnDeg: 0,
      color: "#000000",
    },
    { id: "f2", type: "desk", x: 4500, y: 1000, turnDeg: 0, color: "#000000" },
    { id: "f3", type: "sofa", x: 4500, y: 2000, turnDeg: 0, color: "#000000" },
  ],
};

// Rooms, typed the way Check & improve tags them.
const unnamed = detectRooms(flat);
assert.ok(unnamed && unnamed.rooms.length === 2, "two rooms");
const described = describeFound(
  flat,
  unnamed,
  [
    { x: 1500, y: 1500, type: "bedroom" },
    { x: 4500, y: 1500, type: "study" },
  ],
  [],
);
const found = nameRooms(unnamed, described.of);
const rooms = roomBrief(flat, found, described.of);
const bedroomAt = rooms.findIndex((r) => r.type === "bedroom");
const studyAt = rooms.findIndex((r) => r.type === "study");
const bedroom = rooms[bedroomAt];
const study = rooms[studyAt];

// Each piece is in the room it stands in, and each room has its type.
assert.deepEqual(
  bedroom.pieces.map((p) => p.id),
  ["f1"],
);
assert.deepEqual(study.pieces.map((p) => p.id).sort(), ["f2", "f3"]);
assert.ok(rooms.every((r) => r.room >= 0)); // nothing outside

// Options: what the room's type can have, less what it has. A bed rules out
// other beds; bedside tables come with a bed, the coffee table with a sofa.
assert.ok(!bedroom.options.some((t) => t.endsWith("bed")));
assert.ok(bedroom.options.includes("bedside-table"));
assert.ok(!study.options.includes("desk"));
assert.ok(!optionsFor("study", []).includes("coffee-table"));
assert.ok(optionsFor("living", []).includes("coffee-table"));
assert.ok(!optionsFor("bedroom", ["wardrobe"]).includes("wardrobe"));
assert.deepEqual(optionsFor("bathroom", []), [
  "toilet",
  "vanity",
  "shower",
  "bathtub",
  "plant",
]);
assert.deepEqual(optionsFor("storage", []), []);
// A stove needs a kitchen counter, there already or on offer.
assert.ok(optionsFor("kitchen", []).includes("stove"));
assert.ok(optionsFor("kitchen", ["kitchen-counter"]).includes("stove"));

const look = LOOKS[0];
const req = (floor: "none" | "light", sofa: "none" | "dark") =>
  StyleRequest.parse({
    quiz: { lookId: look.id, floor, sofa, liked: [LOOKS[1].id] },
    rooms,
  });
const decided = req("light", "dark");
const open = req("none", "none");

// Requests: only real looks and answers; a piece can't be sent twice.
assert.ok(
  !StyleRequest.safeParse({
    ...decided,
    quiz: { ...decided.quiz, lookId: "x" },
  }).success,
);
assert.ok(
  !StyleRequest.safeParse({
    ...decided,
    rooms: [...rooms, { ...rooms[0], room: 1 }],
  }).success,
);

const pick: StylePick = {
  name: "Calm oak",
  wallPaint: "#F1EDE6",
  rooms: [
    { room: bedroomAt, wallFinish: "main", paint: "#D8DDD3" },
    { room: studyAt, wallFinish: "accent", paint: "#C9D1C4" },
  ],
  add: [
    { room: bedroomAt, type: "bedside-table", color: "#8a6a4a" },
    { room: bedroomAt, type: "wardrobe", color: "#ece6dc" },
    { room: bedroomAt, type: "single-bed", color: "#ffffff" }, // has a bed already
    { room: bedroomAt, type: "tv-console", color: "#000000" }, // not offered
    { room: studyAt, type: "bookshelf", color: "#a88f72" },
    { room: studyAt, type: "bookshelf", color: "#000000" }, // twice
  ],
  pieces: [
    { id: "f1", color: "#aabbcc" },
    { id: "f2", color: "#112233" },
    { id: "f3", color: "#ff0000" },
  ],
  floors: [],
  why: "Soft tones for rest.",
};
// What Gemini sends back is cleaned: only the pieces and rooms sent, hex
// colours, and floors only when undecided.
assert.deepEqual(cleanPick(decided, pick), pick);
assert.deepEqual(
  cleanPick(decided, {
    ...pick,
    pieces: [...pick.pieces, { id: "nope", color: "#000000" }],
  }).pieces,
  pick.pieces,
);
assert.equal(
  cleanPick(decided, { ...pick, wallPaint: "white" }).wallPaint,
  fallbackPick(decided).wallPaint,
);
const someFloor = {
  room: 0,
  floor: { color: "#cccccc", pattern: "tile" as const },
};
assert.deepEqual(
  cleanPick(decided, { ...pick, floors: [someFloor] }).floors,
  [],
);
assert.deepEqual(cleanPick(open, { ...pick, floors: [someFloor] }).floors, [
  someFloor,
]);
assert.deepEqual(
  cleanPick(decided, {
    ...pick,
    add: [
      { room: 99, type: "plant", color: "#00ff00" },
      { room: 0.5, type: "plant", color: "#00ff00" },
      { room: 0, type: "plant", color: "green" },
    ],
  }).add,
  [],
);
assert.equal(
  cleanPick(decided, { ...pick, name: "  " }).name,
  fallbackPick(decided).name,
);
// Gemini refuses schemas with patterns, bounds or length limits on bigger
// plans ("too many states for serving"), so the wire schema has none.
const BANNED = new Set([
  "pattern",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "minItems",
  "maxItems",
  "minLength",
  "maxLength",
  "format",
]);
const bannedKeys = (node: unknown, out: string[] = []): string[] => {
  if (Array.isArray(node)) node.forEach((n) => bannedKeys(n, out));
  else if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      if (k === "properties" && v && typeof v === "object") {
        // Property names (like the floor's "pattern") aren't keywords.
        Object.values(v).forEach((p) => bannedKeys(p, out));
        continue;
      }
      if (BANNED.has(k)) out.push(k);
      bannedKeys(v, out);
    }
  }
  return out;
};
assert.deepEqual(
  bannedKeys(z.toJSONSchema(StylePickWire, { io: "input" })),
  [],
);

// Room walls: only rooms that were sent, and hex paint.
assert.deepEqual(
  cleanPick(decided, {
    ...pick,
    rooms: [
      ...pick.rooms,
      { room: 9, wallFinish: "main", paint: "#ffffff" },
      { room: bedroomAt, wallFinish: "main", paint: "beige" },
    ],
  }).rooms,
  pick.rooms,
);
assert.deepEqual(fallbackPick(decided).rooms, []);

// The user's answers win: their sofa keeps its colour, their floor stays.
const style = enforceAnswers(decided, pick);
// Each room's finish and paint, by its position in the brief.
assert.deepEqual(
  style.roomFinishes,
  [
    { room: bedroomAt, role: "main" },
    { room: studyAt, role: "accent" },
  ].sort((a, b) => a.room - b.room),
);
assert.deepEqual(
  style.roomPaints,
  [
    { room: bedroomAt, color: "#d8ddd3" },
    { room: studyAt, color: "#c9d1c4" },
  ].sort((a, b) => a.room - b.room),
);
// The middle wall's study side takes the accent, its bedroom side the main.
const roles = faceRoles(flat, found, rooms, style);
assert.equal(roles.length, 2);
const studySide = roles.find((f) => f.role === "accent")!;
const bedSide = roles.find((f) => f.role === "main")!;
assert.ok(studySide && bedSide && studySide.facing !== bedSide.facing);
assert.deepEqual(faceRoles(flat, null, rooms, style), []);
assert.equal(style.lookId, look.id);
assert.equal(style.wallPaint, "#f1ede6");
const colour = new Map(style.pieces.map((p) => [p.id, p.color]));
assert.equal(colour.get("f3"), SOFAS.dark.seat.toLowerCase());
assert.equal(colour.get("f1"), "#aabbcc");
assert.equal(style.floor.color, FLOORS.light.front.toLowerCase());
assert.deepEqual(style.roomFloors, []);
// Additions are kept to what was offered: each type once, no second bed.
assert.deepEqual(
  style.add.map((p) => `${p.room} ${p.type}`).sort(),
  [
    `${bedroomAt} bedside-table`,
    `${bedroomAt} wardrobe`,
    `${studyAt} bookshelf`,
  ].sort(),
);
// A piece the model missed still gets a colour.
assert.equal(enforceAnswers(decided, { ...pick, pieces: [] }).pieces.length, 3);
// Undecided floor and sofa: the model's sofa colour, its floor for its room,
// and the fallback's floor for the rest.
const free = enforceAnswers(open, { ...pick, floors: [someFloor] });
assert.equal(free.pieces.find((p) => p.id === "f3")?.color, "#ff0000");
assert.equal(free.roomFloors.length, rooms.length);
assert.deepEqual(free.roomFloors[0].floor, someFloor.floor);

// A new sofa takes the user's sofa colour too; a coffee table without a sofa
// is dropped.
const living = StyleRequest.parse({
  quiz: { lookId: look.id, floor: "light", sofa: "dark", liked: [] },
  rooms: [
    {
      room: 0,
      type: "living",
      name: "Living",
      areaM2: 20,
      pieces: [],
      options: optionsFor("living", []),
    },
  ],
});
const withSofa = enforceAnswers(living, {
  ...pick,
  pieces: [],
  add: [
    { room: 0, type: "sofa", color: "#123456" },
    { room: 0, type: "coffee-table", color: "#654321" },
  ],
});
assert.equal(withSofa.add[0].color, SOFAS.dark.seat.toLowerCase());
assert.equal(withSofa.add.length, 2);
const noSofa = enforceAnswers(living, {
  ...pick,
  pieces: [],
  add: [{ room: 0, type: "coffee-table", color: "#654321" }],
});
assert.deepEqual(noSofa.add, []);

// The fallback is always valid for its own request, and furnishes by type.
assert.deepEqual(cleanPick(open, fallbackPick(open)), fallbackPick(open));
assert.deepEqual(
  cleanPick(decided, fallbackPick(decided)),
  fallbackPick(decided),
);
assert.deepEqual(
  fallbackPick(living).add.map((p) => p.type),
  ["sofa", "coffee-table", "rug", "tv-console", "plant"],
);

// Kitchens and bathrooms: a stove without a counter is dropped, and the
// fallback fits them out.
const wet = StyleRequest.parse({
  quiz: { lookId: look.id, floor: "light", sofa: "none", liked: [] },
  rooms: [
    {
      room: 0,
      type: "kitchen",
      name: "Kitchen",
      areaM2: 9,
      pieces: [],
      options: optionsFor("kitchen", []),
    },
    {
      room: 1,
      type: "bathroom",
      name: "Bathroom",
      areaM2: 4,
      pieces: [],
      options: optionsFor("bathroom", []),
    },
  ],
});
assert.deepEqual(
  enforceAnswers(wet, {
    ...pick,
    pieces: [],
    add: [{ room: 0, type: "stove", color: "#2f2f2d" }],
  }).add,
  [],
);
assert.deepEqual(
  enforceAnswers(wet, fallbackPick(wet)).add.map((p) => `${p.room} ${p.type}`),
  [
    "0 kitchen-counter",
    "0 stove",
    "0 fridge",
    "0 dining-table",
    "1 toilet",
    "1 vanity",
    "1 shower",
  ],
);
// No felt, fabric or slats in wet rooms: the bathroom's accent becomes main.
assert.ok(
  look.accent.startsWith("ACOUSTIC") && look.highlight.startsWith("SLAT"),
);
assert.deepEqual(
  enforceAnswers(wet, {
    ...pick,
    rooms: [
      { room: 0, wallFinish: "highlight", paint: "#eeeeee" },
      { room: 1, wallFinish: "accent", paint: "#eeeeee" },
    ],
  }).roomFinishes,
  [
    { room: 0, role: "main" },
    { room: 1, role: "main" },
  ],
);

// Paint stays light where it must: the home's base paint, and small rooms (the
// 4 m² bathroom); a bigger room may go dark.
const moody = enforceAnswers(wet, {
  ...pick,
  wallPaint: "#2a2826",
  rooms: [
    { room: 0, wallFinish: "main", paint: "#353842" },
    { room: 1, wallFinish: "main", paint: "#423e3b" },
  ],
});
assert.equal(moody.wallPaint, "#ebe4d8"); // the mid tone's soft paint
assert.deepEqual(moody.roomPaints, [{ room: 0, color: "#353842" }]);

// Fixtures are white whatever the look.
assert.equal(
  fallbackPick(wet).add.find((p) => p.type === "toilet")?.color,
  "#f4f2ee",
);

assert.equal(textureWord("acoustic-felt"), "soft felt");
assert.equal(textureWord("unknown-series"), "matte");

// Through the reducer: walls, paint, floors and furniture in one undo step.
const editing = { ...initialState, phase: "edit" as const, doc: flat };
const styled = reducer(editing, {
  type: "apply-style",
  lookId: look.id,
  wallPaint: style.wallPaint,
  floor: style.floor,
  roomFloors: [{ point: { x: 1500, y: 1500 }, floor: someFloor.floor }],
  faceRoles: roles,
  roomPaints: [{ point: { x: 1500, y: 1500 }, color: "#d8ddd3" }],
  add: [
    { id: "f9", type: "plant", x: 5500, y: 2500, turnDeg: 0, color: "#5f7a5a" },
  ],
  pieces: style.pieces,
});
assert.equal(styled.error, null);
assert.ok(styled.doc.surfaces.length > 0); // the middle wall's faces
assert.equal(styled.doc.wallPaint, "#f1ede6");
assert.deepEqual(styled.doc.floor, style.floor);
assert.equal(styled.doc.roomFloors?.length, 1);
assert.equal(styled.doc.roomPaints?.[0].color, "#d8ddd3");
// Each side of the middle wall has its room's finish.
const sideMaterial = (facing: string) =>
  styled.doc.surfaces.find((s) => s.facing === facing)?.finishes[0].material;
assert.equal(sideMaterial(studySide.facing), look.accent);
assert.equal(sideMaterial(bedSide.facing), look.main);
assert.equal(styled.doc.furniture?.[0].color, "#aabbcc");
assert.equal(styled.doc.furniture?.length, 4);
assert.equal(styled.doc.furniture?.[3].color, "#5f7a5a");
// Another style swaps the first one's pieces for its own, in one step.
const swapped = reducer(styled, {
  type: "apply-style",
  lookId: LOOKS[1].id,
  wallPaint: "#eeeeee",
  floor: style.floor,
  roomFloors: [],
  faceRoles: [],
  roomPaints: [],
  add: [
    { id: "f9", type: "rug", x: 4500, y: 1500, turnDeg: 0, color: "#000000" },
  ],
  pieces: [],
  replaces: ["f9"],
});
assert.deepEqual(
  swapped.doc.furniture?.map((f) => `${f.id} ${f.type}`),
  ["f1 double-bed", "f2 desk", "f3 sofa", "f9 rug"],
);
assert.deepEqual(swapped.doc.roomPaints, []);
assert.equal(
  reducer(swapped, { type: "undo" }).doc.furniture?.[3].type,
  "plant",
);
const undone = reducer(styled, { type: "undo" });
assert.equal(undone.doc.surfaces.length, 0);
assert.equal(undone.doc.wallPaint, flat.wallPaint);
assert.equal(undone.doc.furniture?.[0].color, "#000000");
assert.equal(undone.doc.furniture?.length, 3);

// No O.space walls drawn yet (only the flat's own walls): the paint,
// furniture, floor and colours still go on; there's just no look to put on.
const noWalls = reducer(
  { ...editing, doc: { ...flat, walls: flat.walls.slice(0, 6) } },
  {
    type: "apply-style",
    lookId: look.id,
    wallPaint: "#eeeeee",
    floor: style.floor,
    roomFloors: [],
    faceRoles: [],
    roomPaints: [],
    add: [
      { id: "f9", type: "rug", x: 1500, y: 1500, turnDeg: 0, color: "#000000" },
    ],
    pieces: [{ id: "f1", color: "#123456" }],
  },
);
assert.equal(noWalls.error, null);
assert.equal(noWalls.doc.surfaces.length, 0);
assert.equal(noWalls.doc.wallPaint, "#eeeeee");
assert.equal(noWalls.doc.furniture?.length, 4);
assert.equal(noWalls.doc.furniture?.[0].color, "#123456");

console.log("style: ok");
