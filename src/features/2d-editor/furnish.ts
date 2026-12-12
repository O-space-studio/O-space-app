import type { Furniture, FurnitureType } from "@/lib/schema";
import type { Grid } from "./airflow";
import { doorApproaches } from "./analysis";
import { circulation, keepClear, type Circulation } from "./circulation";
import { fit, sliver, type Piece, type Placed } from "./furniture";
import { FURNITURE, footprint, sizeOf } from "./furniture3d";
import { doorSwing, insideSwing } from "./geometry";
import { seeThrough } from "./isovist";
import type { Rooms } from "./rooms";
import type { RoomInfo } from "./roomTypes";
import { newFurnitureId } from "./state";
import type { Doc } from "./types";
import { fromFloor, toFloor } from "./walls3d";

/**
 * Place the furniture a style adds: each room's chosen pieces go against
 * walls with `fit`, off walking routes and doorways and clear of the user's
 * own pieces. The coffee table and rug go in front of the sofa, and bedside
 * tables in a pair at the head of the bed, whether those are new or the user's.
 */

/** The analysis rooms walking routes are worked out on (from `describeFound`). */
type AnalysisRooms = Parameters<typeof circulation>[2];

/** Pieces placed relative to another piece, not by `fit`. */
type Companion = "coffee-table" | "rug" | "bedside-table" | "stove";
const COMPANIONS: readonly FurnitureType[] = [
  "coffee-table",
  "rug",
  "bedside-table",
  "stove",
];
type Fitted = Exclude<FurnitureType, Companion>;
const isFitted = (t: FurnitureType): t is Fitted => !COMPANIONS.includes(t);

/**
 * Pieces low enough to stand under a window (sill 0.9 m), as counters and
 * desks often do. Not the dresser (mirror), TV console (TV) or filing
 * cabinet (1 m): they'd cover the glass.
 */
const LOW: readonly FurnitureType[] = [
  "kitchen-counter",
  "sideboard",
  "desk",
  "toilet",
  "bathtub",
  "double-bed",
  "single-bed",
  "kids-bed",
];

/** A piece as `fit` sees it, with the width of the furniture itself. */
interface Option extends Piece {
  /** Less than `width` when room is left beside it for a companion. */
  w: number;
  /** A kitchen counter run with the fridge at one end. */
  fridge?: true;
}

/** A 3D piece as `fit` sees it: its footprint and the clear floor in front. */
const piece = (type: Fitted, front: number, wall: boolean): Option => ({
  id: type,
  label: FURNITURE[type].name,
  width: FURNITURE[type].w,
  depth: FURNITURE[type].d,
  w: FURNITURE[type].w,
  front,
  wall,
  low: LOW.includes(type),
});

/** The sofa keeps room in front for the coffee table, the rug and a way past. */
const PIECE_FOR: Record<Fitted, Option> = {
  sofa: piece("sofa", 1.6, false),
  armchair: piece("armchair", 0.6, false),
  "tv-console": piece("tv-console", 1.2, true),
  sideboard: piece("sideboard", 0.7, true),
  "floor-lamp": piece("floor-lamp", 0, false),
  bookshelf: piece("bookshelf", 0.6, true),
  plant: piece("plant", 0, false),
  "dining-table": piece("dining-table", 0.3, false),
  "bar-stools": piece("bar-stools", 0.5, false),
  "double-bed": piece("double-bed", 0.6, true),
  "single-bed": piece("single-bed", 0.6, true),
  "kids-bed": piece("kids-bed", 0.6, true),
  wardrobe: piece("wardrobe", 0.7, true),
  dresser: piece("dresser", 0.7, true),
  desk: piece("desk", 0.8, true),
  "filing-cabinet": piece("filing-cabinet", 0.6, true),
  toilet: piece("toilet", 0.6, true),
  vanity: piece("vanity", 0.7, true),
  shower: piece("shower", 0.6, true),
  bathtub: piece("bathtub", 0.6, true),
  "kitchen-counter": piece("kitchen-counter", 1.0, true),
  fridge: piece("fridge", 0.8, true),
};

/** The clear floor Ideas keeps in front of a piece, m: none for a rug or bedside table. */
export const clearFront = (t: FurnitureType) =>
  t in PIECE_FOR ? PIECE_FOR[t as Fitted].front : 0;

