import type { Furniture, FurnitureType } from "@/lib/schema";
import { FURNITURE, turned } from "./furniture3d";
import type { Vec } from "./geometry";
import { nextId } from "./ops";
import type { RoomType } from "./roomTypes";
import type { Doc } from "./types";
import { fromFloor, toFloor } from "./walls3d";

/** What a layout is for. */
export type LayoutGroup = "work" | "sleep" | "relax";

export const GROUPS: { id: LayoutGroup; name: string }[] = [
  { id: "work", name: "Work" },
  { id: "sleep", name: "Sleep" },
  { id: "relax", name: "Relax" },
];

/** The room a layout's set becomes when it's made a space of its own. */
export const SPACE_OF: Record<LayoutGroup, { name: string; type: RoomType }> = {
  work: { name: "Work area", type: "study" },
  sleep: { name: "Sleep area", type: "bedroom" },
  relax: { name: "Lounge area", type: "living" },
};

/** The gap between pieces along a wall, metres. */
const GAP = 0.1;

/** A piece in a layout: `left` and `back` are metres from its back-left corner, facing the front. */
export interface Slot {
  type: FurnitureType;
  left: number;
  back: number;
  w: number;
  d: number;
}

export interface LayoutTemplate {
  id: string;
  group: LayoutGroup;
  name: string;
  /** Pieces side by side along the back wall, or a fixed arrangement. */
  pieces: FurnitureType[] | Omit<Slot, "w" | "d">[];
}

/** Ready-made layouts, backs against a wall. */
export const LAYOUTS: LayoutTemplate[] = [
  {
    id: "desk-shelf",
    group: "work",
    name: "Desk + bookshelf",
    pieces: ["desk", "bookshelf"],
  },
  {
    id: "desk-reading",
    group: "work",
    name: "Desk + reading chair",
    pieces: ["desk", "armchair", "floor-lamp"],
  },
  {
    id: "two-desks",
    group: "work",
    name: "Two desks",
    pieces: ["desk", "desk"],
  },
  {
    id: "single-wardrobe",
    group: "sleep",
    name: "Single bed + wardrobe",
    pieces: ["single-bed", "wardrobe"],
  },
  {
    id: "double-wardrobe",
    group: "sleep",
    name: "Double bed + wardrobe",
    pieces: ["double-bed", "bedside-table", "wardrobe"],
  },
  {
    id: "two-armchairs",
    group: "relax",
    name: "Two armchairs + lamp",
    pieces: [
      { type: "rug", left: 0, back: 0 },
      { type: "armchair", left: 0.2, back: 0.2 },
      { type: "floor-lamp", left: 1.1, back: 0.1 },
      { type: "armchair", left: 1.55, back: 0.2 },
    ],
  },
];

/** A layout's pieces, from its back-left corner. */
export function slotsFor(layout: LayoutTemplate): Slot[] {
  let left = 0;
  return layout.pieces.map((p) => {
    if (typeof p !== "string") {
      return { ...p, w: FURNITURE[p.type].w, d: FURNITURE[p.type].d };
    }
    const w = FURNITURE[p].w;
    const slot = { type: p, left, back: 0, w, d: FURNITURE[p].d };
    left += w + GAP;
    return slot;
  });
}

/** A layout's outline: across and deep, metres. */
export function outlineOf(slots: Slot[]) {
  return {
    w: Math.max(...slots.map((s) => s.left + s.w)),
    d: Math.max(...slots.map((s) => s.back + s.d)),
  };
}

/** A marked-out area's side, metres: it becomes a room of its own. */
export const AREA_SIDE = 2;

/**
 * An area as a flat box with its middle at `centre` (drawing units):
 * checked against walls and drawn like a rug.
 */
export function areaBox(centre: Vec, turnDeg: number) {
  return {
    type: "rug" as const,
    ...centre,
    turnDeg,
    w: AREA_SIDE,
    d: AREA_SIDE,
  };
}

/** Rooms a whole room can be made into, each laid out like one layout. */
export const ROOMS: { name: string; type: RoomType; layout: string }[] = [
  { name: "Study", type: "study", layout: "desk-shelf" },
  { name: "Guest room", type: "bedroom", layout: "double-wardrobe" },
  { name: "Lounge", type: "living", layout: "two-armchairs" },
];

/**
 * A layout's pieces with its middle at `centre` (drawing units),
 * turned by `turnDeg`, as furniture with fresh ids. Null without a scale.
 */
export function layoutPieces(
  doc: Doc,
  layout: LayoutTemplate,
  centre: Vec,
  turnDeg: number,
): Furniture[] | null {
  const c = toFloor(doc, centre);
  if (!c) return null;
  const slots = slotsFor(layout);
  const box = outlineOf(slots);
  const ids = (doc.furniture ?? []).map((f) => f.id);
  const pieces: Furniture[] = [];
  for (const s of slots) {
    // The piece's middle from the layout's middle, in the layout's frame.
    const o = turned(
      turnDeg,
      s.left + s.w / 2 - box.w / 2,
      s.back + s.d / 2 - box.d / 2,
    );
    const p = fromFloor(doc, { x: c.x + o.x, y: c.y + o.y });
    if (!p) return null;
    const id = nextId("f", ids);
    ids.push(id);
    pieces.push({
      id,
      type: s.type,
      ...p,
      turnDeg,
      color: FURNITURE[s.type].color,
    });
  }
  return pieces;
}
