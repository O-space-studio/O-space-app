import type { Furniture, FurnitureType } from "@/lib/schema";
import type { Vec } from "./geometry";
import type { Doc } from "./types";
import { buildScene, toFloor } from "./walls3d";

/**
 * The furniture the 3D view can place: a size, a starting colour, and a model
 * built from boxes and balls. A model sits on the floor with its middle at the
 * origin; its back is at -z and its front at +z. Sizes are in metres.
 */

export interface FurnitureKind {
  name: string;
  /** Footprint across (x) and deep (z), metres. */
  w: number;
  d: number;
  color: string;
}

export const FURNITURE: Record<FurnitureType, FurnitureKind> = {
  sofa: { name: "Sofa", w: 2.2, d: 0.9, color: "#8a9a6a" },
  rug: { name: "Rug", w: 2.6, d: 1.5, color: "#d9cdb8" },
  "coffee-table": { name: "Coffee table", w: 1.2, d: 0.6, color: "#8a5a47" },
  plant: { name: "Plant", w: 0.4, d: 0.4, color: "#6f8a55" },
  "double-bed": { name: "Double bed", w: 1.6, d: 2.0, color: "#b9c2cf" },
  "kids-bed": { name: "Single bed", w: 1.0, d: 1.8, color: "#e2c7a4" },
  wardrobe: { name: "Wardrobe", w: 1.5, d: 0.6, color: "#b8aa98" },
  desk: { name: "Desk", w: 1.6, d: 0.7, color: "#b8a98d" },
};

export const FURNITURE_TYPES = Object.keys(FURNITURE) as FurnitureType[];

/** Colours a piece can be changed to. */
export const FURNITURE_COLOURS = [
  "#8a9a6a",
  "#c9b79c",
  "#8a5a47",
  "#4f5b68",
  "#b8a98d",
  "#d9d4cc",
  "#2f2f2d",
  "#a65f4a",
];

export type Part =
  | {
      shape: "box";
      size: [number, number, number];
      at: [number, number, number];
      color: string;
    }
  | {
      shape: "ball";
      radius: number;
      at: [number, number, number];
      color: string;
    };

