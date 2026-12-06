import { AXIS_EPS, type Vec } from "./geometry";

/**
 * Walls as right-angled outlines.
 *
 * Every wall runs north–south or east–west, so the material of the walls is a
 * set of rectangles. This file works with that material directly: the
 * outline around it (its corners and faces), the rectangles it splits into
 * (its pieces), and the edits made to it. Nothing here knows about nodes,
 * centrelines or thickness; `outlineDoc.ts` converts to and from those.
 *
 * Internally everything goes through a grid: the distinct x and y
 * coordinates of the rectangles cut the plane into cells, and a shape is the
 * set of cells it covers. Unions, outlines and decompositions are then just
 * cell bookkeeping, with no floating-point polygon clipping.
 */

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A corner of an outline. `reflex` corners are where two pieces of wall join. */
export interface Corner {
  p: Vec;
  reflex: boolean;
}

/**
 * A face: the straight edge between two neighbouring corners. `axis` is the
 * coordinate that is constant along it ("x" for a north–south face at
 * x = `at`), `from`/`to` its extent along the other coordinate, `out` the
 * direction it faces, away from the material.
 */
export interface Face {
  a: Vec;
  b: Vec;
  axis: "x" | "y";
  at: number;
  from: number;
  to: number;
  out: Vec;
}

/** One connected lump of wall material of one kind. */
export interface Shape {
  /** Which kind of wall: shapes of different groups never merge. */
  group: string;
  /** The rectangles it splits into. They don't overlap and cover it exactly. */
  pieces: Rect[];
  /** Closed rings: the outer boundary, then any holes (rooms it encloses). */
  rings: Vec[][];
  corners: Corner[];
  faces: Face[];
}

export const rectWidth = (r: Rect) => r.x1 - r.x0;
export const rectHeight = (r: Rect) => r.y1 - r.y0;

/** A rectangle from any two opposite corners. */
export function rectFrom(a: Vec, b: Vec): Rect {
  return {
    x0: Math.min(a.x, b.x),
    y0: Math.min(a.y, b.y),
    x1: Math.max(a.x, b.x),
    y1: Math.max(a.y, b.y),
  };
}

// --------------------------------------------------------------------- grid

/**
 * Sorted distinct values, with runs closer than `tol` merged into one. A
 * floor plan read from an image draws one wall face a fraction apart here
 * and there; this makes it one face. The merged value is the one most of
 * them already have, so most walls don't move at all; on a tie, the average.
 */
function cluster(values: number[], tol: number) {
  const sorted = [...values].sort((a, b) => a - b);
  const groups: number[][] = [];
  for (const v of sorted) {
    const last = groups[groups.length - 1];
    if (last && v - last[last.length - 1] <= tol) last.push(v);
    else groups.push([v]);
  }
  return groups.map((g) => {
    const counts = new Map<number, number>();
    for (const v of g) counts.set(v, (counts.get(v) ?? 0) + 1);
    const most = Math.max(...counts.values());
    const top = [...counts].filter(([, n]) => n === most).map(([v]) => v);
    return top.reduce((s, v) => s + v, 0) / top.length;
  });
}

/** Index of the value in `xs` nearest to `v`. */
function indexOf(xs: number[], v: number) {
  let lo = 0;
  let hi = xs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(xs[lo - 1] - v) < Math.abs(xs[lo] - v)) return lo - 1;
  return lo;
}

/**
 * Cells over the distinct coordinates of some rectangles. `owner` holds, per
 * cell, the index of the group covering it, or -1. Where rectangles of
 * different groups overlap, the earlier group in `groups` wins.
 */
export interface Grid {
  xs: number[];
  ys: number[];
  w: number;
  h: number;
  owner: Int32Array;
  groups: string[];
}

export function buildGrid(
  items: { rect: Rect; group: string }[],
  groups: string[],
  tol = AXIS_EPS,
): Grid {
  const xs = cluster(
    items.flatMap(({ rect }) => [rect.x0, rect.x1]),
    tol,
  );
  const ys = cluster(
    items.flatMap(({ rect }) => [rect.y0, rect.y1]),
    tol,
  );
  const w = Math.max(0, xs.length - 1);
  const h = Math.max(0, ys.length - 1);
  const owner = new Int32Array(w * h).fill(-1);
  const rank = new Map(groups.map((g, i) => [g, i]));
  for (const { rect, group } of items) {
    const g = rank.get(group);
    if (g === undefined) continue;
    const i0 = indexOf(xs, rect.x0);
    const i1 = indexOf(xs, rect.x1);
    const j0 = indexOf(ys, rect.y0);
    const j1 = indexOf(ys, rect.y1);
    for (let j = j0; j < j1; j++) {
      for (let i = i0; i < i1; i++) {
        const c = j * w + i;
        if (owner[c] === -1 || owner[c] > g) owner[c] = g;
      }
    }
  }
  return { xs, ys, w, h, owner, groups };
}

