import type { FurnitureType } from "@/lib/schema";
import { FURNITURE, turned } from "./furniture3d";
import { ROUTE_WIDTH_M } from "./circulation";
import { clearFront } from "./furnish";
import type { Vec } from "./geometry";
import type { Face } from "./outline";
import { docOutlines } from "./outlineDoc";
import { detectRooms, roomAtPoint } from "./rooms";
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

/** How near a wall a space's edge is pulled flush to it, m. */
const SNAP_M = 0.1;

/** The faces of the walls as drawn, per plan: spaces snap to these. */
const facesFor = new WeakMap<Doc, Face[]>();

/**
 * Where a space with its middle at `at` (drawing units) may go: pushed out
 * of any wall face it crosses, to the side its middle is on, and flush
 * against a face its edge comes within `SNAP_M` of. The faces are the walls'
 * outlines as drawn, so joints and short stubs are where they look. Null
 * when its middle isn't in a room, before or after, or it's too big for the
 * gap between two walls, so a space never goes outside the home.
 * shortcut: slanted walls are ignored, upgrade if plans with them get spaces.
 */
export function fitSpace(
  doc: Doc,
  space: Pick<Space, "layout" | "turn">,
  at: Vec,
): Vec | null {
  if (!doc.scale) return at;
  // Where no rooms can be found on the plan, only the walls hold it.
  const found = detectRooms(doc);
  const inside = (p: Vec) => !found || roomAtPoint(doc, found, p) >= 0;
  if (!inside(at)) return null;
  const m = doc.scale.metresPerUnit;
  const { w, d } = spaceSize(space.layout);
  // Spaces turn in quarters, so they stay boxes along the drawing's axes.
  const side = space.turn % 180 === 0;
  const half = { x: (side ? w : d) / 2 / m, y: (side ? d : w) / 2 / m };
  const snap = SNAP_M / m;
  let faces = facesFor.get(doc);
  if (!faces) {
    faces = docOutlines(doc).flatMap((s) => s.faces);
    facesFor.set(doc, faces);
  }
  const eps = 1e-6;

  /**
   * Placed along `k` afresh from the pointer, with `q`'s place on the other
   * axis: off the faces beside it there, and flush to a near one. Afresh, so
   * a later round undoes a push from a wall it's no longer beside.
   */
  const along = (q: Vec | null, k: "x" | "y"): Vec | null => {
    if (!q) return null;
    const p = { ...q, [k]: at[k] };
    const o = k === "x" ? "y" : "x";
    let lo = -Infinity;
    let hi = Infinity;
    for (const f of faces) {
      // Faces across this axis, beside the space along the other.
      if (f.axis !== k) continue;
      if (f.to <= p[o] - half[o] + eps || f.from >= p[o] + half[o] - eps) {
        continue;
      }
      // Wall on the low side, facing the space's middle, or the high side.
      if (f.out[k] > 0 && f.at <= p[k]) lo = Math.max(lo, f.at);
      else if (f.out[k] < 0 && f.at >= p[k]) hi = Math.min(hi, f.at);
    }
    // Too big for the gap between the walls either side.
    if (hi - lo < 2 * half[k] - eps) return null;
    // How far each side is off its wall, negative when it's crossing it.
    const toLo = p[k] - half[k] - lo;
    const toHi = hi - p[k] - half[k];
    // Out of a wall it crosses, else flush with the nearer wall in reach.
    if (toLo < 0 || (toLo < snap && toLo <= toHi)) {
      return { ...p, [k]: lo + half[k] };
    }
    if (toHi < snap) return { ...p, [k]: hi - half[k] };
    return p;
  };
  // Moving along one axis changes which faces are beside it on the other,
  // so each order goes round twice. Near a corner the orders can differ:
  // take the one that moves it least, which keeps it in the corner.
  const tries = [
    along(along(along(along(at, "x"), "y"), "x"), "y"),
    along(along(along(along(at, "y"), "x"), "y"), "x"),
  ].filter((p): p is Vec => !!p && inside(p));
  const moved = (p: Vec) => Math.hypot(p.x - at.x, p.y - at.y);
  return tries.sort((a, b) => moved(a) - moved(b))[0] ?? null;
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
