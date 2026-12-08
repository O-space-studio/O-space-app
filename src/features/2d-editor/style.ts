import { z } from "zod";
import {
  Floor,
  FurnitureType,
  type Furniture,
  type Surface,
} from "@/lib/schema";
import {
  FLOORS,
  LOOKS,
  ROLES,
  SOFAS,
  type FloorId,
  type Look,
  type Role,
  type SofaId,
} from "@/lib/looks";
import { computeFaces, computeSurfaces } from "./faces";
import { roomAtPoint, roomInFront, type Rooms } from "./rooms";
import { ROOM_TYPES, type RoomInfo, type RoomType } from "./roomTypes";
import { CATALOGUE, materialById } from "./schema";
import type { Doc } from "./types";

/**
 * "Furnish & style my rooms": the quiz's look (three real finishes), the
 * home's floor and sofa, each room's type and the furniture already in it
 * become one styled home. The finishes and the user's answers are fixed. The
 * model picks which furniture to add from each room's options, a colour for
 * every piece, and a paint colour for the flat's own walls; the editor's code
 * places the pieces (furnish.ts) and puts it all on (`apply-style`).
 */

export const MAX_ROOMS = 20;
export const MAX_PIECES = 60;
/** At most this many new pieces in one room, so rooms don't get crowded. */
export const MAX_ADD_PER_ROOM = 7;