/** The cells of the grid, grouped into connected lumps of one group each. */
export function lumps(grid: Grid): { group: number; cells: number[] }[] {
  const { w, h, owner } = grid;
  const seen = new Uint8Array(w * h);
  const out: { group: number; cells: number[] }[] = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || owner[start] === -1) continue;
    const group = owner[start];
    const cells: number[] = [];
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      cells.push(c);
      const i = c % w;
      const j = (c - i) / w;
      const next = [
        i > 0 ? c - 1 : -1,
        i < w - 1 ? c + 1 : -1,
        j > 0 ? c - w : -1,
        j < h - 1 ? c + w : -1,
      ];
      for (const n of next) {
        if (n >= 0 && !seen[n] && owner[n] === group) {
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
    out.push({ group, cells });
  }
  return out;
}

// ------------------------------------------------------------------ outline

const key = (p: Vec) => `${p.x},${p.y}`;

/**
 * Drop corners that aren't corners: repeated points, and points where the
 * outline carries straight on. This is the tidy-up after a join, where a
 * corner of the old shape now sits in the middle of a face.
 */
export function tidy(ring: Vec[]): Vec[] {
  const points = ring.filter((p, i) => {
    const prev = ring[(i - 1 + ring.length) % ring.length];
    return ring.length < 2 || prev.x !== p.x || prev.y !== p.y;
  });
  // One at a time, so each point is judged against its current neighbours.
  for (let i = 0; points.length >= 3 && i < points.length;) {
    const prev = points[(i - 1 + points.length) % points.length];
    const p = points[i];
    const next = points[(i + 1) % points.length];
    const straight =
      (prev.x === p.x && p.x === next.x) || (prev.y === p.y && p.y === next.y);
    if (straight) {
      points.splice(i, 1);
      i = Math.max(0, i - 1);
    } else {
      i++;
    }
  }
  return points;
}

/**
 * The boundary of a set of cells, as closed rings. Each ring runs with the
 * material on its right as drawn on screen (y down): the outer ring
 * clockwise, holes anticlockwise.
 */
function ringsOf(grid: Grid, inside: (c: number) => boolean): Vec[][] {
  const { xs, ys, w, h } = grid;
  const filled = (i: number, j: number) =>
    i >= 0 && j >= 0 && i < w && j < h && inside(j * w + i);
  // Directed boundary edges, keyed by where they start.
  const edges = new Map<string, { from: Vec; to: Vec }[]>();
  const push = (from: Vec, to: Vec) => {
    const list = edges.get(key(from)) ?? [];
    list.push({ from, to });
    edges.set(key(from), list);
  };
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      if (!filled(i, j)) continue;
      const tl = { x: xs[i], y: ys[j] };
      const tr = { x: xs[i + 1], y: ys[j] };
      const br = { x: xs[i + 1], y: ys[j + 1] };
      const bl = { x: xs[i], y: ys[j + 1] };
      if (!filled(i, j - 1)) push(tl, tr);
      if (!filled(i + 1, j)) push(tr, br);
      if (!filled(i, j + 1)) push(br, bl);
      if (!filled(i - 1, j)) push(bl, tl);
    }
  }

  const rings: Vec[][] = [];
  for (;;) {
    const first = [...edges.values()].find((l) => l.length > 0)?.[0];
    if (!first) break;
    const ring: Vec[] = [];
    let edge = first;
    for (;;) {
      const list = edges.get(key(edge.from))!;
      list.splice(list.indexOf(edge), 1);
      ring.push(edge.from);
      const options = edges.get(key(edge.to)) ?? [];
      if (options.length === 0) break;
      // Where two lumps touch at a point, keep to the material: turn right
      // (into it) before going straight, before turning left.
      const d = { x: edge.to.x - edge.from.x, y: edge.to.y - edge.from.y };
      const turn = (e: { from: Vec; to: Vec }) => {
        const n = { x: e.to.x - e.from.x, y: e.to.y - e.from.y };
        return Math.sign(d.x * n.y - d.y * n.x);
      };
      edge = [...options].sort((p, q) => turn(q) - turn(p))[0];
    }
    rings.push(tidy(ring));
  }
  return rings.filter((r) => r.length >= 4);
}

