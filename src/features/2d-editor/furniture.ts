import type { Grid } from "./airflow";
import { seeThrough } from "./isovist";

/**
 * Real furniture, placed on the plan to prove a space works: "fits a queen
 * bed and a wardrobe", drawn where it would go. Each piece is a box with a
 * clear zone in front of it (to get into bed, open the wardrobe, pull out
 * the chair). Pieces sit with their back against a wall or the edge of
 * the space, never on a walking route or in front of a door or window.
 */

export type PieceId =
  | "single-bed"
  | "super-single"
  | "queen-bed"
  | "cot"
  | "wardrobe"
  | "desk"
  | "nursing-chair"
  | "shelf"
  | "play-mat"
  | "toy-shelf"
  | "yoga-mat"
  | "bench"
  | "armchair"
  | "weights-rack";

export interface Piece {
  /** A `PieceId` for the planning pieces; other sets (the 3D furniture) use their own. */
  id: string;
  label: string;
  /** Width along its back (the wall it stands against) and depth out from it, m. */
  width: number;
  depth: number;
  /** Clear floor in front of it, m. */
  front: number;
  /** Must stand against a solid wall (a bed's head), not just the edge of an open space. */
  wall?: boolean;
  /** Low enough to stand under a window (a counter, a desk): glass behind counts as wall. */
  low?: boolean;
}

/** Typical sizes in Singapore homes. */
export const PIECES: Record<PieceId, Piece> = {
  "single-bed": {
    id: "single-bed",
    label: "Single bed",
    width: 0.95,
    depth: 1.95,
    front: 0.5,
    wall: true,
  },
  "super-single": {
    id: "super-single",
    label: "Super single bed",
    width: 1.1,
    depth: 1.95,
    front: 0.5,
    wall: true,
  },
  "queen-bed": {
    id: "queen-bed",
    label: "Queen bed",
    width: 1.55,
    depth: 1.95,
    front: 0.5,
    wall: true,
  },
  cot: {
    id: "cot",
    label: "Cot",
    width: 1.3,
    depth: 0.7,
    front: 0.5,
    wall: true,
  },
  wardrobe: {
    id: "wardrobe",
    label: "Wardrobe",
    width: 1.2,
    depth: 0.6,
    front: 0.7,
    wall: true,
  },
  desk: {
    id: "desk",
    label: "Desk and chair",
    width: 1.2,
    depth: 0.6,
    front: 0.7,
  },
  "nursing-chair": {
    id: "nursing-chair",
    label: "Nursing chair",
    width: 0.7,
    depth: 0.7,
    front: 0.3,
  },
  shelf: {
    id: "shelf",
    label: "Shelf",
    width: 0.8,
    depth: 0.3,
    front: 0.5,
    wall: true,
  },
  "play-mat": {
    id: "play-mat",
    label: "Play mat",
    width: 1.5,
    depth: 1.5,
    front: 0.3,
  },
  "toy-shelf": {
    id: "toy-shelf",
    label: "Toy shelf",
    width: 0.9,
    depth: 0.35,
    front: 0.5,
  },
  "yoga-mat": {
    id: "yoga-mat",
    label: "Yoga mat",
    width: 0.7,
    depth: 1.8,
    front: 0.4,
  },
  bench: {
    id: "bench",
    label: "Workout bench",
    width: 0.5,
    depth: 1.2,
    front: 0.6,
  },
  armchair: {
    id: "armchair",
    label: "Armchair",
    width: 0.8,
    depth: 0.8,
    front: 0.4,
  },
  "weights-rack": {
    id: "weights-rack",
    label: "Weights rack",
    width: 1,
    depth: 0.45,
    front: 0.6,
    wall: true,
  },
};

/** A piece where it goes: its box's corners, floor coordinates (m), and where its front faces. */
export interface Placed {
  piece: Piece;
  /** Box corners, in order around it. */
  corners: { x: number; z: number }[];
  /** Which way its front faces: the step away from the wall at its back. */
  facing: readonly [number, number];
}

/** The four ways a piece can face, as the step away from its back wall. */
const FACINGS = [
  [0, 1],
  [0, -1],
  [1, 0],
  [-1, 0],
] as const;

/**
 * Whether the box of cells `i0`..`i0 + w`, `j0`..`j0 + h` stands just off a
 * cell of `occ`: 1 to `gap` - 1 cells of floor between them, too narrow to
 * walk through and too wide to touch. Floor up to a wall doesn't count.
 */