const LookId = z.enum(LOOKS.map((l) => l.id) as [string, ...string[]]);
const FloorAnswer = z.enum(Object.keys(FLOORS) as [FloorId, ...FloorId[]]);
const SofaAnswer = z.enum(Object.keys(SOFAS) as [SofaId, ...SofaId[]]);
const Hex = z.string().regex(/^#[0-9a-f]{6}$/i);

/** The quiz result. "none" is "not decided yet" / "not bought yet". */
export const QuizBrief = z.object({
  lookId: LookId,
  floor: FloorAnswer,
  sofa: SofaAnswer,
  liked: z.array(LookId).max(3),
});
export type QuizBrief = z.infer<typeof QuizBrief>;

const BEDS: FurnitureType[] = ["double-bed", "single-bed", "kids-bed"];

/** What can go in a room of each type, roughly most important first. */
const OPTIONS: Record<RoomType, FurnitureType[]> = {
  living: [
    "sofa",
    "coffee-table",
    "rug",
    "tv-console",
    "armchair",
    "sideboard",
    "bookshelf",
    "floor-lamp",
    "plant",
    "dining-table",
  ],
  bedroom: [
    "double-bed",
    "single-bed",
    "kids-bed",
    "bedside-table",
    "wardrobe",
    "dresser",
    "desk",
    "floor-lamp",
    "plant",
  ],
  study: [
    "desk",
    "bookshelf",
    "filing-cabinet",
    "armchair",
    "floor-lamp",
    "plant",
  ],
  kitchen: [
    "kitchen-counter",
    "stove",
    "fridge",
    "dining-table",
    "bar-stools",
    "plant",
  ],
  bathroom: ["toilet", "vanity", "shower", "bathtub", "plant"],
  storage: [],
  corridor: ["plant"],
  other: ["plant"],
};

/**
 * What a room could still get: its type's options less what it already has.
 * A room with a bed gets no other bed; the coffee table and rug need a sofa,
 * bedside tables a bed and a stove a kitchen counter, already there or among
 * the options.
 */
export function optionsFor(
  type: RoomType,
  has: readonly FurnitureType[],
): FurnitureType[] {
  const bed = has.some((t) => BEDS.includes(t));
  const open = OPTIONS[type].filter(
    (t) => !has.includes(t) && !(bed && BEDS.includes(t)),
  );
  const can = (t: FurnitureType) => has.includes(t) || open.includes(t);
  return open.filter((t) => {
    if (t === "coffee-table" || t === "rug") return can("sofa");
    if (t === "bedside-table") return BEDS.some(can);
    if (t === "stove") return can("kitchen-counter");
    return true;
  });
}

const Piece = z.object({ id: z.string().min(1).max(40), type: FurnitureType });

/** One room: what it's for, the furniture in it and what could be added. */
const RoomBrief = z.object({
  /** Index into the 3D view's rooms, or -1 for pieces outside every room. */
  room: z
    .number()
    .int()
    .min(-1)
    .max(MAX_ROOMS - 1),
  type: z.enum(ROOM_TYPES),
  name: z.string().trim().min(1).max(40),
  areaM2: z.number().min(0).max(2000),
  pieces: z.array(Piece).max(MAX_PIECES),
  options: z.array(FurnitureType).max(FurnitureType.options.length),
});
export type RoomBrief = z.infer<typeof RoomBrief>;

/** What the browser sends. */
export const StyleRequest = z
  .object({
    quiz: QuizBrief,
    rooms: z.array(RoomBrief).max(MAX_ROOMS + 1),
  })
  .refine((r) => {
    const ids = r.rooms.flatMap((room) => room.pieces.map((p) => p.id));
    return ids.length <= MAX_PIECES && new Set(ids).size === ids.length;
  }, "Too many pieces, or the same piece twice");
export type StyleRequest = z.infer<typeof StyleRequest>;

/** A piece to add: which room (position in `rooms`), what, and its colour. */
export interface NewPiece {
  room: number;
  type: FurnitureType;
  color: string;
}

/**
 * One room's walls: which of the look's finishes goes on the O.space walls
 * facing into it, and the paint for the flat's own walls in it.
 */
export interface RoomWalls {
  room: number;
  wallFinish: Role;
  paint: string;
}

/** What the model returns. `room` is always a position in `rooms`. */
export interface StylePick {
  name: string;
  wallPaint: string;
  rooms: RoomWalls[];
  add: NewPiece[];
  pieces: { id: string; color: string }[];
  floors: { room: number; floor: Floor }[];
  why: string;
}

/** The style to put on: the quiz look, paint, floors, new pieces and colours. */
export interface Style {
  lookId: string;
  name: string;
  why: string;
  wallPaint: string;
  floor: Floor;
  /** Per-room floors, by position in the request's `rooms`. */
  roomFloors: { room: number; floor: Floor }[];
  /** The finish on the O.space walls facing into a room, where chosen. */
  roomFinishes: { room: number; role: Role }[];
  /** Paint on the flat's own walls in a room, where chosen. */
  roomPaints: { room: number; color: string }[];
  /** New pieces for furnish.ts to place, most important first in each room. */
  add: NewPiece[];
  pieces: { id: string; color: string }[];
}

const Colour = z.string().describe("hex colour like #a1b2c3");

/**
 * The shape Gemini answers in. It is kept plain on purpose: no patterns,
 * bounds, length limits or per-request enums, which make Gemini refuse the
 * schema ("too many states for serving") on bigger plans. `cleanPick` does
 * the checking instead.
 */
export const StylePickWire = z.object({
  name: z.string(),
  wallPaint: Colour,
  rooms: z.array(
    z.object({
      room: z.number(),
      wallFinish: z.enum(ROLES as [Role, ...Role[]]),
      paint: Colour,
    }),
  ),
  add: z.array(
    z.object({ room: z.number(), type: FurnitureType, color: Colour }),
  ),
  pieces: z.array(z.object({ id: z.string(), color: Colour })),
  floors: z.array(
    z.object({
      room: z.number(),
      floor: z.object({
        color: Colour,
        pattern: z.enum(["plank", "tile", "plain"]),
      }),
    }),
  ),
  why: z.string(),
});
export type StylePickWire = z.infer<typeof StylePickWire>;

const isHex = (c: string) => Hex.safeParse(c).success;

/**
 * The model's answer with anything invalid dropped: rooms that weren't sent,
 * pieces that aren't the user's, colours that aren't hex, and floors when the
 * user already chose one. One bad entry no longer costs the whole answer.
 */
export function cleanPick(req: StyleRequest, raw: StylePickWire): StylePick {
  const fallback = fallbackPick(req);
  const ids = new Set(req.rooms.flatMap((r) => r.pieces.map((p) => p.id)));
  const isRoom = (n: number) =>
    Number.isInteger(n) && n >= 0 && n < req.rooms.length;
  const name = raw.name.trim().slice(0, 40);
  return {
    name: name || fallback.name,
    wallPaint: isHex(raw.wallPaint) ? raw.wallPaint : fallback.wallPaint,
    rooms: raw.rooms.filter((r) => isRoom(r.room) && isHex(r.paint)),
    add: raw.add.filter((p) => isRoom(p.room) && isHex(p.color)),
    pieces: raw.pieces.filter((p) => ids.has(p.id) && isHex(p.color)),
    floors:
      req.quiz.floor === "none"
        ? raw.floors.filter((f) => isRoom(f.room) && isHex(f.floor.color))
        : [],
    why: raw.why.trim().slice(0, 200),
  };
}

/** How a catalogue series feels, in words the model can style around. */
const TEXTURE: Record<string, string> = {
  hue: "smooth matte",
  "hue-leather": "leather grain",
  "hue-metallic": "metallic sheen",
  touch: "soft-touch matte",
  glossy: "high gloss",
  classic: "wood-look grain",
  real: "embossed real timber",
  stone: "natural stone",
  "acoustic-felt": "soft felt",
  "acoustic-fabric": "woven fabric",
  "acoustic-slat": "timber slats",
};

export function textureWord(series: string): string {
  if (TEXTURE[series]) return TEXTURE[series];
  const s = CATALOGUE.series[series];
  if (!s) return "matte";
  if (s.metalness > 0.3) return "metallic";
  if (s.roughness < 0.25) return "glossy";
  return s.roughness > 0.75 ? "matte" : "satin";
}

export const lookOf = (id: string): Look => {
  const look = LOOKS.find((l) => l.id === id);
  if (!look) throw new Error(`Unknown look "${id}"`);
  return look;
};

const floorFrom = (id: FloorId): Floor => ({
  color: FLOORS[id].front.toLowerCase(),
  pattern: FLOORS[id].lines ?? "plain",
});

/** A floor to suit the look when the user hasn't decided: wood by tone. */
const TONE_FLOOR: Record<Look["tone"], FloorId> = {
  light: "light",
  mid: "mid",
  dark: "dark",
};
const WET: RoomType[] = ["kitchen", "bathroom"];

/** Under this, a room is small and its paint stays light. */
const SMALL_M2 = 8;

/**
 * Light enough for a small room or the home's base paint: rough lightness,
 * 0 black to 1 white. Moody paint is for bigger rooms.
 */
const isLight = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 >= 0.6;
};