function cornersOf(rings: Vec[][]): Corner[] {
  return rings.flatMap((ring) =>
    ring.map((p, i) => {
      const prev = ring[(i - 1 + ring.length) % ring.length];
      const next = ring[(i + 1) % ring.length];
      const cross =
        (p.x - prev.x) * (next.y - p.y) - (p.y - prev.y) * (next.x - p.x);
      // Material on the right: turning right goes round a convex corner.
      return { p, reflex: cross < 0 };
    }),
  );
}

function facesOf(rings: Vec[][]): Face[] {
  return rings.flatMap((ring) =>
    ring.map((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const dx = Math.sign(b.x - a.x);
      const dy = Math.sign(b.y - a.y);
      const vertical = dx === 0;
      return {
        a,
        b,
        axis: vertical ? "x" : "y",
        at: vertical ? a.x : a.y,
        from: vertical ? Math.min(a.y, b.y) : Math.min(a.x, b.x),
        to: vertical ? Math.max(a.y, b.y) : Math.max(a.x, b.x),
        out: { x: dy, y: -dx },
      } satisfies Face;
    }),
  );
}

// ------------------------------------------------------------------- pieces

/**
 * Split a lump of cells into rectangles, the way its walls read.
 *
 * A right-angled outline without joining (reflex) corners is a rectangle, so
 * each joining corner gets one straight cut, carrying one of its two faces on
 * into the material until it comes out the other side:
 *
 * - the shorter cut wins: across a wall, not along it;
 * - between equal cuts, one that reaches another joining corner wins, so a
 *   T splits into its bar and its stem;
 * - otherwise the longer run through the corner keeps it, so in an L the
 *   longer leg is whole and the shorter one stops at its face.
 */
