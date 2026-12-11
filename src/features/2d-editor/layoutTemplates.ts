import type { Furniture, FurnitureType } from "@/lib/schema";
import { FURNITURE, turned } from "./furniture3d";
import type { Vec } from "./geometry";
import { nextId } from "./ops";
import type { RoomType } from "./roomTypes";
import type { Doc } from "./types";
import { fromFloor, toFloor } from "./walls3d";

/** What a layout is for. */
export type LayoutGroup = "work" | "sleep" | "relax";
export type LayoutSize = "S" | "M" | "L";

export const GROUPS: { id: LayoutGroup; name: string }[] = [
  { id: "work", name: "Work" },
  { id: "sleep", name: "Sleep" },
  { id: "relax", name: "Relax" },
];

export const SIZES: LayoutSize[] = ["S", "M", "L"];

/** How wide a piece is at each size, metres; other pieces keep their usual size. */
const SIZED: Partial<Record<FurnitureType, Record<LayoutSize, number>>> = {
  desk: { S: 1.2, M: 1.6, L: 2.0 },
  bookshelf: { S: 0.8, M: 1.0, L: 1.4 },
  wardrobe: { S: 1.0, M: 1.5, L: 2.0 },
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
  /** Pieces side by side along the back wall, sized by S/M/L; or a fixed arrangement. */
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

/** Whether S/M/L changes a layout. */
export const sizable = (layout: LayoutTemplate) =>
  typeof layout.pieces[0] === "string";

/** A layout's pieces at a size, from its back-left corner. */
export function slotsFor(layout: LayoutTemplate, size: LayoutSize): Slot[] {
  let left = 0;
  return layout.pieces.map((p) => {
    if (typeof p !== "string") {
      return { ...p, w: FURNITURE[p.type].w, d: FURNITURE[p.type].d };
    }
    const w = SIZED[p]?.[size] ?? FURNITURE[p].w;
    const slot = { type: p, left, back: 0, w, d: FURNITURE[p].d };
    left += w + GAP;
    return slot;
  });
}

/** A layout's outline at a size: across and deep, metres. */
export function outlineOf(slots: Slot[]) {
  return {
    w: Math.max(...slots.map((s) => s.left + s.w)),
    d: Math.max(...slots.map((s) => s.back + s.d)),
  };
}

/** Spaces marked out with just a box, no furniture: it becomes a room of its own. */
export const AREAS = [
  "Play corner",
  "Reading nook",
  "Exercise space",
  "Work corner",
];

/** An area's size, across and deep, metres. */
export const AREA_SIZES: Record<LayoutSize, [number, number]> = {
  S: [1.5, 1.5],
  M: [2, 2],
  L: [2.5, 3],
};

/**
 * An area as a flat box the size it's marked at, with its middle at `centre`
 * (drawing units): checked against walls and drawn like a rug.
 */
export function areaBox(centre: Vec, size: LayoutSize, turnDeg: number) {
  const [w, d] = AREA_SIZES[size];
  return { type: "rug" as const, ...centre, turnDeg, w, d };
}

/** Rooms a whole room can be made into, each laid out like one layout. */
export const ROOMS: { name: string; type: RoomType; layout: string }[] = [
  { name: "Study", type: "study", layout: "desk-shelf" },
  { name: "Guest room", type: "bedroom", layout: "double-wardrobe" },
  { name: "Lounge", type: "living", layout: "two-armchairs" },
];

/**
 * A layout's pieces at `size` with its middle at `centre` (drawing units),
 * turned by `turnDeg`, as furniture with fresh ids. Null without a scale.
 */
export function layoutPieces(
  doc: Doc,
  layout: LayoutTemplate,
  size: LayoutSize,
  centre: Vec,
  turnDeg: number,
): Furniture[] | null {
  const c = toFloor(doc, centre);
  if (!c) return null;
  const slots = slotsFor(layout, size);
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
      // Only a size that isn't the type's usual one is stored.
      ...(s.w !== FURNITURE[s.type].w && { w: s.w }),
    });
  }
  return pieces;
}