/** Felt, fabric and timber slats: not for steam and splashes. */
const soaks = (material: string) =>
  materialById.get(material)?.series.startsWith("acoustic") ?? false;

/** A soft paint for the flat's own walls, by the look's tone, without the model. */
const TONE_PAINT: Record<Look["tone"], string> = {
  light: "#f4f0e8",
  mid: "#ebe4d8",
  dark: "#dcd8d2",
};

/** Colours by furniture kind for a tone, when there's no model. */
function toneColours(tone: Look["tone"]): Record<FurnitureType, string> {
  const dark = tone === "dark";
  const sofa = SOFAS[dark ? "dark" : tone === "mid" ? "mid" : "light"];
  const timber = dark ? "#4a3a2c" : tone === "mid" ? "#8a6a4a" : "#b08d68";
  const cabinet = dark ? "#3f3a35" : "#ece6dc";
  return {
    sofa: sofa.seat.toLowerCase(),
    armchair: sofa.back.toLowerCase(),
    rug: dark ? "#6b625a" : "#e8e1d6",
    "coffee-table": timber,
    "dining-table": timber,
    desk: timber,
    "bedside-table": timber,
    bookshelf: timber,
    "tv-console": cabinet,
    sideboard: cabinet,
    wardrobe: cabinet,
    dresser: cabinet,
    "filing-cabinet": dark ? "#5a5e63" : "#c9ccd0",
    "bar-stools": dark ? "#2f2f2d" : "#8a6a4a",
    "floor-lamp": "#efe6d6",
    toilet: "#f4f2ee",
    shower: dark ? "#2f2f2d" : "#9a9a96",
    bathtub: dark ? "#3f3a35" : "#e8e4dc",
    vanity: cabinet,
    "kitchen-counter": cabinet,
    stove: "#2f2f2d",
    fridge: dark ? "#2f2f2d" : "#c9ccd0",
    "double-bed": sofa.back.toLowerCase(),
    "single-bed": sofa.back.toLowerCase(),
    "kids-bed": dark ? "#8a9aa6" : "#dfe6ea",
    plant: "#5f7a5a",
  };
}

