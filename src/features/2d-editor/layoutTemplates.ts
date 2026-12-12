import type { FurnitureType } from "@/lib/schema";
import { FURNITURE, turned } from "./furniture3d";
import { ROUTE_WIDTH_M } from "./circulation";
import { clearFront } from "./furnish";
import type { Doc } from "./types";
import { fromFloor, toFloor } from "./walls3d";

/** What a layout is for. */
export type LayoutGroup = "work" | "sleep" | "relax";

export const GROUPS: { id: LayoutGroup; name: string }[] = [
  { id: "work", name: "Work" },
  { id: "sleep", name: "Sleep" },
  { id: "relax", name: "Relax" },
];

/** What a space is called on the plan, by what its layout is for. */
const SPACE_NAME: Record<LayoutGroup, string> = {
  work: "Work area",
  sleep: "Sleep area",
  relax: "Lounge area",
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
  /** What it fits, side by side along the back wall, or a fixed arrangement: sizes the space. */
  pieces: FurnitureType[] | Omit<Slot, "w" | "d">[];
}

/** Ready-made layouts: each suggests a space, sized for its pieces. */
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

/** The id a marked-out area has in place of a layout's. */
export const AREA_ID = "area";
/** A marked-out area's side, metres. */
export const AREA_SIDE = 2;

/** A space suggested on the plan: where its middle is (drawing units) and its quarter-turn. */
export interface Space {
  id: string;
  /** A layout's id, or `AREA_ID`. */
  layout: string;
  x: number;
  y: number;
  turn: number;
}

/**
 * A space's size, across and deep, metres: its pieces with the clear floor
 * Ideas keeps in front of each (to pull out a chair, open a wardrobe), and a
 * walking route past them, which Ideas never furnishes over.
 */
export function spaceSize(layout: string) {
  const l = LAYOUTS.find((x) => x.id === layout);
  if (!l) return { w: AREA_SIDE, d: AREA_SIDE };
  const slots = slotsFor(l);
  const used = Math.max(...slots.map((s) => s.back + s.d + clearFront(s.type)));
  return { w: outlineOf(slots).w, d: used + ROUTE_WIDTH_M };
}

/** A space's name on the plan, and with its size. */
export function spaceName(layout: string) {
  const l = LAYOUTS.find((x) => x.id === layout);
  return l ? SPACE_NAME[l.group] : "New space";
}
export function spaceLabel(layout: string) {
  const { w, d } = spaceSize(layout);
  return `${spaceName(layout)} · ${w.toFixed(1)} × ${d.toFixed(1)} m`;
}

/** What a layout fits, as a phrase: "a desk and a bookshelf". */
export function fits(layout: LayoutTemplate) {
  const counts = new Map<string, number>();
  for (const s of slotsFor(layout)) {
    if (s.type === "rug") continue;
    const name = FURNITURE[s.type].name.toLowerCase();
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const parts = [...counts].map(([name, n]) =>
    n === 1 ? `a ${name}` : `${n} ${name}s`,
  );
  return parts.length > 1
    ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`
    : parts[0];
}

/**
 * A space as a flat box with its middle at `x`, `y` (drawing units), turned
 * by `turn`: `pieceCorners` gives its four corners.
 */
export function spaceBox({
  layout,
  x,
  y,
  turn,
}: Pick<Space, "layout" | "x" | "y" | "turn">) {
  return { type: "rug" as const, x, y, turnDeg: turn, ...spaceSize(layout) };
}

/**
 * The furniture a layout suggests inside its space, as boxes on the plan
 * (drawing units, never added to the plan): backs to the space's back edge,
 * turned with it. Null for an area or without a scale.
 */
export function spacePieces(
  doc: Doc,
  space: Pick<Space, "layout" | "x" | "y" | "turn">,
) {
  const layout = LAYOUTS.find((l) => l.id === space.layout);
  const c = toFloor(doc, space);
  if (!layout || !c) return null;
  const { w, d } = spaceSize(layout.id);
  const pieces = [];
  for (const s of slotsFor(layout)) {
    // The piece's middle from the space's middle, in the space's frame.
    const o = turned(
      space.turn,
      s.left + s.w / 2 - w / 2,
      s.back + s.d / 2 - d / 2,
    );
    const p = fromFloor(doc, { x: c.x + o.x, y: c.y + o.y });
    if (!p) return null;
    pieces.push({ type: s.type, ...p, turnDeg: space.turn, w: s.w, d: s.d });
  }
  return pieces;
}