export function sliver(
  g: Grid,
  space: Uint8Array,
  occ: Uint8Array,
  i0: number,
  j0: number,
  w: number,
  h: number,
  gap: number,
): boolean {
  const lane = (i: number, j: number, di: number, dj: number) => {
    for (let s = 1; s <= gap; s++) {
      const ii = i + di * s;
      const jj = j + dj * s;
      if (ii < 0 || jj < 0 || ii >= g.nx || jj >= g.nz) return false;
      const k = jj * g.nx + ii;
      if (!space[k]) return false;
      if (occ[k]) return s > 1;
    }
    return false;
  };
  for (let i = i0; i < i0 + w; i++) {
    if (lane(i, j0, 0, -1) || lane(i, j0 + h - 1, 0, 1)) return true;
  }
  for (let j = j0; j < j0 + h; j++) {
    if (lane(i0, j, -1, 0) || lane(i0 + w - 1, j, 1, 0)) return true;
  }
  return false;
}

/** Spots `fit` tries for each piece, and how many pieces it may put down in all. */
const SPOTS = 4;
const SEARCH_BUDGET = 300;

/**
 * Place a set of furniture in a space: the biggest pieces first, each
 * where it touches the most wall (snug in a corner), with its box and its
 * clear zone inside the space, its box clear of every other piece's box
 * and clear zone, and none of it on `blocked` floor (walking routes, in
 * front of doors and windows). Null when the set doesn't fit. With `apart`,
 * each piece touches the others (and the cells `from`) or leaves at least
 * `m` metres of floor between, and touching another piece counts like
 * touching a wall (so pieces form runs). A clear zone may reach past the
 * space onto `spill`: open floor next door, as a bed's foot may.
 * When the snuggest spots leave no room for a later piece, it tries other
 * spots for the earlier ones; `accept` can turn down a whole arrangement
 * (one that blocks the way through, say) to keep it looking.
 */