function piecesOf(grid: Grid, cells: number[]): Rect[] {
  const { xs, ys, w, h } = grid;
  const mine = new Uint8Array(w * h);
  for (const c of cells) mine[c] = 1;
  const filled = (i: number, j: number) =>
    i >= 0 && j >= 0 && i < w && j < h && mine[j * w + i] === 1;

  // Cuts: cutH[j][i] blocks between cell rows j-1 and j at column i;
  // cutV[i][j] blocks between cell columns i-1 and i at row j.
  const cutH = new Set<string>();
  const cutV = new Set<string>();

  /** The four cells around grid point (i, j): NW, NE, SW, SE. */
  const around = (i: number, j: number) => ({
    nw: filled(i - 1, j - 1),
    ne: filled(i, j - 1),
    sw: filled(i - 1, j),
    se: filled(i, j),
  });

  interface Reflex {
    i: number;
    j: number;
    /** Which way along x the free cell is from the point, and along y. */
    sx: 1 | -1;
    sy: 1 | -1;
  }
  const reflexes: Reflex[] = [];
  for (let j = 0; j <= h; j++) {
    for (let i = 0; i <= w; i++) {
      const a = around(i, j);
      const n = +a.nw + +a.ne + +a.sw + +a.se;
      if (n !== 3) continue;
      const sx = !a.ne || !a.se ? 1 : -1;
      const sy = !a.nw || !a.ne ? -1 : 1;
      reflexes.push({ i, j, sx, sy });
    }
  }
  const reflexAt = new Set(reflexes.map((r) => `${r.i},${r.j}`));

  /** Walk a cut from (i, j) one way along x; returns where it stops. */
  const walkX = (i: number, j: number, dir: 1 | -1) => {
    let at = i;
    for (;;) {
      const col = dir === 1 ? at : at - 1;
      if (col < 0 || col >= w) break;
      if (!filled(col, j - 1) || !filled(col, j)) break;
      if (cutH.has(`${j},${col}`)) break;
      at += dir;
      // Meeting a cut across the way ends this one too.
      if (cutV.has(`${at},${j - 1}`) || cutV.has(`${at},${j}`)) break;
    }
    return at;
  };
  const walkY = (i: number, j: number, dir: 1 | -1) => {
    let at = j;
    for (;;) {
      const row = dir === 1 ? at : at - 1;
      if (row < 0 || row >= h) break;
      if (!filled(i - 1, row) || !filled(i, row)) break;
      if (cutV.has(`${i},${row}`)) break;
      at += dir;
      if (cutH.has(`${at},${i - 1}`) || cutH.has(`${at},${i}`)) break;
    }
    return at;
  };

  /** How far the material runs through a cell, along x and along y. */
  const runX = (i: number, j: number) => {
    let lo = i;
    let hi = i;
    while (filled(lo - 1, j)) lo--;
    while (filled(hi + 1, j)) hi++;
    return xs[hi + 1] - xs[lo];
  };
  const runY = (i: number, j: number) => {
    let lo = j;
    let hi = j;
    while (filled(i, lo - 1)) lo--;
    while (filled(i, hi + 1)) hi++;
    return ys[hi + 1] - ys[lo];
  };

  const resolved = new Set<string>();
  const markResolved = (
    axis: "x" | "y",
    fixed: number,
    a: number,
    b: number,
  ) => {
    const [lo, hi] = a < b ? [a, b] : [b, a];
    for (let t = lo; t <= hi; t++) {
      const k = axis === "x" ? `${t},${fixed}` : `${fixed},${t}`;
      if (reflexAt.has(k)) resolved.add(k);
    }
  };

  const options = (r: Reflex) => {
    // The cut along x carries the horizontal face on, away from the free cell.
    const endX = walkX(r.i, r.j, -r.sx as 1 | -1);
    const endY = walkY(r.i, r.j, -r.sy as 1 | -1);
    return {
      endX,
      endY,
      lenX: Math.abs(xs[endX] - xs[r.i]),
      lenY: Math.abs(ys[endY] - ys[r.j]),
      chordX: reflexAt.has(`${endX},${r.j}`),
      chordY: reflexAt.has(`${r.i},${endY}`),
    };
  };

  // Decide the clearest corners first, so the result doesn't depend on order.
  const order = [...reflexes].sort((p, q) => {
    const a = options(p);
    const b = options(q);
    return (
      Math.min(a.lenX, a.lenY) - Math.min(b.lenX, b.lenY) ||
      p.j - q.j ||
      p.i - q.i
    );
  });

  for (const r of order) {
    if (resolved.has(`${r.i},${r.j}`)) continue;
    const o = options(r);
    if (o.lenX === 0 && o.lenY === 0) continue;
    const tie =
      Math.abs(o.lenX - o.lenY) <= 1e-6 * Math.max(o.lenX, o.lenY, 1) + 1e-9;
    let alongX: boolean;
    if (o.lenX === 0) alongX = false;
    else if (o.lenY === 0) alongX = true;
    else if (!tie) alongX = o.lenX < o.lenY;
    else if (o.chordX !== o.chordY) alongX = o.chordX;
    else {
      // The cell diagonally across from the free one is the corner itself.
      const ci = r.sx === 1 ? r.i - 1 : r.i;
      const cj = r.sy === 1 ? r.j - 1 : r.j;
      alongX = runX(ci, cj) >= runY(ci, cj);
    }
    if (alongX) {
      const [lo, hi] = o.endX < r.i ? [o.endX, r.i] : [r.i, o.endX];
      for (let col = lo; col < hi; col++) cutH.add(`${r.j},${col}`);
      markResolved("x", r.j, r.i, o.endX);
    } else {
      const [lo, hi] = o.endY < r.j ? [o.endY, r.j] : [r.j, o.endY];
      for (let row = lo; row < hi; row++) cutV.add(`${r.i},${row}`);
      markResolved("y", r.i, r.j, o.endY);
    }
  }

  // The pieces are what the cuts leave connected.
  const seen = new Uint8Array(w * h);
  const out: Rect[] = [];
  for (const start of cells) {
    if (seen[start]) continue;
    const region: number[] = [];
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      region.push(c);
      const i = c % w;
      const j = (c - i) / w;
      const step = (n: number, ok: boolean) => {
        if (ok && mine[n] && !seen[n]) {
          seen[n] = 1;
          stack.push(n);
        }
      };
      step(c - 1, i > 0 && !cutV.has(`${i},${j}`));
      step(c + 1, i < w - 1 && !cutV.has(`${i + 1},${j}`));
      step(c - w, j > 0 && !cutH.has(`${j},${i}`));
      step(c + w, j < h - 1 && !cutH.has(`${j + 1},${i}`));
    }
    out.push(...asRects(grid, region));
  }
  return out;
}