/** A hex colour made lighter (f > 1) or darker (f < 1). */
export function shade(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  return (
    "#" +
    [16, 8, 0]
      .map((s) =>
        Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}

type Box = [number, number, number, number, number, number, string];

/** A box from its size and where its bottom middle sits. */
const b = (
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: string,
): Box => [w, h, d, x, y, z, color];

function boxes(list: Box[]): Part[] {
  return list.map(([w, h, d, x, y, z, color]) => ({
    shape: "box",
    size: [w, h, d],
    at: [x, y + h / 2, z],
    color,
  }));
}

/** A piece's size, metres: what it was resized to, or its type's usual size. */
export function sizeOf(f: Pick<Furniture, "type" | "w" | "d">) {
  return { w: f.w ?? FURNITURE[f.type].w, d: f.d ?? FURNITURE[f.type].d };
}

/** Plants come in one size; everything else can be resized. */
export const resizable = (type: FurnitureType) => type !== "plant";

/** How small and large a piece may be made, metres: half to twice its usual size. */
export function sizeRange(type: FurnitureType, side: "w" | "d") {
  const usual = FURNITURE[type][side];
  const step = (v: number) => Math.round(v / 0.05) * 0.05;
  return { min: Math.max(0.3, step(usual / 2)), max: step(usual * 2) };
}

/** A point in a piece's own frame (x across, z deep), turned as the piece is, on the 3D floor. */
export function turned(turnDeg: number, x: number, z: number): Vec {
  const t = (-turnDeg * Math.PI) / 180;
  return {
    x: x * Math.cos(t) + z * Math.sin(t),
    y: -x * Math.sin(t) + z * Math.cos(t),
  };
}

/**
 * The turn that points a piece's front (+z) from `centre` toward `pointer`,
 * both on the 3D floor, in 5° steps from 0 to 355, as the Direction slider.
 */
export function turnToward(centre: Vec, pointer: Vec) {
  // The front of a piece turned t° points along (-sin t, cos t): see `turned`.
  const deg =
    (Math.atan2(-(pointer.x - centre.x), pointer.y - centre.y) * 180) / Math.PI;
  return (((Math.round(deg / 5) * 5) % 360) + 360) % 360;
}

/**
 * Resize a piece by dragging one of its handles. `sx` and `sz` (-1, 0 or 1)
 * say which side across and deep the handle is on; 0 is an edge handle, which
 * leaves that side's size alone. `anchor` is the opposite handle, which stays
 * put, and `pointer` where the handle is dragged to, both on the 3D floor in
 * metres. Gives the new size, in 5 cm steps within `sizeRange`, and where the
 * piece's middle goes; null for a piece that can't be resized.
 */
export function resizeFrom(
  f: Pick<Furniture, "type" | "turnDeg" | "w" | "d">,
  anchor: Vec,
  pointer: Vec,
  sx: -1 | 0 | 1,
  sz: -1 | 0 | 1,
) {
  if (!resizable(f.type)) return null;
  // The pointer in the piece's own frame: `turned` undone.
  const t = (-f.turnDeg * Math.PI) / 180;
  const dx = pointer.x - anchor.x;
  const dy = pointer.y - anchor.y;
  const across = dx * Math.cos(t) - dy * Math.sin(t);
  const deep = dx * Math.sin(t) + dy * Math.cos(t);
  const fit = (side: "w" | "d", v: number) => {
    const { min, max } = sizeRange(f.type, side);
    return Math.min(max, Math.max(min, (Math.round(v / 0.05) * 5) / 100));
  };
  const size = sizeOf(f);
  // Dragged back past the anchor, a side shrinks to its smallest.
  const w = sx ? fit("w", sx * across) : size.w;
  const d = sz ? fit("d", sz * deep) : size.d;
  const half = turned(f.turnDeg, (sx * w) / 2, (sz * d) / 2);
  return { w, d, centre: { x: anchor.x + half.x, y: anchor.y + half.y } };
}

/** What a piece is built from, in the colour and size it was given. */
export function furnitureParts(
  type: FurnitureType,
  c: string,
  size: { w: number; d: number } = FURNITURE[type],
): Part[] {
  const { w, d } = size;
  const hw = w / 2;
  const hd = d / 2;
  switch (type) {
    case "sofa": {
      const cush = (w - 0.4) / 2 - 0.01;
      return boxes([
        b(w, 0.2, d, 0, 0.05, 0, shade(c, 0.8)),
        b(w, 0.4, 0.24, 0, 0.25, -hd + 0.12, c),
        b(0.2, 0.25, d - 0.24, -hw + 0.1, 0.25, 0.12, shade(c, 0.95)),
        b(0.2, 0.25, d - 0.24, hw - 0.1, 0.25, 0.12, shade(c, 0.95)),
        b(cush, 0.13, d - 0.24, -cush / 2 - 0.005, 0.25, 0.12, shade(c, 1.08)),
        b(cush, 0.13, d - 0.24, cush / 2 + 0.005, 0.25, 0.12, shade(c, 1.08)),
      ]);
    }
    case "rug":
      return boxes([
        b(w, 0.02, d, 0, 0, 0, c),
        b(w - 0.24, 0.005, d - 0.24, 0, 0.02, 0, shade(c, 0.93)),
      ]);
    case "coffee-table": {
      const leg = (x: number, z: number) =>
        b(0.07, 0.24, 0.07, x, 0, z, shade(c, 0.6));
      return boxes([
        leg(-hw + 0.04, -hd + 0.04),
        leg(hw - 0.04, -hd + 0.04),
        leg(-hw + 0.04, hd - 0.04),
        leg(hw - 0.04, hd - 0.04),
        b(w, 0.06, d, 0, 0.24, 0, c),
      ]);
    }
    case "plant":
      return [
        ...boxes([b(0.3, 0.3, 0.3, 0, 0, 0, "#b5a38c")]),
        { shape: "ball", radius: 0.17, at: [0, 0.62, 0], color: c },
        {
          shape: "ball",
          radius: 0.11,
          at: [-0.08, 0.5, 0.05],
          color: shade(c, 0.85),
        },
        {
          shape: "ball",
          radius: 0.12,
          at: [0.09, 0.52, 0.04],
          color: shade(c, 1.12),
        },
      ];
    case "double-bed":
    case "kids-bed": {
      const frame = type === "double-bed" ? "#8a6a4f" : "#c9a77c";
      const pillow = (w - 0.38) / 2;
      return boxes([
        b(w, 0.15, d, 0, 0, 0, frame),
        b(w, 0.55, 0.1, 0, 0.15, -hd + 0.05, shade(frame, 0.9)),
        b(w - 0.1, 0.17, d - 0.15, 0, 0.15, 0.025, "#f1ece4"),
        b(pillow, 0.09, 0.3, -pillow / 2 - 0.02, 0.32, -hd + 0.35, "#faf7f2"),
        b(pillow, 0.09, 0.3, pillow / 2 + 0.02, 0.32, -hd + 0.35, "#faf7f2"),
        b(w - 0.1, 0.06, d - 0.75, 0, 0.32, 0.3, c),
      ]);
    }
    case "wardrobe":
      return boxes([
        b(w, 2.1, d, 0, 0, 0, c),
        b(0.012, 1.9, 0.01, 0, 0.1, hd + 0.005, shade(c, 0.7)),
        b(0.025, 0.4, 0.03, -0.05, 0.9, hd + 0.02, "#6b5a45"),
        b(0.025, 0.4, 0.03, 0.05, 0.9, hd + 0.02, "#6b5a45"),
      ]);
    case "desk":
      return boxes([
        b(0.4, 0.72, d, -hw + 0.2, 0, 0, shade(c, 0.9)),
        b(0.05, 0.72, d, hw - 0.025, 0, 0, shade(c, 0.7)),
        b(w, 0.05, d, 0, 0.72, 0, c),
        b(0.5, 0.3, 0.04, 0.1, 0.77, -0.15, "#2c2c2a"),
        b(0.14, 0.05, 0.14, 0.1, 0.77, -0.12, "#444444"),
        // The chair, pulled up to the front of the desk.
        b(0.42, 0.05, 0.42, 0.1, 0.45, hd + 0.3, "#4a4a46"),
        b(0.42, 0.3, 0.05, 0.1, 0.5, hd + 0.5, "#4a4a46"),
        b(0.05, 0.45, 0.05, 0.1, 0, hd + 0.3, "#333333"),
      ]);
  }
}

/** The corners of a piece's footprint on the floor, metres, after it's turned. */
export function footprint(f: Pick<Furniture, "type" | "turnDeg" | "w" | "d">) {
  const { w, d } = sizeOf(f);
  const t = (-f.turnDeg * Math.PI) / 180;
  return [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [w / 2, d / 2],
    [-w / 2, d / 2],
  ].map(([x, z]) => ({
    x: x * Math.cos(t) + z * Math.sin(t),
    y: -x * Math.sin(t) + z * Math.cos(t),
  }));
}

/** Walls lower than this off the floor (not lintels over doors) block furniture. */
const FLOOR_WALL_M = 0.3;
/** Furniture may touch a wall, just not go into it. */
const TOUCH_M = 0.01;

const cross = (o: Vec, a: Vec, b: Vec) =>
  (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** Whether segments ab and cd cross (not just touch). */
function crosses(a: Vec, b: Vec, c: Vec, d: Vec) {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** Whether `p` is inside the polygon `poly` (any shape, closed or not). */
function inside(p: Vec, poly: Vec[]) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
    ) {
      hit = !hit;
    }
  }
  return hit;
}

/**
 * Everything a model draws, seen from above, as a rectangle around its middle
 * (metres, before turning): wider than the footprint where parts stick out,
 * like the desk's chair.
 */
const bodies = new Map<
  string,
  { x0: number; x1: number; z0: number; z1: number }
>();
export function body(f: Pick<Furniture, "type" | "w" | "d">) {
  const { w, d } = sizeOf(f);
  const key = `${f.type} ${w} ${d}`;
  let b = bodies.get(key);
  if (b) return b;
  b = { x0: -w / 2, x1: w / 2, z0: -d / 2, z1: d / 2 };
  for (const p of furnitureParts(f.type, FURNITURE[f.type].color, { w, d })) {
    const [hx, hz] =
      p.shape === "box" ? [p.size[0] / 2, p.size[2] / 2] : [p.radius, p.radius];
    b.x0 = Math.min(b.x0, p.at[0] - hx);
    b.x1 = Math.max(b.x1, p.at[0] + hx);
    b.z0 = Math.min(b.z0, p.at[2] - hz);
    b.z1 = Math.max(b.z1, p.at[2] + hz);
  }
  if (bodies.size > 64) bodies.clear();
  bodies.set(key, b);
  return b;
}

/**
 * The piece's outline from above, turned, around its middle (metres): all of
 * the model, pulled in 1 cm so a piece pushed flush against a wall still fits.
 */
function outline(f: Pick<Furniture, "type" | "turnDeg" | "w" | "d">) {
  const { x0, x1, z0, z1 } = body(f);
  const t = (-f.turnDeg * Math.PI) / 180;
  return [
    [x0 + TOUCH_M, z0 + TOUCH_M],
    [x1 - TOUCH_M, z0 + TOUCH_M],
    [x1 - TOUCH_M, z1 - TOUCH_M],
    [x0 + TOUCH_M, z1 - TOUCH_M],
  ].map(([x, z]) => ({
    x: x * Math.cos(t) + z * Math.sin(t),
    y: -x * Math.sin(t) + z * Math.cos(t),
  }));
}

/** Whether two polygons overlap: an edge crosses, or one sits inside the other. */
export function overlaps(a: Vec[], b: Vec[]) {
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      if (crosses(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) {
        return true;
      }
    }
  }
  return a.some((p) => inside(p, b)) || b.some((p) => inside(p, a));
}