const BEDS = ["double-bed", "single-bed", "kids-bed"] as const;
type Bed = (typeof BEDS)[number];
const isBed = (t: FurnitureType): t is Bed =>
  (BEDS as readonly string[]).includes(t);

/** Room either side of a bed for its bedside tables (they stand 5 cm off it). */
const TABLE_ROOM = FURNITURE["bedside-table"].w + 0.05;

/** A kitchen counter's stove stands at one end (the +x end). */
const STOVE_W = FURNITURE.stove.w;
const FRIDGE = FURNITURE.fridge;
const COUNTER_D = FURNITURE["kitchen-counter"].d;

/** Smaller sizes (w × d, m) for rooms the usual one doesn't fit, largest first. */
const SMALLER: Partial<Record<FurnitureType, [number, number][]>> = {
  sofa: [
    [1.8, 0.85],
    [1.4, 0.8],
  ],
  "dining-table": [
    [1.2, 1.5],
    [0.8, 1.2],
  ],
  "double-bed": [
    [1.5, 1.9],
    [1.35, 1.9],
  ],
  wardrobe: [
    [1.2, 0.6],
    [0.9, 0.6],
  ],
  // 0.8 m square: the smallest usual shower tray.
  shower: [[0.8, 0.8]],
  vanity: [
    [0.6, 0.45],
    [0.45, 0.35],
  ],
  "tv-console": [
    [1.2, 0.4],
    [0.9, 0.35],
  ],
  "kitchen-counter": [
    [1.4, 0.6],
    [1.0, 0.6],
  ],
  rug: [
    [2.0, 1.2],
    [1.4, 0.9],
  ],
};

/** The sizes to try for a type, its usual one first. */
const sizes = (t: FurnitureType): [number, number][] => [
  [FURNITURE[t].w, FURNITURE[t].d],
  ...(SMALLER[t] ?? []),
];

/** Less clear floor in front, only for a piece that fails with the usual. */
const COMPACT_FRONT: Partial<Record<Fitted, number>> = {
  sofa: 0.8,
  "kitchen-counter": 0.8,
  fridge: 0.6,
  vanity: 0.5,
};

/** Clear floor in front of a bathroom's door, m: enough to step in. */
const BATH_APPROACH_M = 0.6;

/** How many sizes down earlier pieces may go to make room for a later one. */
const MAX_SHRINK = 3;

/** A type's choices in order: usual, less floor in front, then smaller. */
function options(t: Fitted): Option[] {
  const usual = PIECE_FOR[t];
  const front = COMPACT_FRONT[t] ?? usual.front;
  return [
    usual,
    ...(front < usual.front ? [{ ...usual, front }] : []),
    ...(SMALLER[t] ?? []).map(([w, depth]) => ({
      ...usual,
      width: w,
      w,
      depth,
      front,
    })),
  ];
}

/** Clockwise turn (seen from above) that points a model's front (+z) along `facing`. */
export function turnFor([fx, fz]: readonly [number, number]): number {
  if (fz > 0) return 0;
  if (fx < 0) return 90;
  if (fz < 0) return 180;
  return 270;
}

/**
 * A point in a piece's own frame (x across, z out of its front) on the floor,
 * for a piece centred at `at` and turned `turnDeg` (see `footprint`).
 */
export function local(
  at: { x: number; y: number },
  turnDeg: number,
  x: number,
  z: number,
) {
  const t = (turnDeg * Math.PI) / 180;
  return {
    x: at.x + x * Math.cos(t) - z * Math.sin(t),
    y: at.y + x * Math.sin(t) + z * Math.cos(t),
  };
}

/** Floor between two pieces that don't touch, m: enough to walk through. */
const APART_M = 0.6;

/** Half the width of floor left to walk past furniture, m (about 0.7 m across). */
const PASS_HALF_M = 0.35;

/**
 * Where the walking routes through a room (its floor `space`) enter and
 * leave it. The route to the room's own middle (`own`, in the routes' room
 * numbering) doesn't count: furniture fills rooms.
 */
function routeEnds(circ: Circulation, space: Uint8Array, own: number) {
  const ends = new Set<number>();
  for (const route of circ.routes) {
    if ("room" in route.to && route.to.room === own) continue;
    const cells = route.cells;
    cells.forEach((k, n) => {
      if (!space[k]) return;
      const before = n > 0 ? cells[n - 1] : -1;
      const after = n < cells.length - 1 ? cells[n + 1] : -1;
      if (before < 0 || !space[before] || after < 0 || !space[after])
        ends.add(k);
    });
  }
  return [...ends];
}