const KIDS = /kid|child|nursery|junior/i;

/** What a room gets without the model: a sensible set, from its options. */
const DEFAULTS: Record<RoomType, FurnitureType[]> = {
  living: ["sofa", "coffee-table", "rug", "tv-console", "plant"],
  bedroom: ["double-bed", "bedside-table", "wardrobe"],
  study: ["desk", "bookshelf", "plant"],
  kitchen: ["kitchen-counter", "stove", "fridge", "dining-table"],
  bathroom: ["toilet", "vanity", "shower"],
  storage: [],
  corridor: [],
  other: [],
};

function defaultsFor(r: RoomBrief): FurnitureType[] {
  return DEFAULTS[r.type]
    .map((t): FurnitureType =>
      t === "double-bed" && KIDS.test(r.name) ? "kids-bed" : t,
    )
    .filter((t) => r.options.includes(t));
}

/** Without the model (no key, a timeout, an error): defaults by room, tone colours. */
export function fallbackPick(req: StyleRequest): StylePick {
  const look = lookOf(req.quiz.lookId);
  const colours = toneColours(look.tone);
  return {
    name: look.name,
    wallPaint: TONE_PAINT[look.tone],
    // Without the model nobody knows the rooms' needs: both sides of each
    // wall alike, one paint everywhere.
    rooms: [],
    add: req.rooms.flatMap((r, room) =>
      defaultsFor(r).map((type) => ({ room, type, color: colours[type] })),
    ),
    pieces: req.rooms.flatMap((r) =>
      r.pieces.map((p) => ({ id: p.id, color: colours[p.type] })),
    ),
    floors:
      req.quiz.floor === "none"
        ? req.rooms.map((r, room) => ({
            room,
            floor: floorFrom(
              WET.includes(r.type) ? "tile" : TONE_FLOOR[look.tone],
            ),
          }))
        : [],
    why: `Furniture in tones that sit with ${look.name}.`,
  };
}

/**
 * The model's additions, kept to what each room offered: each type once, one
 * bed, a few pieces at most. The coffee table, rug, bedside tables and stove
 * only come with the sofa, bed or kitchen counter they go with.
 */
function keepAdds(req: StyleRequest, add: readonly NewPiece[]): NewPiece[] {
  const kept: NewPiece[] = [];
  req.rooms.forEach((r, room) => {
    const has = r.pieces.map((p) => p.type);
    const mine: NewPiece[] = [];
    for (const p of add) {
      if (p.room !== room || !r.options.includes(p.type)) continue;
      if (mine.some((m) => m.type === p.type)) continue;
      if (BEDS.includes(p.type) && mine.some((m) => BEDS.includes(m.type)))
        continue;
      if (mine.length >= MAX_ADD_PER_ROOM) break;
      mine.push({ ...p, color: p.color.toLowerCase() });
    }
    const got = (t: FurnitureType) =>
      has.includes(t) || mine.some((m) => m.type === t);
    kept.push(
      ...mine.filter((m) => {
        if (m.type === "coffee-table" || m.type === "rug") return got("sofa");
        if (m.type === "bedside-table") return BEDS.some(got);
        if (m.type === "stove") return got("kitchen-counter");
        return true;
      }),
    );
  });
  return kept;
}

/**
 * The style to put on: the model's pick (or the fallback's), with the user's
 * own answers winning. Their sofa keeps its colour and a decided floor stays.
 * Any piece the model missed takes the fallback colour.
 */