/** Wall outlines on the 3D floor that furniture can't go into. */
export function floorWalls(doc: Doc): Vec[][] {
  return (buildScene(doc)?.prisms ?? [])
    .filter((p) => !p.glass && p.bottom < FLOOR_WALL_M)
    .map((p) => p.outline);
}

/**
 * Whether a piece of furniture at its spot (drawing units) would go into a
 * wall. Pass `walls` from `floorWalls` to check many spots on one plan.
 */
export function hitsWall(
  doc: Doc,
  f: Pick<Furniture, "type" | "turnDeg" | "x" | "y" | "w" | "d">,
  walls: Vec[][] = floorWalls(doc),
) {
  const at = toFloor(doc, f);
  if (!at) return false;
  const corners = outline(f).map((c) => ({ x: at.x + c.x, y: at.y + c.y }));
  return walls.some((wall) => overlaps(corners, wall));
}

/** Angles a piece is tried at to see if it has room to turn where it stands. */
const SWING = [0, 30, 60, 90, 120, 150];

/**
 * The nearest spot to `start` (drawing units) where a piece fits without
 * going into a wall, and where `ok` says it may go (like "in this room"),
 * searched outward in 10 cm steps. Null if there's nowhere.
 */
export function freeSpot(
  doc: Doc,
  type: FurnitureType,
  start: Vec,
  ok: (at: Vec) => boolean = () => true,
  {
    turns = [0, 90],
    maxM = 3,
    roomy = false,
    size,
  }: {
    /** A resized piece's width and depth, metres. */
    size?: Pick<Furniture, "w" | "d">;
    /** Angles to try at each spot, in order. */
    turns?: number[];
    /** How far from `start` to look, metres. */
    maxM?: number;
    /** Only spots where it could also turn round without hitting a wall. */
    roomy?: boolean;
  } = {},
): { x: number; y: number; turnDeg: number } | null {
  const m = doc.scale?.metresPerUnit;
  if (!m) return null;
  const walls = floorWalls(doc);
  const step = 0.1 / m;
  const fits = (at: Vec, turnDeg: number) =>
    (roomy ? SWING : [0]).every(
      (d) =>
        !hitsWall(
          doc,
          { type, ...size, turnDeg: (turnDeg + d) % 360, ...at },
          walls,
        ),
    );
  for (let ring = 0; ring <= Math.round(maxM / 0.1); ring++) {
    // The cells of this ring, nearest the start first.
    const spots: Vec[] = [];
    for (let i = -ring; i <= ring; i++) {
      for (let j = -ring; j <= ring; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
        spots.push({ x: start.x + i * step, y: start.y + j * step });
      }
    }
    spots.sort(
      (a, b) =>
        Math.hypot(a.x - start.x, a.y - start.y) -
        Math.hypot(b.x - start.x, b.y - start.y),
    );
    for (const at of spots) {
      if (!ok(at)) continue;
      for (const turnDeg of turns) {
        if (fits(at, turnDeg)) return { ...at, turnDeg };
      }
    }
  }
  return null;
}