/**
 * Whether people can still walk between all of `ends` across the room, past
 * the cells in `occ`, on floor about 0.7 m wide. Near a route's end (a
 * doorway) and in front of doors (`keep`), any open floor will do. Each of
 * `fronts` (the floor before a piece) must have a cell within reach of it.
 */
export function passable(
  g: Grid,
  space: Uint8Array,
  occ: Uint8Array,
  ends: readonly number[],
  keep: Uint8Array,
  fronts: readonly (readonly number[])[] = [],
): boolean {
  if (!ends.length || (ends.length < 2 && !fronts.length)) return true;
  const open = (k: number) => space[k] === 1 && occ[k] === 0;
  const around = (k: number) => {
    const i = k % g.nx;
    const j = (k - i) / g.nx;
    const out: number[] = [];
    if (i > 0) out.push(k - 1);
    if (i < g.nx - 1) out.push(k + 1);
    if (j > 0) out.push(k - g.nx);
    if (j < g.nz - 1) out.push(k + g.nx);
    return out;
  };
  /** Steps out from `from` over cells that pass `ok`, up to `limit`. */
  const spread = (
    from: readonly number[],
    ok: (k: number) => boolean,
    limit = Infinity,
  ) => {
    const d = new Int32Array(g.n).fill(-1);
    const queue = [...from];
    for (const k of from) d[k] = 0;
    for (let h = 0; h < queue.length; h++) {
      const k = queue[h];
      if (d[k] >= limit) continue;
      for (const m of around(k)) {
        if (d[m] < 0 && ok(m)) {
          d[m] = d[k] + 1;
          queue.push(m);
        }
      }
    }
    return d;
  };
  for (const k of ends) if (!open(k)) return false;
  // Steps to the nearest wall or piece.
  const blocked: number[] = [];
  for (let k = 0; k < g.n; k++) if (!open(k)) blocked.push(k);
  const wide = spread(blocked, () => true);
  const need = Math.ceil(PASS_HALF_M / g.cell);
  // Close to an end the floor may be as narrow as the doorway.
  const near = spread(ends, open, 2 * need);
  const walk = (k: number) =>
    open(k) && (wide[k] >= need || keep[k] === 1 || near[k] >= 0);
  const reached = spread([ends[0]], walk);
  const used = [...reached.keys()].filter((k) => reached[k] >= 0);
  const arm = spread(used, open, need);
  return (
    ends.every((k) => reached[k] >= 0) &&
    fronts.every((front) => front.some((k) => arm[k] >= 0))
  );
}

/** The floor just before a piece `w` by `d` m at `at`, as cells. */
function frontOf(
  g: Grid,
  at: { x: number; y: number },
  turnDeg: number,
  w: number,
  d: number,
) {
  const cells: number[] = [];
  for (let x = -w / 2 + g.cell / 2; x < w / 2; x += g.cell) {
    const p = local(at, turnDeg, x, d / 2 + g.cell / 2);
    const k = g.at(p.x, p.y);
    if (k >= 0) cells.push(k);
  }
  return cells;
}

/** The clear floor `fit` kept in front of a placed piece, as cells. */
function zoneCells(g: Grid, p: Placed): number[] {
  const xs = p.corners.map((c) => c.x);
  const zs = p.corners.map((c) => c.z);
  const i0 = Math.round((Math.min(...xs) - g.minX) / g.cell);
  const i1 = Math.round((Math.max(...xs) - g.minX) / g.cell);
  const j0 = Math.round((Math.min(...zs) - g.minZ) / g.cell);
  const j1 = Math.round((Math.max(...zs) - g.minZ) / g.cell);
  const ahead = Math.round(p.piece.front / g.cell);
  const [fi, fj] = p.facing;
  const [a0, a1, b0, b1] =
    fi === 0
      ? [i0, i1, fj > 0 ? j1 : j0 - ahead, fj > 0 ? j1 + ahead : j0]
      : [fi > 0 ? i1 : i0 - ahead, fi > 0 ? i1 + ahead : i0, j0, j1];
  const cells: number[] = [];
  for (let j = Math.max(b0, 0); j < Math.min(b1, g.nz); j++) {
    for (let i = Math.max(a0, 0); i < Math.min(a1, g.nx); i++) {
      cells.push(j * g.nx + i);
    }
  }
  return cells;
}

