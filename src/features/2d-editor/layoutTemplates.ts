import type { Furniture, FurnitureType } from "@/lib/schema";
import { FURNITURE, turned } from "./furniture3d";
import type { Vec } from "./geometry";
import { nextId } from "./ops";
import type { Rect } from "./outline";
import { OWALL_THICKNESS_MM } from "./panels";
import type { RoomType } from "./roomTypes";
import type { Doc } from "./types";
import { fromFloor, toFloor } from "./walls3d";

/** What a layout is for; each can make a whole room into that kind of room. */
export type LayoutUse = "study" | "guest" | "kids" | "chill";

export const USES: {
  id: LayoutUse;
  name: string;
  /** The room it makes: its type, and the name it's given. */
  type: RoomType;
  room: string;
}[] = [
  { id: "study", name: "Study", type: "study", room: "Study" },
  { id: "guest", name: "Guest", type: "bedroom", room: "Guest room" },
  { id: "kids", name: "Kids", type: "bedroom", room: "Kids room" },
  { id: "chill", name: "Chill", type: "living", room: "Chill room" },
];

/** A piece in a layout: `left` and `back` are metres from its back-left corner, facing the front. */
interface Slot {
  type: FurnitureType;
  left: number;
  back: number;
}

export interface LayoutTemplate {
  id: string;
  use: LayoutUse;
  name: string;
  /** Across and deep, metres: the pieces' outline. */
  w: number;
  d: number;
  slots: Slot[];
}

const t = (
  id: string,
  use: LayoutUse,
  name: string,
  slots: Slot[],
): LayoutTemplate => ({
  id,
  use,
  name,
  w: Math.max(...slots.map((s) => s.left + FURNITURE[s.type].w)),
  d: Math.max(...slots.map((s) => s.back + FURNITURE[s.type].d)),
  slots,
});
const at = (type: FurnitureType, left: number, back = 0): Slot => ({
  type,
  left,
  back,
});

/** Ready-made layouts, backs against a wall. */
export const LAYOUTS: LayoutTemplate[] = [
  t("desk-shelf", "study", "Desk + bookshelf", [
    at("desk", 0),
    at("bookshelf", 1.7),
  ]),
  t("desk-reading", "study", "Desk + reading chair", [
    at("desk", 0),
    at("armchair", 1.8),
    at("floor-lamp", 2.75),
  ]),
  t("two-desks", "study", "Two desks", [at("desk", 0), at("desk", 1.7)]),
  t("single-wardrobe", "guest", "Single bed + wardrobe", [
    at("single-bed", 0),
    at("wardrobe", 1.15),
  ]),
  t("double-wardrobe", "guest", "Double bed + wardrobe", [
    at("double-bed", 0),
    at("bedside-table", 1.7),
    at("wardrobe", 2.3),
  ]),
  t("kids-bed-desk", "kids", "Bed, desk + shelf", [
    at("kids-bed", 0),
    at("desk", 1.2),
    at("bookshelf", 2.9),
  ]),
  t("chill-corner", "chill", "Two armchairs + lamp", [
    at("rug", 0),
    at("armchair", 0.2, 0.2),
    at("floor-lamp", 1.1, 0.1),
    at("armchair", 1.55, 0.2),
  ]),
];

/**
 * A layout's pieces with its middle at `centre` (drawing units), turned by
 * `turnDeg`, as furniture with fresh ids. Null without a scale.
 */
export function layoutPieces(
  doc: Doc,
  layout: LayoutTemplate,
  centre: Vec,
  turnDeg: number,
): Furniture[] | null {
  const c = toFloor(doc, centre);
  if (!c) return null;
  const ids = (doc.furniture ?? []).map((f) => f.id);
  const pieces: Furniture[] = [];
  for (const s of layout.slots) {
    const { w, d, color } = FURNITURE[s.type];
    // The piece's middle from the layout's middle, in the layout's frame.
    const o = turned(
      turnDeg,
      s.left + w / 2 - layout.w / 2,
      s.back + d / 2 - layout.d / 2,
    );
    const p = fromFloor(doc, { x: c.x + o.x, y: c.y + o.y });
    if (!p) return null;
    const id = nextId("f", ids);
    ids.push(id);
    pieces.push({ id, type: s.type, ...p, turnDeg, color });
  }
  return pieces;
}

/**
 * An O.space panel along a layout's open front, as a wall to draw (drawing
 * units). Layouts turn in quarter turns, so it always runs along an axis.
 */
export function screenRect(
  doc: Doc,
  layout: LayoutTemplate,
  centre: Vec,
  turnDeg: number,
): Rect | null {
  const c = toFloor(doc, centre);
  if (!c) return null;
  const t = OWALL_THICKNESS_MM / 1000;
  const ends = [
    [-layout.w / 2, layout.d / 2],
    [layout.w / 2, layout.d / 2 + t],
  ].map(([x, z]) => {
    const o = turned(turnDeg, x, z);
    return fromFloor(doc, { x: c.x + o.x, y: c.y + o.y });
  });
  const [a, b] = ends;
  if (!a || !b) return null;
  return {
    x0: Math.min(a.x, b.x),
    y0: Math.min(a.y, b.y),
    x1: Math.max(a.x, b.x),
    y1: Math.max(a.y, b.y),
  };
}