/**
 * A region of cells as rectangles: itself when it is one (it should be),
 * otherwise rows of it, so nothing is ever lost.
 */
function asRects(grid: Grid, region: number[]): Rect[] {
  const { xs, ys, w } = grid;
  const is = region.map((c) => c % w);
  const js = region.map((c) => Math.floor(c / w));
  const i0 = Math.min(...is);
  const i1 = Math.max(...is) + 1;
  const j0 = Math.min(...js);
  const j1 = Math.max(...js) + 1;
  if ((i1 - i0) * (j1 - j0) === region.length) {
    return [{ x0: xs[i0], y0: ys[j0], x1: xs[i1], y1: ys[j1] }];
  }
  const set = new Set(region);
  const rows: Rect[] = [];
  for (let j = j0; j < j1; j++) {
    for (let i = i0; i < i1; i++) {
      if (!set.has(j * w + i)) continue;
      let end = i;
      while (end + 1 < i1 && set.has(j * w + end + 1)) end++;
      rows.push({ x0: xs[i], y0: ys[j], x1: xs[end + 1], y1: ys[j + 1] });
      i = end;
    }
  }
  return rows;
}

// ------------------------------------------------------------------- shapes

/**
 * The shapes some rectangles make: each connected lump of one group, with
 * its outline and pieces. `groups` orders the groups: where rectangles of
 * different groups overlap, the earlier one keeps the material.
 */
export function shapesOf(
  items: { rect: Rect; group: string }[],
  groups: string[],
): Shape[] {
  return analyse(items, groups).shapes;
}

/**
 * `shapesOf`, plus the grid and which shape each cell belongs to (-1 for
 * none), for working out which source rectangles made which shape.
 */
export function analyse(
  items: { rect: Rect; group: string }[],
  groups: string[],
) {
  const grid = buildGrid(items, groups);
  const shapeAt = new Int32Array(grid.w * grid.h).fill(-1);
  const shapes = lumps(grid).map(({ group, cells }, index) => {
    for (const c of cells) shapeAt[c] = index;
    const set = new Set(cells);
    const rings = ringsOf(grid, (c) => set.has(c));
    return {
      group: groups[group],
      pieces: piecesOf(grid, cells),
      rings,
      corners: cornersOf(rings),
      faces: facesOf(rings),
    } satisfies Shape;
  });
  /** The shapes of `group` that a rectangle covers some of. */
  const shapesUnder = (rect: Rect, group: string) => {
    const g = groups.indexOf(group);
    const found = new Set<number>();
    if (g < 0 || grid.w === 0 || grid.h === 0) return found;
    const i0 = indexOf(grid.xs, rect.x0);
    const i1 = indexOf(grid.xs, rect.x1);
    const j0 = indexOf(grid.ys, rect.y0);
    const j1 = indexOf(grid.ys, rect.y1);
    for (let j = j0; j < j1; j++) {
      for (let i = i0; i < i1; i++) {
        const c = j * grid.w + i;
        if (grid.owner[c] === g && shapeAt[c] >= 0) found.add(shapeAt[c]);
      }
    }
    return found;
  };
  return { grid, shapes, shapesUnder };
}

/** One shape from rectangles that should make exactly one. Null if they don't. */
export function shapeOf(rects: Rect[], group: string): Shape | null {
  const shapes = shapesOf(
    rects.map((rect) => ({ rect, group })),
    [group],
  );
  return shapes.length === 1 ? shapes[0] : null;
}

/** Join shapes of one group into one: their pieces together, re-cut. */
export function join(group: string, ...parts: Rect[][]): Shape | null {
  return shapeOf(parts.flat(), group);
}

// ------------------------------------------------------------------- checks

/** How much two rectangles share: an area, an edge, a single point, or nothing. */
export function contact(a: Rect, b: Rect, tol = AXIS_EPS) {
  const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  if (ox < -tol || oy < -tol) return "none";
  if (ox > tol && oy > tol) return "overlap";
  if (ox > tol || oy > tol) return "edge";
  return "point";
}

export const OVERLAP =
  "That would run into another wall. Walls can touch, but not overlap.";
export const POINT_ONLY =
  "That would only touch another wall at a corner. Walls have to meet along a face, or not at all.";

/**
 * Whether some new material can go where it is, next to existing shapes.
 * It may touch them along a face, never overlap them, and never meet one at
 * a single corner point and nowhere else.
 */