export function enforceAnswers(req: StyleRequest, pick: StylePick): Style {
  const look = lookOf(req.quiz.lookId);
  const fallback = fallbackPick(req);
  const picked = new Map(pick.pieces.map((p) => [p.id, p.color.toLowerCase()]));
  const fixedSofa =
    req.quiz.sofa === "none" ? null : SOFAS[req.quiz.sofa].seat.toLowerCase();
  const decided = req.quiz.floor !== "none";
  const roomFloors = decided
    ? []
    : req.rooms.map(
        (_, room) =>
          pick.floors.find((f) => f.room === room) ??
          fallback.floors.find((f) => f.room === room)!,
      );
  const types = new Map(
    req.rooms.flatMap((r) => r.pieces.map((p) => [p.id, p.type] as const)),
  );
  return {
    lookId: look.id,
    name: pick.name,
    why: pick.why,
    wallPaint: isLight(pick.wallPaint)
      ? pick.wallPaint.toLowerCase()
      : TONE_PAINT[look.tone],
    floor: decided
      ? floorFrom(req.quiz.floor)
      : floorFrom(TONE_FLOOR[look.tone]),
    roomFloors,
    roomFinishes: req.rooms.flatMap((r, room) => {
      const chose = pick.rooms.find((w) => w.room === room)?.wallFinish;
      if (!chose) return [];
      const wet = WET.includes(r.type) && soaks(look[chose]);
      return [{ room, role: wet ? "main" : chose }];
    }),
    // A dark paint in a small room shows the base paint instead.
    roomPaints: req.rooms.flatMap((r, room) => {
      const paint = pick.rooms.find((w) => w.room === room)?.paint;
      if (!paint || (r.areaM2 < SMALL_M2 && !isLight(paint))) return [];
      return [{ room, color: paint.toLowerCase() }];
    }),
    add: keepAdds(req, pick.add).map((p) =>
      p.type === "sofa" && fixedSofa ? { ...p, color: fixedSofa } : p,
    ),
    pieces: fallback.pieces.map(({ id, color }) => {
      if (types.get(id) === "sofa" && fixedSofa) {
        return { id, color: fixedSofa };
      }
      return { id, color: picked.get(id) ?? color };
    }),
  };
}

/**
 * The rooms as the model sees them: every room of the 3D view with its type,
 * the furniture in it and what it could get. Pieces outside every room come
 * last, in a room of their own with nothing to add.
 */
export function roomBrief(
  doc: Doc,
  found: Rooms | null,
  of: readonly (RoomInfo | null)[],
  extra: readonly Furniture[] = [],
): RoomBrief[] {
  const rooms: RoomBrief[] = (found?.rooms ?? [])
    .slice(0, MAX_ROOMS)
    .map((r, room) => ({
      room,
      type: of[room]?.type ?? "other",
      name: r.name.slice(0, 40),
      areaM2: Math.round(r.areaM2 * 10) / 10,
      pieces: [],
      options: [],
    }));
  const outside: RoomBrief = {
    room: -1,
    type: "other",
    name: "Outside the rooms",
    areaM2: 0,
    pieces: [],
    options: [],
  };
  for (const f of [...(doc.furniture ?? []), ...extra].slice(0, MAX_PIECES)) {
    const i = found ? roomAtPoint(doc, found, f) : -1;
    const into = i >= 0 && i < rooms.length ? rooms[i] : outside;
    into.pieces.push({ id: f.id, type: f.type });
  }
  for (const r of rooms) {
    r.options = optionsFor(
      r.type,
      r.pieces.map((p) => p.type),
    );
  }
  return outside.pieces.length ? [...rooms, outside] : rooms;
}

/** Where a wall face is, as finishes save it. */
export type FacePlace = Pick<Surface, "runs" | "facing" | "at" | "from" | "to">;

/**
 * The style's finish for each O.space wall face, by the room it looks into.
 * `rooms` is the brief the style answered (positions to the 3D view's rooms).
 * Faces looking into no chosen room are left out, for applyLook to decide.
 */
export function faceRoles(
  doc: Doc,
  found: Rooms | null,
  rooms: readonly RoomBrief[],
  style: Pick<Style, "roomFinishes">,
): (FacePlace & { role: Role })[] {
  if (!found) return [];
  const role = new Map<number, Role>();
  for (const f of style.roomFinishes) {
    const i = rooms[f.room]?.room ?? -1;
    if (i >= 0) role.set(i, f.role);
  }
  return computeSurfaces(doc, computeFaces(doc)).flatMap((s) => {
    if (!s.parts.every((p) => p.wall.origin === "user")) return [];
    const r = role.get(roomInFront(doc, found, s));
    return r
      ? [
          {
            runs: s.runs,
            facing: s.facing,
            at: s.at,
            from: s.from,
            to: s.to,
            role: r,
          },
        ]
      : [];
  });
}