/** The middle of a placed box, floor coordinates. */
const middle = (p: Placed) => ({
  x: p.corners.reduce((s, c) => s + c.x, 0) / p.corners.length,
  y: p.corners.reduce((s, c) => s + c.z, 0) / p.corners.length,
});

/** The cells of a placed box (it lies on cell lines). */
function boxCells(g: Grid, p: Placed): number[] {
  const xs = p.corners.map((c) => c.x);
  const zs = p.corners.map((c) => c.z);
  const e = 1e-6;
  const i0 = Math.floor((Math.min(...xs) + e - g.minX) / g.cell);
  const i1 = Math.ceil((Math.max(...xs) - e - g.minX) / g.cell);
  const j0 = Math.floor((Math.min(...zs) + e - g.minZ) / g.cell);
  const j1 = Math.ceil((Math.max(...zs) - e - g.minZ) / g.cell);
  const cells: number[] = [];
  for (let j = Math.max(j0, 0); j < Math.min(j1, g.nz); j++) {
    for (let i = Math.max(i0, 0); i < Math.min(i1, g.nx); i++) {
      cells.push(j * g.nx + i);
    }
  }
  return cells;
}

/** Cells under a piece's footprint (its bounding box); -1 for any off the grid. */
function cellsUnder(
  g: Grid,
  type: FurnitureType,
  turnDeg: number,
  at: { x: number; y: number },
  size: { w?: number; d?: number } = {},
): number[] {
  const corners = footprint({ type, turnDeg, ...size });
  const xs = corners.map((c) => at.x + c.x);
  const zs = corners.map((c) => at.y + c.y);
  const cells: number[] = [];
  // A hair inside, so a box exactly on cell lines doesn't spill into the next.
  const e = 1e-6;
  const i0 = Math.floor((Math.min(...xs) + e - g.minX) / g.cell);
  const i1 = Math.ceil((Math.max(...xs) - e - g.minX) / g.cell);
  const j0 = Math.floor((Math.min(...zs) + e - g.minZ) / g.cell);
  const j1 = Math.ceil((Math.max(...zs) - e - g.minZ) / g.cell);
  for (let j = j0; j < j1; j++) {
    for (let i = i0; i < i1; i++) {
      if (i >= 0 && j >= 0 && i < g.nx && j < g.nz) cells.push(j * g.nx + i);
      else cells.push(-1);
    }
  }
  return cells;
}

/** A piece to place: which of the 3D view's rooms, what, and its colour. */
export interface Wanted {
  /** Index into `found.rooms`. */
  room: number;
  type: FurnitureType;
  color: string;
}

export interface Furnished {
  /** New pieces, placed and coloured. */
  added: Furniture[];
  /** Rooms where something chosen didn't fit: room name and the pieces. */
  tight: { room: string; pieces: string[] }[];
}

/**
 * Place the wanted pieces in the 3D view's rooms. `found` and `of` are the
 * view's rooms and what each is for; `analysis` gives the walking routes.
 * Each room's wanted pieces come most important first.
 */