/**
 * Where a new piece goes: near `start`, with room to turn round if there's
 * such a spot, otherwise just clear of the walls.
 */
export function placeSpot(
  doc: Doc,
  type: FurnitureType,
  start: Vec,
  ok: (at: Vec) => boolean = () => true,
) {
  return (
    freeSpot(doc, type, start, ok, { roomy: true }) ??
    freeSpot(doc, type, start, ok)
  );
}

/** How far a piece may be nudged off a wall so a turn or new size fits, metres. */
const NUDGE_M = 1;

/**
 * Where a piece fits once turned or resized (`f` as it would be): where it
 * stands, or nudged up to a metre off the wall it would go into. Null if it
 * doesn't fit there.
 */
export function fitSpot(
  doc: Doc,
  f: Pick<Furniture, "type" | "turnDeg" | "x" | "y" | "w" | "d">,
  ok: (at: Vec) => boolean = () => true,
  /** How far it may be nudged, metres. */
  maxM = NUDGE_M,
): Vec | null {
  if (!hitsWall(doc, f) && ok(f)) return { x: f.x, y: f.y };
  const spot = freeSpot(doc, f.type, f, ok, {
    turns: [f.turnDeg],
    maxM,
    size: f,
  });
  return spot && { x: spot.x, y: spot.y };
}