export function checkPlacement(added: Rect[], others: Shape[]): string | null {
  for (const shape of others) {
    let edge = false;
    let point = false;
    for (const a of added) {
      for (const p of shape.pieces) {
        const c = contact(a, p);
        if (c === "overlap") return OVERLAP;
        if (c === "edge") edge = true;
        if (c === "point") point = true;
      }
    }
    if (point && !edge) return POINT_ONLY;
  }
  return null;
}

/** Whether two shapes meet along a face (and so should join, if they're one group). */
export function touches(a: Rect[], b: Rect[]) {
  return a.some((p) => b.some((q) => contact(p, q) === "edge"));
}

/**
 * The parts of a face nothing lies right against, on the side it faces, as
 * stretches from–to along it: what of a block's face is still out in the
 * open where it meets other blocks.
 */
export function uncovered(face: Face, rects: Rect[]): [number, number][] {
  const front = face.at + (face.axis === "x" ? face.out.x : face.out.y) * 1e-6;
  const gaps = rects
    .flatMap((r): [number, number][] => {
      const [c0, c1] = face.axis === "x" ? [r.x0, r.x1] : [r.y0, r.y1];
      if (front <= c0 || front >= c1) return [];
      const [lo, hi] = face.axis === "x" ? [r.y0, r.y1] : [r.x0, r.x1];
      return hi > face.from && lo < face.to ? [[lo, hi]] : [];
    })
    .sort((g, h) => g[0] - h[0]);
  const open: [number, number][] = [];
  let from = face.from;
  for (const [lo, hi] of gaps) {
    if (lo - from > AXIS_EPS) open.push([from, lo]);
    from = Math.max(from, hi);
  }
  if (face.to - from > AXIS_EPS) open.push([from, face.to]);
  return open;
}

// ------------------------------------------------------------- face moving

/** Remove `cut` from `r`: up to four rectangles. */
export function subtract(r: Rect, cut: Rect): Rect[] {
  const x0 = Math.max(r.x0, cut.x0);
  const x1 = Math.min(r.x1, cut.x1);
  const y0 = Math.max(r.y0, cut.y0);
  const y1 = Math.min(r.y1, cut.y1);
  if (x1 <= x0 || y1 <= y0) return [r];
  const out: Rect[] = [];
  if (r.y0 < y0) out.push({ ...r, y1: y0 });
  if (y1 < r.y1) out.push({ ...r, y0: y1 });
  if (r.x0 < x0) out.push({ x0: r.x0, y0, x1: x0, y1 });
  if (x1 < r.x1) out.push({ x0: x1, y0, x1: r.x1, y1 });
  return out.filter((p) => p.x1 - p.x0 > 1e-9 && p.y1 - p.y0 > 1e-9);
}

/** The strip a face sweeps when it moves `by` along its outward direction. */
export function sweep(face: Face, by: number): Rect {
  const shift = { x: face.out.x * by, y: face.out.y * by };
  return rectFrom(face.a, { x: face.b.x + shift.x, y: face.b.y + shift.y });
}

/**
 * Move one face of a shape `by` drawing units, outward (positive) or inward.
 * Its two corners move together and the faces either side stretch; nothing
 * else changes. Returns the shape's new rectangles, or why it can't.
 */
export function moveFace(
  shape: Shape,
  face: Face,
  by: number,
): { ok: true; rects: Rect[]; added: Rect[] } | { ok: false; error: string } {
  if (Math.abs(by) < 1e-9) return { ok: true, rects: shape.pieces, added: [] };
  const strip = sweep(face, by);
  if (by > 0) {
    return { ok: true, rects: [...shape.pieces, strip], added: [strip] };
  }
  // Moving inward eats into the wall: the strip has to be all material, and
  // something has to be left.
  const area = (r: Rect) => rectWidth(r) * rectHeight(r);
  const inside = shape.pieces.reduce((sum, p) => {
    const x = Math.min(p.x1, strip.x1) - Math.max(p.x0, strip.x0);
    const y = Math.min(p.y1, strip.y1) - Math.max(p.y0, strip.y0);
    return sum + (x > 0 && y > 0 ? x * y : 0);
  }, 0);
  if (inside < area(strip) - 1e-6 * Math.max(1, area(strip))) {
    return { ok: false, error: "That would cut right through the wall." };
  }
  const rects = shape.pieces.flatMap((p) => subtract(p, strip));
  if (rects.length === 0) {
    return { ok: false, error: "That would leave nothing of the wall." };
  }
  return { ok: true, rects, added: [] };
}