export function furnish(
  doc: Doc,
  found: Rooms | null,
  of: readonly (RoomInfo | null)[],
  analysis: AnalysisRooms | null,
  wanted: readonly Wanted[],
): Furnished {
  const result: Furnished = { added: [], tight: [] };
  if (!found || !doc.scale || wanted.length === 0) return result;
  const g = found.grid;

  // The user's pieces stay clear, and so (per room, below) do the walking
  // routes and door approaches.
  const circ = analysis ? circulation(g, doc, analysis) : null;
  // The floor in front of every door, kept clear however tight the room:
  // `depth` out, and wherever the door swings.
  const swings = doc.openings
    .filter((o) => o.type === "door")
    .map((o) => doorSwing(doc, o));
  const doorClear = (depth?: number) => {
    const clear = new Uint8Array(g.n);
    for (const cells of doorApproaches(g, doc, depth).values()) {
      for (const k of cells) if (seeThrough(g, k)) clear[k] = 1;
    }
    // A door wider than the approach is deep swings out past it.
    for (let k = 0; k < g.n; k++) {
      const i = k % g.nx;
      const p = fromFloor(doc, {
        x: g.minX + (i + 0.5) * g.cell,
        y: g.minZ + ((k - i) / g.nx + 0.5) * g.cell,
      });
      if (p && seeThrough(g, k) && swings.some((s) => insideSwing(s, p))) {
        clear[k] = 1;
      }
    }
    return clear;
  };
  const roomyApproach = doorClear();
  // A bathroom is small and only stepped into, so the full 1 m in front of
  // its door would leave no wall for the shower.
  const bathApproach = doorClear(BATH_APPROACH_M);
  const doorways = [...doorApproaches(g, doc).values()];
  const taken = new Uint8Array(g.n);
  // Clear floor a room's pieces need in the room next door.
  const reserved = new Uint8Array(g.n);
  const mark = (
    type: FurnitureType,
    turnDeg: number,
    at: { x: number; y: number },
    size: { w?: number; d?: number } = {},
  ) => {
    if (type === "rug") return; // flat: other pieces stand on it
    for (const k of cellsUnder(g, type, turnDeg, at, size)) {
      if (k >= 0) taken[k] = 1;
    }
  };
  /** The user's pieces by room: a sofa or bed a companion can go with. */
  const theirs = found.rooms.map(
    () =>
      [] as {
        type: FurnitureType;
        at: { x: number; y: number };
        turnDeg: number;
        w: number;
        d: number;
      }[],
  );
  for (const f of doc.furniture ?? []) {
    const at = toFloor(doc, f);
    if (!at) continue;
    mark(f.type, f.turnDeg, at, f);
    const k = g.at(at.x, at.y);
    const room = k >= 0 ? found.label[k] : -1;
    if (room < 0) continue;
    theirs[room].push({ type: f.type, at, turnDeg: f.turnDeg, ...sizeOf(f) });
  }

  let next = doc;
  const add = (
    type: FurnitureType,
    at: { x: number; y: number },
    turnDeg: number,
    color: string,
    [w, d]: [number, number] = sizes(type)[0],
  ) => {
    const p = fromFloor(doc, at);
    if (!p) return;
    const f: Furniture = {
      id: newFurnitureId(next),
      type,
      x: p.x,
      y: p.y,
      turnDeg,
      color,
      // Only a size that isn't the type's usual one is stored.
      ...(w !== FURNITURE[type].w && { w }),
      ...(d !== FURNITURE[type].d && { d }),
    };
    next = { ...next, furniture: [...(next.furniture ?? []), f] };
    result.added.push(f);
    mark(type, turnDeg, at, { w, d });
  };

  found.rooms.forEach((room, r) => {
    const info = of[r];
    const mine = wanted.filter((w) => w.room === r);
    if (!info || mine.length === 0) return;
    const approach = info.type === "bathroom" ? bathApproach : roomyApproach;
    const space = new Uint8Array(g.n);
    for (const k of room.cells) space[k] = 1;
    // Routes through this room to others stay clear; its own way in is
    // already kept by `fit` (pieces stand against walls, fronts clear).
    let blocked = circ ? keepClear(g, circ, info.room) : new Uint8Array(g.n);
    for (let k = 0; k < g.n; k++) {
      blocked[k] |= taken[k] | approach[k] | reserved[k];
    }
    // Open floor next door a piece's clear zone may reach onto.
    const spill = new Uint8Array(g.n);
    for (let k = 0; k < g.n; k++) {
      if (found.label[k] >= 0 && !space[k] && !taken[k]) spill[k] = 1;
    }
    const missed: FurnitureType[] = [];

    // A TV goes on the wall facing the sofa, so it waits for the sofa.
    const tvFacing =
      mine.some((w) => w.type === "tv-console") &&
      (mine.some((w) => w.type === "sofa") ||
        theirs[r].some((a) => a.type === "sofa"));
    // The pieces that stand on their own, placed together by `fit`.
    const fitted = mine.flatMap((w) =>
      isFitted(w.type) && !(tvFacing && w.type === "tv-console")
        ? [w.type]
        : [],
    );
    // With bedside tables or a stove wanted, first try leaving room for
    // them beside the bed or counter.
    const pair = mine.some((w) => w.type === "bedside-table");
    const stove = mine.some((w) => w.type === "stove");
    const roomy = (o: Option): Option => {
      if (o.fridge) return o;
      const beside =
        pair && isBed(o.id as Fitted)
          ? 2 * TABLE_ROOM
          : stove && o.id === "kitchen-counter"
            ? STOVE_W
            : 0;
      return { ...o, width: o.w + beside };
    };
    // A bed gives up its bedside tables' room for a later piece; a counter
    // that has its stove's room keeps it.
    const narrowBed = (p: Option) =>
      isBed(p.id as Fitted) ? { ...p, width: p.w } : p;
    // Not everything fits off the walking routes. A route is drawn as one
    // 0.9 m line, often cutting across the room (from a kitchen's door to
    // the yard's, say), so a piece may also go where only the doorways are
    // kept clear, if the layout still leaves a way through.
    const through = circ ? routeEnds(circ, space, info.room) : [];
    const loose = approach.slice();
    for (let k = 0; k < g.n; k++) loose[k] |= taken[k] | reserved[k];
    // Every layout must let people walk between the room's doorways (where
    // routes cross, in an open room) and up to the front of each new piece.
    const ends = [...through];
    for (const cells of doorways) {
      const open = [...cells].filter((k) => space[k] && !taken[k]);
      if (open.length) ends.push(open[open.length >> 1]);
    }
    // Ways the user's own pieces already cut aren't ours to answer for.
    const linked = ends.filter((k) =>
      passable(g, space, taken, [ends[0], k], approach),
    );
    const fronts: number[][] = [];
    const walkable = (cells: number[], more: number[][]) => {
      const occ = taken.slice();
      for (const k of cells) occ[k] = 1;
      return passable(g, space, occ, linked, approach, [...fronts, ...more]);
    };
    // A front that opens onto the next room's floor is reached from there.
    const frontsOf = (got: Placed[]) =>
      got.flatMap((p) => {
        if (!p.piece.front) return [];
        const front = frontOf(
          g,
          middle(p),
          turnFor(p.facing),
          p.piece.width,
          p.piece.depth,
        ).filter((k) => space[k]);
        return front.length ? [front] : [];
      });
    const leavesWay = (got: Placed[]) =>
      walkable(
        got.flatMap((p) => boxCells(g, p)),
        frontsOf(got),
      );

    // Add one piece at a time, most important first, so one that doesn't
    // fit doesn't cost the room the pieces after it. `fit` moves the earlier
    // ones to make room for it, but never drops one.
    // A kitchen is one run along a wall: fridge, counter, then the stove
    // (NKBA, Neufert): no fridge stranded across the room.
    const run = fitted.includes("kitchen-counter") && fitted.includes("fridge");
    const choices = (type: Fitted): Option[] =>
      type === "kitchen-counter" && run
        ? [
            ...options(type).map((o) => ({
              ...o,
              width: FRIDGE.w + o.w + (stove ? STOVE_W : 0),
              // The fridge stands 0.1 m proud of the counters, as in most kitchens.
              low: false,
              fridge: true as const,
            })),
            ...options(type),
          ]
        : options(type);
    let chosen: Option[] = [];
    let placed: Placed[] = [];
    let onRoutes = false;
    for (const type of fitted) {
      if (type === "fridge" && chosen.some((o) => o.fridge)) continue;
      const modes: boolean[] = onRoutes
        ? [true]
        : circ
          ? [false, true]
          : [false];
      // The pieces already in, each `k` sizes down its choices (no smaller
      // than its smallest), so a later piece can take the room they give up.
      const shrunk = (k: number) =>
        chosen.map((o) => {
          if (!k || o.fridge) return o;
          const list = options(o.id as Fitted);
          const i = list.findIndex(
            (p) =>
              p.width === o.width && p.depth === o.depth && p.front === o.front,
          );
          return i < 0 ? o : list[Math.min(i + k, list.length - 1)];
        });
      const attempt = () => {
        for (let k = 0; k <= MAX_SHRINK; k++) {
          const before = shrunk(k);
          if (k && before.every((o, i) => o === chosen[i])) break;
          const found = tryWith(before);
          if (found) return found;
        }
        return null;
      };
      const tryWith = (before: Option[]) => {
        for (const option of choices(type)) {
          const plain = [...before, option];
          const sets = [
            [...before, roomy(option)],
            plain,
            plain.map(narrowBed),
          ];
          for (const isLoose of modes) {
            for (const set of sets) {
              const got = fit(
                g,
                space,
                set,
                isLoose ? loose : blocked,
                { m: APART_M, from: taken, spill },
                leavesWay,
              );
              if (got && leavesWay(got)) return { set, got, isLoose };
            }
          }
        }
        return null;
      };
      const next = attempt();
      if (!next) {
        missed.push(type);
        continue;
      }
      chosen = next.set;
      placed = next.got;
      onRoutes = next.isLoose;
    }
    if (onRoutes) blocked = loose;
    fronts.push(...frontsOf(placed));
    const colour = new Map(mine.map((w) => [w.type, w.color]));
    const anchors: ((typeof theirs)[number][number] & { zone?: number[] })[] = [
      ...theirs[r],
    ];
    // The floor in front of each new piece, for companions to keep off.
    const zoned = new Uint8Array(g.n);
    for (const p of placed) {
      const option = p.piece as Option;
      const type = option.id as Fitted;
      const at = middle(p);
      const turnDeg = turnFor(p.facing);
      // A counter placed with room for the stove sits at the other end.
      let spot =
        type === "kitchen-counter" && option.width > option.w
          ? local(at, turnDeg, -STOVE_W / 2, 0)
          : at;
      if (option.fridge) {
        // The fridge at the end nearer the way in, backs to the wall; the
        // counter beside it; the stove (a companion) takes the far end.
        const half = option.width / 2;
        const back = -option.depth / 2;
        const fridgeAt = (s: number) =>
          local(at, turnDeg, s * (half - FRIDGE.w / 2), back + FRIDGE.d / 2);
        const entry = (s: number) => {
          const f = fridgeAt(s);
          return Math.min(
            ...ends.map((k) => {
              const i = k % g.nx;
              const x = g.minX + (i + 0.5) * g.cell;
              const y = g.minZ + ((k - i) / g.nx + 0.5) * g.cell;
              return Math.hypot(x - f.x, y - f.y);
            }),
          );
        };
        const s = ends.length && entry(-1) < entry(1) ? -1 : 1;
        add(
          "fridge",
          fridgeAt(s),
          turnDeg,
          colour.get("fridge") ?? FURNITURE.fridge.color,
        );
        anchors.push({
          type: "fridge",
          at: fridgeAt(s),
          turnDeg,
          w: FRIDGE.w,
          d: FRIDGE.d,
        });
        spot = local(
          at,
          turnDeg,
          s * (half - FRIDGE.w - option.w / 2),
          back + COUNTER_D / 2,
        );
      }
      const size = {
        w: option.w,
        d: option.fridge ? COUNTER_D : option.depth,
      };
      add(type, spot, turnDeg, colour.get(type) ?? FURNITURE[type].color, [
        size.w,
        size.d,
      ]);
      const zone = zoneCells(g, p);
      for (const k of zone) {
        zoned[k] = 1;
        if (!space[k]) reserved[k] = 1;
      }
      anchors.push({ type, at: spot, turnDeg, ...size, zone });
    }

    // Companions, by the sofa or bed they go with.
    const free = (
      type: FurnitureType,
      turnDeg: number,
      at: { x: number; y: number },
      own = false,
      [w, d]: [number, number] = sizes(type)[0],
      /** The piece it goes with: it may stand close to it and in front. */
      by?: (typeof anchors)[number],
    ) => {
      const cells = cellsUnder(g, type, turnDeg, at, { w, d });
      if (!cells.every((k) => k >= 0 && space[k] && (own || !taken[k]))) {
        return false;
      }
      if (type !== "rug") {
        const mine = new Set(by?.zone);
        if (cells.some((k) => zoned[k] && !mine.has(k))) return false;
        // Touching the others or a walk away, like the pieces `fit` placed.
        const others = taken.slice();
        if (by) {
          for (const k of cellsUnder(g, by.type, by.turnDeg, by.at, by)) {
            if (k >= 0) others[k] = 0;
          }
        }
        const is = cells.map((k) => k % g.nx);
        const js = cells.map((k) => Math.floor(k / g.nx));
        const i0 = Math.min(...is);
        const j0 = Math.min(...js);
        const gap = Math.round(APART_M / g.cell);
        const [bw, bh] = [Math.max(...is) - i0 + 1, Math.max(...js) - j0 + 1];
        if (sliver(g, space, others, i0, j0, bw, bh, gap)) return false;
      }
      // Doors must open; a rug lies under them.
      if (type !== "rug" && cells.some((k) => approach[k])) return false;
      // A rug is flat: people walk on it.
      return type === "rug" || walkable(cells, []);
    };
    const sofa = anchors.find((a) => a.type === "sofa");
    const bed = anchors.find((a) => isBed(a.type));
    const counter = anchors.find((a) => a.type === "kitchen-counter");
    for (const w of mine.filter((w) => !isFitted(w.type))) {
      let ok = false;
      if (w.type === "coffee-table" && sofa) {
        const reach = sofa.d / 2 + 0.4 + FURNITURE["coffee-table"].d / 2;
        const at = local(sofa.at, sofa.turnDeg, 0, reach);
        if (free("coffee-table", sofa.turnDeg, at, false, undefined, sofa)) {
          add("coffee-table", at, sofa.turnDeg, w.color);
          ok = true;
        }
      } else if (w.type === "rug" && sofa) {
        // In front of the sofa, under the coffee table. It's wider than the
        // sofa, so in a corner it slides sideways until it's clear of walls.
        const reach = sofa.d / 2 + 0.4 + FURNITURE["coffee-table"].d / 2;
        for (const size of sizes("rug")) {
          const at = [0, 0.2, -0.2, 0.4, -0.4]
            .map((s) => local(sofa.at, sofa.turnDeg, s, reach))
            .find((p) => free("rug", sofa.turnDeg, p, true, size));
          if (!at) continue;
          add("rug", at, sofa.turnDeg, w.color, size);
          ok = true;
          break;
        }
      } else if (w.type === "bedside-table" && bed) {
        // A pair, one each side of the head of the bed.
        const t = FURNITURE["bedside-table"];
        const z = -bed.d / 2 + t.d / 2 + 0.02;
        for (const side of [-1, 1]) {
          const at = local(
            bed.at,
            bed.turnDeg,
            side * (bed.w / 2 + 0.05 + t.w / 2),
            z,
          );
          if (free("bedside-table", bed.turnDeg, at, false, undefined, bed)) {
            add("bedside-table", at, bed.turnDeg, w.color);
            ok = true;
          }
        }
      } else if (w.type === "stove" && counter) {
        // In line at an end of the counter, backs to the same wall.
        const st = FURNITURE.stove;
        const z = -counter.d / 2 + st.d / 2;
        const at = [1, -1]
          .map((side) =>
            local(
              counter.at,
              counter.turnDeg,
              side * (counter.w / 2 + st.w / 2),
              z,
            ),
          )
          .find((p) =>
            free("stove", counter.turnDeg, p, false, undefined, counter),
          );
        if (at) {
          add("stove", at, counter.turnDeg, w.color);
          ok = true;
        }
      }
      if (!ok) missed.push(w.type);
    }
    // The TV: on the wall straight across from the sofa, facing it; failing
    // that, against any wall like the rest.
    const tv = mine.find((w) => w.type === "tv-console");
    if (tvFacing && tv) {
      const turn = sofa ? (sofa.turnDeg + 180) % 360 : 0;
      const tvBlocked = new Uint8Array(g.n);
      for (let k = 0; k < g.n; k++) tvBlocked[k] = blocked[k] | taken[k];
      const across = () => {
        for (const size of sofa ? sizes("tv-console") : []) {
          const at = Array.from({ length: 33 }, (_, n) => 1.8 + n * 0.1)
            .map((reach) => local(sofa!.at, sofa!.turnDeg, 0, reach))
            .find((at) => {
              if (!free("tv-console", turn, at, false, size)) return false;
              // Its back is to a wall: just behind it is out of the room.
              const back = local(at, turn, 0, -(size[1] / 2 + 0.15));
              const k = g.at(back.x, back.y);
              return k < 0 || !space[k];
            });
          if (at) return { at, turn, size };
        }
        return null;
      };
      const anyWall = () => {
        for (const option of options("tv-console")) {
          const got = fit(g, space, [option], tvBlocked, {
            m: APART_M,
            from: taken,
            spill,
          });
          if (got?.[0] && leavesWay(got)) {
            const size: [number, number] = [option.w, option.depth];
            return { at: middle(got[0]), turn: turnFor(got[0].facing), size };
          }
        }
        return null;
      };
      const spot = across() ?? anyWall();
      if (spot) add("tv-console", spot.at, spot.turn, tv.color, spot.size);
      else missed.push("tv-console");
    }
    if (missed.length) {
      result.tight.push({
        room: info.name,
        pieces: missed.map((t) => FURNITURE[t].name.toLowerCase()),
      });
    }
  });
  return result;
}