export function fit(
  g: Grid,
  space: Uint8Array,
  set: readonly (PieceId | Piece)[],
  blocked: Uint8Array | null = null,
  apart: { m: number; from?: Uint8Array; spill?: Uint8Array } | null = null,
  accept?: (placed: Placed[]) => boolean,
): Placed[] | null {
  const taken = new Uint8Array(g.n); // boxes
  // Boxes, with `apart.from`: what a piece keeps clear of, by `gap` cells.
  const near = apart?.from ? apart.from.slice() : new Uint8Array(g.n);
  const gap = apart ? Math.round(apart.m / g.cell) : 0;
  /** Wall, or with `apart` another piece, beside a box. */
  const beside = (k: number) => !space[k] || (gap > 0 && near[k] === 1);
  const zones = new Uint8Array(g.n); // clear zones
  const placed: Placed[] = [];
  // Up, so the piece always fits inside its box.
  const cells = (m: number) => Math.max(1, Math.ceil(m / g.cell - 1e-6));
  const inside = (i: number, j: number) =>
    i >= 0 && j >= 0 && i < g.nx && j < g.nz;
  const order = set
    .map((p) => (typeof p === "string" ? PIECES[p] : p))
    .sort((a, b) => b.width * b.depth - a.width * a.depth);
  type Spot = {
    score: number;
    box: number[];
    zone: number[];
    i0: number;
    j0: number;
    w: number;
    h: number;
    facing: readonly [number, number];
  };
  /** Where a piece can go now, snuggest first: a few that don't overlap. */
  const spotsFor = (piece: Piece): Spot[] => {
    const found: Spot[] = [];
    for (const [fi, fj] of FACINGS) {
      // Box size in cells, as laid on the grid for this facing.
      const along = cells(piece.width);
      const out = cells(piece.depth);
      const ahead = cells(piece.front);
      const w = fi === 0 ? along : out;
      const h = fi === 0 ? out : along;
      for (let j0 = 0; j0 + h <= g.nz; j0++) {
        for (let i0 = 0; i0 + w <= g.nx; i0++) {
          const box: number[] = [];
          let ok = true;
          for (let j = j0; j < j0 + h && ok; j++) {
            for (let i = i0; i < i0 + w; i++) {
              const k = j * g.nx + i;
              if (!space[k] || taken[k] || zones[k] || blocked?.[k]) {
                ok = false;
                break;
              }
              box.push(k);
            }
          }
          if (!ok) continue;
          // The back: the row or column just behind the box must be wall
          // (or, for a free-standing piece, the space's edge).
          let back = 0;
          let solid = 0;
          // A tall piece mustn't stand across a window or door, even in part.
          let blocksOpening = false;
          for (let s = 0; s < (fi === 0 ? w : h); s++) {
            const i = fi === 0 ? i0 + s : fi > 0 ? i0 - 1 : i0 + w;
            const j = fi === 0 ? (fj > 0 ? j0 - 1 : j0 + h) : j0 + s;
            if (!inside(i, j)) continue;
            const k = j * g.nx + i;
            if (!seeThrough(g, k) || (piece.low && g.gate[k] >= 0)) solid++;
            if (!piece.low && g.gate[k] >= 0) blocksOpening = true;
            if (!space[k]) back++;
          }
          const length = fi === 0 ? w : h;
          if (
            piece.wall
              ? solid < 0.8 * length || blocksOpening
              : back < 0.8 * length
          ) {
            continue;
          }
          // The clear zone in front: inside the space, off other boxes.
          const zone: number[] = [];
          for (let s = 1; s <= ahead && ok; s++) {
            for (let t = 0; t < length; t++) {
              const i = fi === 0 ? i0 + t : fi > 0 ? i0 + w - 1 + s : i0 - s;
              const j = fi === 0 ? (fj > 0 ? j0 + h - 1 + s : j0 - s) : j0 + t;
              if (!inside(i, j)) {
                ok = false;
                break;
              }
              const k = j * g.nx + i;
              const floor = space[k] || apart?.spill?.[k];
              if (!floor || taken[k] || !seeThrough(g, k)) {
                ok = false;
                break;
              }
              zone.push(k);
            }
          }
          if (!ok) continue;
          if (gap && sliver(g, space, near, i0, j0, w, h, gap)) continue;
          // Snug: count wall touching its sides too, so corners win.
          let snug = solid;
          for (let j = j0; j < j0 + h; j++) {
            for (const i of [i0 - 1, i0 + w]) {
              if (inside(i, j) && beside(j * g.nx + i)) snug++;
            }
          }
          for (let i = i0; i < i0 + w; i++) {
            for (const j of [j0 - 1, j0 + h]) {
              if (inside(i, j) && beside(j * g.nx + i)) snug++;
            }
          }
          found.push({
            score: snug,
            box,
            zone,
            i0,
            j0,
            w,
            h,
            facing: [fi, fj],
          });
        }
      }
    }
    // Stable: among equally snug spots the first found stays first.
    found.sort((a, b) => b.score - a.score);
    const kept: Spot[] = [];
    const used = new Set<number>();
    for (const spot of found) {
      if (kept.length === SPOTS) break;
      if (spot.box.some((k) => used.has(k))) continue;
      kept.push(spot);
      for (const k of spot.box) used.add(k);
    }
    return kept;
  };
  // shortcut: a fixed budget of pieces put down; raise it, or prune, if big
  // rooms still miss pieces that would fit another way.
  let budget = SEARCH_BUDGET;
  /** Puts down pieces `n` on, trying each one's spots in turn. */
  const placeFrom = (n: number): boolean => {
    if (n === order.length) return !accept || accept([...placed]);
    const piece = order[n];
    for (const best of spotsFor(piece)) {
      if (budget-- <= 0) return false;
      const saved = [taken.slice(), near.slice(), zones.slice()];
      for (const k of best.box) taken[k] = near[k] = 1;
      for (const k of best.zone) zones[k] = 1;
      const x0 = g.minX + best.i0 * g.cell;
      const z0 = g.minZ + best.j0 * g.cell;
      const x1 = x0 + best.w * g.cell;
      const z1 = z0 + best.h * g.cell;
      placed.push({
        piece,
        facing: best.facing,
        corners: [
          { x: x0, z: z0 },
          { x: x1, z: z0 },
          { x: x1, z: z1 },
          { x: x0, z: z1 },
        ],
      });
      if (placeFrom(n + 1)) return true;
      placed.pop();
      taken.set(saved[0]);
      near.set(saved[1]);
      zones.set(saved[2]);
    }
    return false;
  };
  return placeFrom(0) ? placed : null;
}
