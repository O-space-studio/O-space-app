import type { Node, WallKind } from "@/lib/schema";
import {
  AXIS_EPS,
  EPS,
  PANEL_STEP_MM,
  fromMetres,
  isAxisAligned,
  minWallLength,
  nodeMap,
  toMetres,
} from "./geometry";
import {
  OVERLAP,
  analyse,
  checkPlacement,
  contact,
  moveFace,
  shapeOf,
  shapesOf,
  subtract,
  touches,
  type Face,
  type Rect,
  type Shape,
} from "./outline";
import { isCapWall, isWallLocked, nextId, type Op } from "./ops";
import { inBuildingWall, isBuildable } from "./runPlan";
import { landing } from "./wallDraft";
import type { Doc, EditorOpening, EditorWall, Origin, Phase } from "./types";

/**
 * The outline view of a `Doc`, and edits made through it.
 *
 * The document keeps its walls as centrelines between nodes (the saved
 * format doesn't change). Here they become rectangles of material.
 *
 * The flat's own walls are blocks: each one is exactly the rectangle that was
 * drawn, saved as one wall with nodes of its own, and shown, selected, moved
 * and deleted on its own. Blocks never join or get re-cut; where an L's
 * corner is, or a T's middle, is up to what was drawn.
 *
 * ö.Wall partitions are joined into outlines, and an edit rebuilds one
 * outline's walls from its pieces. Walls nobody touched stay exactly as they
 * were.
 */

// ------------------------------------------------------------------ groups

/**
 * Which walls join into one outline: same origin, same kind. Where walls of
 * different groups overlap, the earlier group here keeps the material, so a
 * partition always stops at the surface of a building wall.
 */
export const GROUPS = [
  "imported:structural",
  "imported:",
  "imported:gable-end",
  "imported:non-structural",
  "user:",
  "user:structural",
  "user:gable-end",
  "user:non-structural",
] as const;

export const groupOf = (wall: Pick<EditorWall, "origin" | "kind">) =>
  `${wall.origin}:${wall.kind ?? ""}`;

function splitGroup(group: string): { origin: Origin; kind?: WallKind } {
  const [origin, kind] = group.split(":") as [Origin, string];
  return kind ? { origin, kind: kind as WallKind } : { origin };
}

/** The group a wall drawn now goes in. */
export function groupFor(origin: Origin) {
  // A wall of the flat's own is taken as structural until said otherwise,
  // as `addWall` does.
  return origin === "imported" ? "imported:structural" : PARTITIONS;
}

/** Whether walls of a group can't be changed, by the usual rules. */
export const isGroupLocked = (phase: Phase, group: string) =>
  isWallLocked(phase, splitGroup(group));

// ------------------------------------------------------------ walls -> rects

type Axis = "x" | "y";

/** Which way a wall runs: "x" east–west, "y" north–south. */
const runOf = (
  a: { x: number; y: number },
  b: { x: number; y: number },
): Axis => (Math.abs(a.x - b.x) >= Math.abs(a.y - b.y) ? "x" : "y");

/**
 * The material of one wall: its centreline widened by its thickness, and
 * carried on past an end by half the thickness of a wall meeting it there
 * across the way, so the corner square is filled. Null for a crooked wall.
 */
function wallRect(doc: Doc, wall: EditorWall): Rect | null {
  const nodes = nodeMap(doc);
  const a = nodes.get(wall.from);
  const b = nodes.get(wall.to);
  if (!a || !b || !isAxisAligned(a, b)) return null;
  const axis = runOf(a, b);
  const cross: Axis = axis === "x" ? "y" : "x";
  const reach = (nodeId: string) => {
    let half = 0;
    for (const w of doc.walls) {
      if (w.id === wall.id || (w.from !== nodeId && w.to !== nodeId)) continue;
      const p = nodes.get(w.from);
      const q = nodes.get(w.to);
      if (p && q && isAxisAligned(p, q) && runOf(p, q) !== axis) {
        half = Math.max(half, w.thickness / 2);
      }
    }
    return half;
  };
  const c = (a[cross] + b[cross]) / 2;
  const [lo, loNode, hi, hiNode] =
    a[axis] <= b[axis]
      ? [a[axis], a.id, b[axis], b.id]
      : [b[axis], b.id, a[axis], a.id];
  const from = lo - reach(loNode);
  const to = hi + reach(hiNode);
  const t = wall.thickness / 2;
  return axis === "x"
    ? { x0: from, x1: to, y0: c - t, y1: c + t }
    : { x0: c - t, x1: c + t, y0: from, y1: to };
}

/** A shape of the document: the outline, and which walls it was made from. */
export interface DocShape extends Shape {
  wallIds: string[];
  /** ö.Wall end caps in it: joints with only one run, saved as walls of their own. */
  caps: Rect[];
}

/**
 * The walls as they stand: every connected lump of one kind of wall as one
 * outline, whatever blocks it was drawn as. For what's physically there:
 * snapping, and where a new wall may go. Crooked walls belong to none.
 */
export function docOutlines(doc: Doc): DocShape[] {
  const items = doc.walls.flatMap((w) => {
    const rect = wallRect(doc, w);
    return rect
      ? [{ rect, group: groupOf(w), id: w.id, cap: isCapWall(doc, w) }]
      : [];
  });
  const groups = [...GROUPS] as string[];
  for (const it of items) if (!groups.includes(it.group)) groups.push(it.group);
  const { shapes, shapesUnder } = analyse(items, groups);
  const out: DocShape[] = shapes.map((s) => ({ ...s, wallIds: [], caps: [] }));
  for (const it of items) {
    // A wall belongs to the first shape of its group that it covers.
    const [index] = shapesUnder(it.rect, it.group);
    if (index === undefined) continue;
    out[index].wallIds.push(it.id);
    if (it.cap) out[index].caps.push(it.rect);
  }
  return out;
}

/**
 * The shapes walls are edited by: each of the flat's own walls on its own,
 * as the block it was drawn as, and the ö.Wall partitions joined into their
 * outlines. Crooked walls belong to none.
 */
export function docShapes(doc: Doc): DocShape[] {
  const blocks = doc.walls.flatMap((w): DocShape[] => {
    if (groupOf(w) === PARTITIONS) return [];
    const rect = wallRect(doc, w);
    const shape = rect && shapeOf([rect], groupOf(w));
    return shape ? [{ ...shape, wallIds: [w.id], caps: [] }] : [];
  });
  const partitions = docOutlines(doc).filter((s) => s.group === PARTITIONS);
  return [...blocks, ...partitions];
}

/**
 * Shapes as they stand, for checking where new material may go: the flat's
 * walls that touch along a face count as one, whatever their kinds, as they
 * stand together. So a new wall meeting one of them along a face may meet
 * another of them at a lone corner. ö.Walls each stand alone.
 */
export function standing(shapes: Shape[]): Shape[] {
  const out: Shape[] = [];
  const merged = new Set<Shape>();
  for (const shape of shapes) {
    if (merged.has(shape)) continue;
    merged.add(shape);
    const lump = [shape];
    if (shape.group !== PARTITIONS) {
      for (let i = 0; i < lump.length; i++) {
        for (const other of shapes) {
          if (
            !merged.has(other) &&
            other.group !== PARTITIONS &&
            touches(lump[i].pieces, other.pieces)
          ) {
            merged.add(other);
            lump.push(other);
          }
        }
      }
    }
    out.push({ ...shape, pieces: lump.flatMap((s) => s.pieces) });
  }
  return out;
}

// ------------------------------------------------------------ rects -> walls

interface Run {
  piece: Rect;
  axis: Axis;
  /** Middle of the thickness, and the thickness. */
  c: number;
  t: number;
  lo: number;
  hi: number;
  /** Where other walls join partway along, as coordinates along the run. */
  joins: number[];
}

const span = (r: Rect, axis: Axis) =>
  axis === "x" ? ([r.x0, r.x1] as const) : ([r.y0, r.y1] as const);

/**
 * Centreline walls for a shape's pieces. Each piece is one straight wall
 * (split where others join it partway). A piece ending on another's side
 * reaches to that one's centreline, so they share a node, which is how the
 * rest of the app sees a corner or a T; at a corner the piece that kept the
 * corner square stops at the other's centreline too.
 */
function runsOf(pieces: Rect[]): Run[] {
  const runs: Run[] = pieces.map((piece) => {
    const w = piece.x1 - piece.x0;
    const h = piece.y1 - piece.y0;
    let axis: Axis = w >= h ? "x" : "y";
    if (Math.abs(w - h) <= EPS) {
      // A square piece runs the way its neighbours carry on from it.
      const sideways = pieces.some(
        (p) =>
          p !== piece &&
          contact(p, piece) === "edge" &&
          (Math.abs(p.x1 - piece.x0) <= AXIS_EPS ||
            Math.abs(p.x0 - piece.x1) <= AXIS_EPS),
      );
      axis = sideways ? "x" : "y";
    }
    const [c0, c1] = span(piece, axis === "x" ? "y" : "x");
    const [lo, hi] = span(piece, axis);
    return { piece, axis, c: (c0 + c1) / 2, t: c1 - c0, lo, hi, joins: [] };
  });

  // Ends that land on another piece's side reach on to its centreline.
  const reach: { run: Run; end: "lo" | "hi"; to: number }[] = [];
  for (const b of runs) {
    for (const end of ["lo", "hi"] as const) {
      const at = b[end];
      let best: { run: Run; overlap: number } | null = null;
      for (const a of runs) {
        if (a === b) continue;
        const [a0, a1] = span(a.piece, b.axis);
        const touching =
          end === "lo"
            ? Math.abs(a1 - at) <= AXIS_EPS
            : Math.abs(a0 - at) <= AXIS_EPS;
        if (!touching) continue;
        const [s0, s1] = span(a.piece, b.axis === "x" ? "y" : "x");
        const overlap =
          Math.min(s1, b.c + b.t / 2) - Math.max(s0, b.c - b.t / 2);
        if (overlap > AXIS_EPS && (!best || overlap > best.overlap)) {
          best = { run: a, overlap };
        }
      }
      if (!best || best.run.axis === b.axis) continue;
      reach.push({ run: b, end, to: best.run.c });
      best.run.joins.push(b.c);
    }
  }
  for (const r of reach) r.run[r.end] = r.to;

  // A join flush with the end of a run is a corner: the run stops there.
  for (const a of runs) {
    const partway: number[] = [];
    for (const s of a.joins) {
      const joiner = runs.find(
        (r) =>
          r.axis !== a.axis &&
          Math.abs(r.c - s) <= EPS &&
          (r.lo === a.c || r.hi === a.c),
      );
      const half = joiner ? joiner.t / 2 : 0;
      if (s - a.lo <= half + AXIS_EPS) a.lo = s;
      else if (a.hi - s <= half + AXIS_EPS) a.hi = s;
      else partway.push(s);
    }
    a.joins = partway;
  }
  return runs;
}

interface Built {
  nodes: Node[];
  walls: EditorWall[];
}

const pointKey = (x: number, y: number) =>
  `${Math.round(x * 1e6) / 1e6}|${Math.round(y * 1e6) / 1e6}`;

/**
 * Walls and nodes for some shapes, reusing old ids where things didn't move.
 * With `separate`, no two walls share a node: each is a block of its own.
 */
function build(
  shapes: Shape[],
  old: { walls: EditorWall[]; nodes: Node[] },
  taken: { walls: string[]; nodes: string[] },
  caps: Rect[] = [],
  separate = false,
): Built {
  const nodes = new Map<string, Node>();
  // New ids steer clear of old ones too, so an old id is only ever reused
  // for the thing it named.
  const nodeIds = [...taken.nodes, ...old.nodes.map((n) => n.id)];
  const wallIds = [...taken.walls, ...old.walls.map((w) => w.id)];
  const reusedNodes = new Set<string>();
  const oldNode = (x: number, y: number) =>
    old.nodes.find((n) => Math.abs(n.x - x) <= EPS && Math.abs(n.y - y) <= EPS);
  let owner = "";
  const nodeAt = (x: number, y: number) => {
    const k = owner + pointKey(x, y);
    let n = nodes.get(k);
    if (!n) {
      const reuse = oldNode(x, y);
      if (reuse && !reusedNodes.has(reuse.id)) {
        // Unmoved: keep it exactly, not with rounding from the trip.
        reusedNodes.add(reuse.id);
        n = { id: reuse.id, x: reuse.x, y: reuse.y };
        nodes.set(k, n);
        return n;
      }
      const id = nextId("n", nodeIds);
      nodeIds.push(id);
      n = { id, x, y };
      nodes.set(k, n);
    }
    return n;
  };
  const walls: EditorWall[] = [];
  const oldWalls = new Map(old.walls.map((w) => [w.id, w]));
  const oldNodes = new Map(old.nodes.map((n) => [n.id, n]));
  const usedOld = new Set<string>();

  let count = 0;
  for (const shape of shapes) {
    const meta = splitGroup(shape.group);
    for (const run of runsOf(shape.pieces)) {
      if (separate) owner = `${count++}#`;
      // An end cap is a wall of its own, so it's still a cap when loaded.
      const cross: Axis = run.axis === "x" ? "y" : "x";
      const [p0, p1] = span(run.piece, run.axis);
      const [q0, q1] = span(run.piece, cross);
      const capStops = caps.flatMap((cap) => {
        const [k0, k1] = span(cap, cross);
        if (!nearly(k0, q0) || !nearly(k1, q1)) return [];
        const [c0, c1] = span(cap, run.axis);
        if (nearly(c0, p0) && nearly(run.lo, p0)) return [c1];
        if (nearly(c1, p1) && nearly(run.hi, p1)) return [c0];
        return [];
      });
      const stops = [
        run.lo,
        ...[...run.joins, ...capStops].sort((p, q) => p - q),
        run.hi,
      ].filter((s, i, all) => i === 0 || s - all[i - 1] > EPS);
      const at = (s: number) =>
        run.axis === "x" ? nodeAt(s, run.c) : nodeAt(run.c, s);
      for (let i = 1; i < stops.length; i++) {
        let a = at(stops[i - 1]);
        let b = at(stops[i]);
        // Keep an old wall's id, direction and details where it's unchanged,
        // or else where it carries on along the same line (made longer or
        // shorter), so selections and references to it survive the edit.
        const candidates = [...oldWalls.values()].filter(
          (w) => !usedOld.has(w.id) && groupOf(w) === shape.group,
        );
        const near = (u?: Node, v?: Node) =>
          !!u &&
          !!v &&
          Math.abs(u.x - v.x) <= EPS &&
          Math.abs(u.y - v.y) <= EPS;
        const overlap = (w: EditorWall) => {
          const p = oldNodes.get(w.from);
          const q = oldNodes.get(w.to);
          if (!p || !q || runOf(p, q) !== run.axis) return 0;
          const cross: Axis = run.axis === "x" ? "y" : "x";
          if (Math.abs(p[cross] - run.c) > EPS) return 0;
          const lo = Math.max(Math.min(p[run.axis], q[run.axis]), stops[i - 1]);
          const hi = Math.min(Math.max(p[run.axis], q[run.axis]), stops[i]);
          return hi - lo;
        };
        const same =
          candidates.find((w) => {
            const p = oldNodes.get(w.from);
            const q = oldNodes.get(w.to);
            return (near(p, a) && near(q, b)) || (near(p, b) && near(q, a));
          }) ??
          candidates
            .map((w) => ({ w, len: overlap(w) }))
            .filter((c) => c.len > EPS)
            .sort((p, q) => q.len - p.len)[0]?.w;
        if (same) {
          usedOld.add(same.id);
          // Same way round as it was.
          const p = oldNodes.get(same.from)!;
          const q = oldNodes.get(same.to)!;
          const was = Math.sign(q[run.axis] - p[run.axis]);
          if (was !== Math.sign(b[run.axis] - a[run.axis])) [a, b] = [b, a];
          const thickness =
            Math.abs(same.thickness - run.t) <= EPS ? same.thickness : run.t;
          walls.push({ ...same, from: a.id, to: b.id, thickness });
          continue;
        }
        const id = nextId("w", wallIds);
        wallIds.push(id);
        walls.push({
          id,
          from: a.id,
          to: b.id,
          thickness: run.t,
          origin: meta.origin,
          ...(meta.kind ? { kind: meta.kind } : {}),
        });
      }
    }
  }
  return { nodes: [...nodes.values()], walls };
}

// --------------------------------------------------------------- openings

/** Where an opening is on the drawing, independent of which wall holds it. */
interface Placed {
  opening: EditorOpening;
  axis: Axis;
  /** Across the wall: the old centreline. Along it: start and end. */
  across: number;
  from: number;
  to: number;
  hinge: { x: number; y: number };
  /** The side the door swings into. */
  swing: { x: number; y: number };
}

function place(doc: Doc, o: EditorOpening): Placed | null {
  const nodes = nodeMap(doc);
  const wall = doc.walls.find((w) => w.id === o.wallId);
  const a = wall && nodes.get(wall.from);
  const b = wall && nodes.get(wall.to);
  if (!a || !b) return null;
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < EPS) return null;
  const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  const p = { x: a.x + u.x * o.offset, y: a.y + u.y * o.offset };
  const q = { x: p.x + u.x * o.width, y: p.y + u.y * o.width };
  const axis = runOf(a, b);
  const n = { x: -u.y, y: u.x };
  const back = o.swing === "back";
  return {
    opening: o,
    axis,
    across: axis === "x" ? (a.y + b.y) / 2 : (a.x + b.x) / 2,
    from: Math.min(p[axis], q[axis]),
    to: Math.max(p[axis], q[axis]),
    hinge: o.hinge === "end" ? q : p,
    swing: back ? { x: -n.x, y: -n.y } : n,
  };
}

/**
 * An opening slid along its line into the wall holding most of it, when it
 * reaches a little past that wall's end. Null if none can hold all of it.
 */
function nudged(
  placed: Placed,
  walls: EditorWall[],
  nodes: Map<string, Node>,
): Placed | null {
  let best: { lo: number; hi: number; overlap: number } | null = null;
  for (const w of walls) {
    const a = nodes.get(w.from);
    const b = nodes.get(w.to);
    if (!a || !b || runOf(a, b) !== placed.axis) continue;
    const cross: Axis = placed.axis === "x" ? "y" : "x";
    const c = (a[cross] + b[cross]) / 2;
    if (Math.abs(c - placed.across) > w.thickness / 2 + EPS) continue;
    const lo = Math.min(a[placed.axis], b[placed.axis]);
    const hi = Math.max(a[placed.axis], b[placed.axis]);
    const overlap = Math.min(placed.to, hi) - Math.max(placed.from, lo);
    if (overlap <= EPS || placed.to - placed.from > hi - lo + EPS) continue;
    if (!best || overlap > best.overlap) best = { lo, hi, overlap };
  }
  if (!best) return null;
  const by =
    placed.from < best.lo ? best.lo - placed.from : best.hi - placed.to;
  return {
    ...placed,
    from: placed.from + by,
    to: placed.to + by,
    hinge: { ...placed.hinge, [placed.axis]: placed.hinge[placed.axis] + by },
  };
}

/** Put an opening back on whichever new wall now holds that stretch. */
function replace(
  placed: Placed,
  walls: EditorWall[],
  nodes: Map<string, Node>,
): EditorOpening | null {
  for (const w of walls) {
    const a = nodes.get(w.from);
    const b = nodes.get(w.to);
    if (!a || !b || runOf(a, b) !== placed.axis) continue;
    const cross: Axis = placed.axis === "x" ? "y" : "x";
    const c = (a[cross] + b[cross]) / 2;
    if (Math.abs(c - placed.across) > w.thickness / 2 + EPS) continue;
    const lo = Math.min(a[placed.axis], b[placed.axis]);
    const hi = Math.max(a[placed.axis], b[placed.axis]);
    if (placed.from < lo - EPS || placed.to > hi + EPS) continue;
    const forward = b[placed.axis] >= a[placed.axis];
    const offset = forward
      ? placed.from - a[placed.axis]
      : a[placed.axis] - placed.to;
    const start = forward ? placed.from : placed.to;
    const hingeAlong = placed.hinge[placed.axis];
    const hinge = Math.abs(hingeAlong - start) <= EPS ? "start" : "end";
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const n = { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
    const swing =
      n.x * placed.swing.x + n.y * placed.swing.y >= 0 ? "front" : "back";
    const o = placed.opening;
    const out: EditorOpening = {
      ...o,
      wallId: w.id,
      offset: Math.max(0, offset),
    };
    // Only doors hang and swing; keep the fields only where they say something.
    delete out.hinge;
    delete out.swing;
    if (o.hinge !== undefined || hinge === "end") out.hinge = hinge;
    if (o.swing !== undefined || swing === "back") out.swing = swing;
    return out;
  }
  return null;
}

// ------------------------------------------------------------------ edits

const ok = (doc: Doc): Op => ({ ok: true, doc });
const fail = (error: string): Op => ({ ok: false, error });

const IN_THE_WAY =
  "A door or window is in the way of the joint. Move it first.";

/**
 * A stretch of wall along `axis`, from `from` to `to`, whose thickness spans
 * `c0`–`c1` across it; `by` is how far it moved along, for a shift, and
 * `across` how far it moved sideways.
 */
interface Stretch {
  axis: Axis;
  c0: number;
  c1: number;
  from: number;
  to: number;
  by: number;
  across?: number;
}

/** Whether an opening is inside, or overlaps, a stretch of wall. */
function holds(st: Stretch, placed: Placed, how: "inside" | "overlaps") {
  if (placed.axis !== st.axis) return false;
  if (placed.across < st.c0 - EPS || placed.across > st.c1 + EPS) return false;
  return how === "inside"
    ? placed.from >= st.from - EPS && placed.to <= st.to + EPS
    : placed.from < st.to - EPS && placed.to > st.from + EPS;
}

/** A block moved along with the stretch of wall it's in, if any. */
function shiftedBy(r: Rect, shifts: Stretch[]): Rect {
  for (const st of shifts) {
    const [a0, a1] = span(r, st.axis);
    const [c0, c1] = span(r, st.axis === "x" ? "y" : "x");
    const inside =
      a0 >= st.from - EPS &&
      a1 <= st.to + EPS &&
      c0 >= st.c0 - EPS &&
      c1 <= st.c1 + EPS;
    if (!inside) continue;
    const side = st.across ?? 0;
    return st.axis === "x"
      ? { x0: r.x0 + st.by, x1: r.x1 + st.by, y0: r.y0 + side, y1: r.y1 + side }
      : {
          x0: r.x0 + side,
          x1: r.x1 + side,
          y0: r.y0 + st.by,
          y1: r.y1 + st.by,
        };
  }
  return r;
}

const ACROSS_JOINT =
  "A door or window would end up across a joint or off its wall. Move it first.";

/**
 * Swap the walls in `remove` for walls built from `rects` (all of `group`).
 * Their doors and windows move onto the new walls; with `dropLost`, ones
 * left with no wall go, otherwise the change is refused.
 */
export function rebuild(
  doc: Doc,
  remove: string[],
  group: string,
  rects: Rect[],
  opts: {
    dropLost?: boolean;
    /** Stretches of wall that moved along themselves: their openings go too. */
    shifts?: Stretch[];
    /** Stretches where no opening may be, such as where a joint goes in. */
    blocked?: Stretch[];
    /**
     * ö.Wall end caps among `rects`. By default, the caps of the walls
     * removed, moved with any shift they're in.
     */
    caps?: Rect[];
    /** Slide an opening that now reaches past its wall's end back onto it. */
    nudge?: boolean;
  } = {},
): Op {
  const gone = new Set(remove);
  const kept = doc.walls.filter((w) => !gone.has(w.id));
  const oldWalls = doc.walls.filter((w) => gone.has(w.id));
  // The shape's own nodes are rebuilt; any a kept wall still uses stay.
  const keptNodeIds = new Set(kept.flatMap((w) => [w.from, w.to]));
  const ownNodeIds = new Set(
    oldWalls
      .flatMap((w) => [w.from, w.to])
      .filter((id) => !keptNodeIds.has(id)),
  );
  const keptNodes = doc.nodes.filter((n) => !ownNodeIds.has(n.id));
  const oldNodes = doc.nodes.filter((n) => ownNodeIds.has(n.id));
  // The flat's own walls: one block, so one wall, per rectangle.
  const blocks = group !== PARTITIONS;
  const shapes = blocks
    ? rects.flatMap((rect) => shapeOf([rect], group) ?? [])
    : rects.length
      ? shapesOf(
          rects.map((rect) => ({ rect, group })),
          [group],
        )
      : [];
  const wanted =
    opts.caps ??
    oldWalls
      .filter((w) => isCapWall(doc, w))
      .flatMap((w) => {
        const rect = wallRect(doc, w);
        return rect ? [shiftedBy(rect, opts.shifts ?? [])] : [];
      });
  // A cap that gained a wall out of its side is a joint now.
  const joints = shapes.flatMap((s) => blocksOf(s.pieces).joints);
  const caps =
    group === PARTITIONS
      ? wanted.filter((c) => !joints.some((j) => sameRect(j, c)))
      : [];
  const built = build(
    shapes,
    { walls: oldWalls, nodes: oldNodes },
    { walls: kept.map((w) => w.id), nodes: keptNodes.map((n) => n.id) },
    caps,
    blocks,
  );
  const nodes = [...keptNodes, ...built.nodes];
  const nodesById = new Map(nodes.map((n) => [n.id, n]));
  const openings: EditorOpening[] = [];
  for (const o of doc.openings) {
    if (!gone.has(o.wallId)) {
      openings.push(o);
      continue;
    }
    const placed = place(doc, o);
    if (placed && opts.blocked?.some((b) => holds(b, placed, "overlaps"))) {
      return fail(IN_THE_WAY);
    }
    const shift =
      placed && opts.shifts?.find((m) => holds(m, placed, "inside"));
    if (placed && shift) {
      const side = shift.across ?? 0;
      const other = placed.axis === "x" ? "y" : "x";
      placed.from += shift.by;
      placed.to += shift.by;
      placed.across += side;
      placed.hinge = {
        ...placed.hinge,
        [placed.axis]: placed.hinge[placed.axis] + shift.by,
        [other]: placed.hinge[other] + side,
      };
    }
    const fits = placed && replace(placed, built.walls, nodesById);
    const slid =
      !fits && placed && opts.nudge
        ? nudged(placed, built.walls, nodesById)
        : null;
    const moved = fits || (slid && replace(slid, built.walls, nodesById));
    if (moved) openings.push(moved);
    else if (!opts.dropLost) return fail(ACROSS_JOINT);
  }
  // The new walls go where the first old one was, so the list keeps its order.
  const at = doc.walls.findIndex((w) => gone.has(w.id));
  const before =
    at < 0 ? kept.length : kept.filter((w) => doc.walls.indexOf(w) < at).length;
  const walls = [
    ...kept.slice(0, before),
    ...built.walls,
    ...kept.slice(before),
  ];
  return ok({ ...doc, nodes, walls, openings });
}

/** Shapes the problem is new in: a problem that was already there doesn't block an edit. */
function newProblem(
  before: Rect[] | null,
  after: Rect[],
  others: Shape[],
): string | null {
  const around = standing(others);
  const now = checkPlacement(after, around);
  if (!now) return null;
  return before && checkPlacement(before, around) === now ? null : now;
}

/**
 * Add a rectangle of wall. It may touch other walls along a face, never
 * overlap one, never meet one at a lone corner. A wall of the flat's own is
 * a block of its own, exactly as drawn. An ö.Wall may not touch another.
 */
export function drawWall(doc: Doc, origin: Origin, rect: Rect): Op {
  const min = minWallLength(doc);
  if (rect.x1 - rect.x0 < min || rect.y1 - rect.y0 < min) {
    return fail("That wall is too small.");
  }
  const group = groupFor(origin);
  const shapes = docShapes(doc);
  const problem = checkPlacement([rect], standing(shapes));
  if (problem) return fail(problem);
  if (group !== PARTITIONS) return rebuild(doc, [], group, [rect]);
  const joining = shapes.filter(
    (s) => s.group === group && touches([rect], s.pieces),
  );
  if (joining.length) return fail(JOIN_ONLY);
  return rebuild(doc, [], group, [rect]);
}

/**
 * A plan saved before walls were blocks, made blocks. Back then walls that
 * touched joined into one outline, then were cut into pieces again: an L's
 * legs and a T's stem met the other wall at a shared node, reaching into it.
 * Each such outline becomes one block per piece, as it looked; walls that
 * are blocks already stay as they are. A wall wholly under another kind's,
 * which showed nowhere, goes.
 */
export function separateBlocks(doc: Doc): Doc {
  const flat = doc.walls.filter(
    (w) => groupOf(w) !== PARTITIONS && wallRect(doc, w),
  );
  const uses = new Map<string, number>();
  for (const w of flat) {
    for (const id of [w.from, w.to]) uses.set(id, (uses.get(id) ?? 0) + 1);
  }
  const rects = new Map(flat.map((w) => [w.id, wallRect(doc, w)!]));
  const joined = (w: EditorWall) =>
    (uses.get(w.from) ?? 0) > 1 ||
    (uses.get(w.to) ?? 0) > 1 ||
    flat.some(
      (o) =>
        o !== w && contact(rects.get(o.id)!, rects.get(w.id)!) === "overlap",
    );
  const old = docOutlines(doc).filter(
    (s) =>
      s.group !== PARTITIONS &&
      s.wallIds.some((id) => {
        const w = flat.find((f) => f.id === id);
        return !!w && joined(w);
      }),
  );
  let out = doc;
  for (const shape of old) {
    // A door reaching into the wall across, as walls overlapped then,
    // slides back onto its own.
    const op = rebuild(out, shape.wallIds, shape.group, shape.pieces, {
      dropLost: true,
      nudge: true,
    });
    if (op.ok) out = op.doc;
  }
  // A wall lying wholly inside another kind's was never seen: it goes.
  const shown = new Set(docOutlines(doc).flatMap((s) => s.wallIds));
  const hidden = flat.filter((w) => !shown.has(w.id) && joined(w));
  for (const w of hidden) {
    const op = rebuild(out, [w.id], groupOf(w), [], { dropLost: true });
    if (op.ok) out = op.doc;
  }
  return out;
}

/**
 * Move one face of a shape, by its index in `docShapes(doc)`. A block of the
 * flat's own walls stays a rectangle, and only it changes: blocks it touches
 * neither follow nor join it.
 */
export function moveShapeFace(
  doc: Doc,
  phase: Phase,
  shapeIndex: number,
  face: Face,
  by: number,
): Op {
  const shapes = docShapes(doc);
  const shape = shapes[shapeIndex];
  if (!shape) return fail("That wall no longer exists.");
  if (isGroupLocked(phase, shape.group)) {
    return fail("Structural walls from the floor plan can't be changed.");
  }
  const moved = moveFace(shape, face, by);
  if (!moved.ok) return fail(moved.error);
  const after = shapesOf(
    moved.rects.map((rect) => ({ rect, group: shape.group })),
    [shape.group],
  );
  const block = shape.group !== PARTITIONS;
  if (after.length !== 1 || (block && after[0].pieces.length !== 1)) {
    return fail("That would split the wall in two.");
  }
  const min = minWallLength(doc);
  if (after[0].pieces.some((p) => p.x1 - p.x0 < min || p.y1 - p.y0 < min)) {
    return fail("That would make a wall too thin or too short.");
  }
  const others = shapes.filter((s) => s !== shape);
  const problem = newProblem(shape.pieces, after[0].pieces, others);
  if (problem) return fail(problem);
  if (block) return rebuild(doc, shape.wallIds, shape.group, after[0].pieces);
  if (
    others.some(
      (s) => s.group === PARTITIONS && touches(after[0].pieces, s.pieces),
    )
  ) {
    return fail(JOIN_ONLY);
  }
  // An end cap on the face moves out (or in) with it.
  const caps = shape.caps.map((c) => {
    const [c0, c1] = span(c, face.axis);
    const [k0, k1] = span(c, face.axis === "x" ? "y" : "x");
    const onFace =
      (nearly(c0, face.at) || nearly(c1, face.at)) &&
      k0 >= face.from - EPS &&
      k1 <= face.to + EPS;
    if (!onFace) return c;
    const dx = face.out.x * by;
    const dy = face.out.y * by;
    return { x0: c.x0 + dx, x1: c.x1 + dx, y0: c.y0 + dy, y1: c.y1 + dy };
  });
  return rebuild(doc, shape.wallIds, shape.group, after[0].pieces, { caps });
}

/**
 * The shape a wall is part of, and the piece of it the wall is in: for an
 * ö.Wall, the run of panels, not counting any joint at its ends.
 */
export function pieceOfWall(doc: Doc, shapes: DocShape[], wallId: string) {
  const index = shapes.findIndex((s) => s.wallIds.includes(wallId));
  const wall = doc.walls.find((w) => w.id === wallId);
  const nodes = nodeMap(doc);
  const a = wall && nodes.get(wall.from);
  const b = wall && nodes.get(wall.to);
  if (index < 0 || !a || !b) return null;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const piece = blocksIn(shapes[index]).runs.find(
    (p) =>
      mid.x >= p.x0 - EPS &&
      mid.x <= p.x1 + EPS &&
      mid.y >= p.y0 - EPS &&
      mid.y <= p.y1 + EPS,
  );
  return piece ? { index, shape: shapes[index], piece } : null;
}

/**
 * Delete the piece of wall a wall is in: a block of the flat's own walls, or
 * one straight run of an ö.Wall. Its doors and windows go with it. Every
 * other block stays exactly as drawn, even where that leaves a gap.
 */
export function deletePiece(doc: Doc, phase: Phase, wallId: string): Op {
  const shapes = docShapes(doc);
  const capWall = doc.walls.find((w) => w.id === wallId);
  const capShape = shapes.find((s) => s.wallIds.includes(wallId));
  if (capWall && capShape && isCapWall(doc, capWall)) {
    // An end cap on its own: the run ends at its last panel again.
    const { runs, joints, caps } = blocksIn(capShape);
    const cap = wallRect(doc, capWall);
    const kept = caps.filter((c) => !cap || !sameRect(c, cap));
    return rebuild(
      doc,
      capShape.wallIds,
      PARTITIONS,
      [...runs, ...joints, ...kept],
      { dropLost: true, caps: kept },
    );
  }
  const found = pieceOfWall(doc, shapes, wallId);
  if (!found) return fail("That wall no longer exists.");
  if (isGroupLocked(phase, found.shape.group)) {
    return fail("Structural walls from the floor plan can't be deleted.");
  }
  if (found.shape.group === PARTITIONS) {
    return deleteRun(doc, shapes, found.shape, found.piece);
  }
  return rebuild(doc, found.shape.wallIds, found.shape.group, [], {
    dropLost: true,
  });
}

/**
 * Make a wall `length` drawing units long, measured as before along its
 * centreline, by moving the free end face of its piece: the end that
 * touches no other wall (the far end when both are free). Null when the
 * wall isn't part of an outline, for the old way to handle it.
 */
export function setPieceLength(
  doc: Doc,
  phase: Phase,
  wallId: string,
  length: number,
): Op | null {
  const shapes = docShapes(doc);
  const found = pieceOfWall(doc, shapes, wallId);
  const wall = doc.walls.find((w) => w.id === wallId);
  const nodes = nodeMap(doc);
  const a = wall && nodes.get(wall.from);
  const b = wall && nodes.get(wall.to);
  if (!found || !a || !b) return null;
  if (isGroupLocked(phase, found.shape.group)) {
    return fail("Structural walls from the floor plan can't be changed.");
  }
  const { piece, shape, index } = found;
  const axis = runOf(a, b);
  const others = around(shapes, shape, piece);
  const touching = (edge: Rect) =>
    others.some((p) => contact(p, edge) !== "none");
  const ends = (
    axis === "x"
      ? [
          { at: piece.x1, edge: { ...piece, x0: piece.x1 } },
          { at: piece.x0, edge: { ...piece, x1: piece.x0 } },
        ]
      : [
          { at: piece.y1, edge: { ...piece, y0: piece.y1 } },
          { at: piece.y0, edge: { ...piece, y1: piece.y0 } },
        ]
  )
    // The `to` end first, as walls have always grown from it.
    .sort((p, q) => Math.abs(p.at - b[axis]) - Math.abs(q.at - b[axis]))
    .filter((end) => !touching(end.edge));
  const end = ends[0];
  if (!end) {
    return fail(
      "Both ends of this wall join other walls. Drag the walls it joins to change its length.",
    );
  }
  const faceAxis: Axis = axis;
  const face = shape.faces.find(
    (f) =>
      f.axis === faceAxis &&
      Math.abs(f.at - end.at) <= EPS &&
      f.from <= (axis === "x" ? piece.y0 : piece.x0) + EPS &&
      f.to >= (axis === "x" ? piece.y1 : piece.x1) - EPS,
  );
  if (!face) return fail("That wall's end has changed. Select it again.");
  const now = Math.hypot(b.x - a.x, b.y - a.y);
  return moveShapeFace(doc, phase, index, face, length - now);
}

// ---------------------------------------------------------- ö.Wall blocks

/** The group ö.Wall partitions are drawn in. */
export const PARTITIONS = "user:";

export const JOIN_ONLY =
  "ö.Walls join through joints: use the + at a wall's end, or click along it, to add one.";

const axisOf = (r: Rect): Axis => (r.x1 - r.x0 >= r.y1 - r.y0 ? "x" : "y");
const nearly = (a: number, b: number) => Math.abs(a - b) <= EPS;
const sameRect = (p: Rect, q: Rect) =>
  nearly(p.x0, q.x0) &&
  nearly(p.y0, q.y0) &&
  nearly(p.x1, q.x1) &&
  nearly(p.y1, q.y1);

/**
 * An ö.Wall outline the way it's built, like building blocks: straight runs
 * of panels, and joints (squares the wall's thickness) wherever runs turn or
 * meet. Where one piece ends on another's side, the square of the other it
 * lands on is a joint: a 90° adaptor at a corner, a T joint mid-run. `caps`
 * are the joints with only one run, at the end of it, which the outline
 * alone can't tell from panels.
 */
export function blocksOf(
  pieces: Rect[],
  caps: Rect[] = [],
): { runs: Rect[]; joints: Rect[]; caps: Rect[] } {
  const joints: Rect[] = [];
  for (const b of pieces) {
    const along = axisOf(b);
    for (const a of pieces) {
      if (a === b || axisOf(a) === along) continue;
      let square: Rect | null = null;
      if (along === "y") {
        const lands = nearly(b.y0, a.y1) || nearly(b.y1, a.y0);
        if (lands && b.x0 >= a.x0 - EPS && b.x1 <= a.x1 + EPS) {
          square = { x0: b.x0, x1: b.x1, y0: a.y0, y1: a.y1 };
        }
      } else {
        const lands = nearly(b.x0, a.x1) || nearly(b.x1, a.x0);
        if (lands && b.y0 >= a.y0 - EPS && b.y1 <= a.y1 + EPS) {
          square = { x0: a.x0, x1: a.x1, y0: b.y0, y1: b.y1 };
        }
      }
      const found = square;
      if (found && !joints.some((j) => sameRect(j, found))) joints.push(found);
    }
  }
  const ends = caps.filter(
    (c) =>
      !joints.some((j) => sameRect(j, c)) &&
      pieces.some(
        (p) =>
          c.x0 >= p.x0 - EPS &&
          c.x1 <= p.x1 + EPS &&
          c.y0 >= p.y0 - EPS &&
          c.y1 <= p.y1 + EPS,
      ),
  );
  const runs = pieces.flatMap((p) =>
    [...joints, ...ends].reduce<Rect[]>(
      (parts, j) => parts.flatMap((q) => subtract(q, j)),
      [p],
    ),
  );
  return { runs, joints, caps: ends };
}

/**
 * The blocks a shape is made of: runs, joints and end caps for ö.Walls;
 * pieces otherwise.
 */
export const blocksIn = (shape: Shape & { caps?: Rect[] }) =>
  shape.group === PARTITIONS
    ? blocksOf(shape.pieces, shape.caps)
    : { runs: shape.pieces, joints: [] as Rect[], caps: [] as Rect[] };

export type JointKind = "cap" | "corner" | "straight" | "t" | "cross";

/**
 * What a joint is, from the runs on its sides: an end cap with one, a 90°
 * adaptor with two at a corner, a T joint with three and a cross with four.
 */
export function jointKind(joint: Rect, runs: Rect[]): JointKind {
  const on = runs.filter((r) => contact(r, joint) === "edge");
  if (on.length <= 1) return "cap";
  if (on.length === 3) return "t";
  if (on.length >= 4) return "cross";
  return axisOf(on[0]) === axisOf(on[1]) ? "straight" : "corner";
}

/** A side of a joint: the way out of it, along `axis`, `side` +1 or -1. */
export interface JointSide {
  axis: Axis;
  side: 1 | -1;
}

/**
 * The sides of a joint a new run can leave from: those nothing touches. An
 * end cap's far side isn't one: a run there would only carry its run on.
 */
export function openSides(
  shapes: Shape[],
  shape: Shape & { caps?: Rect[] },
  joint: Rect,
): JointSide[] {
  const { runs, joints, caps } = blocksIn(shape);
  const blocks = [
    ...shapes.filter((s) => s !== shape).flatMap((s) => s.pieces),
    ...runs,
    ...[...joints, ...caps].filter((j) => !sameRect(j, joint)),
  ];
  const attached = runs.filter((r) => contact(r, joint) === "edge");
  const all: JointSide[] = [
    { axis: "x", side: 1 },
    { axis: "x", side: -1 },
    { axis: "y", side: 1 },
    { axis: "y", side: -1 },
  ];
  return all.filter(({ axis, side }) => {
    const edge = endEdge(joint, axis, side > 0 ? "hi" : "lo");
    // Runs beside it only meet this side at a corner point.
    if (blocks.some((o) => ["edge", "overlap"].includes(contact(o, edge)))) {
      return false;
    }
    // A lone run's cap: not straight on past it.
    if (attached.length === 1 && axisOf(attached[0]) === axis) return false;
    return true;
  });
}

/** Everything around a run: other shapes' pieces, and its own shape's other blocks. */
function around(
  shapes: Shape[],
  shape: Shape & { caps?: Rect[] },
  run: Rect,
): Rect[] {
  const { runs, joints, caps } = blocksIn(shape);
  return [
    ...shapes.filter((s) => s !== shape).flatMap((s) => s.pieces),
    ...runs.filter((r) => !sameRect(r, run)),
    ...joints,
    ...caps,
  ];
}

/** A run's end edge, as a rectangle with no width. */
function endEdge(run: Rect, axis: Axis, end: "lo" | "hi"): Rect {
  const [lo, hi] = span(run, axis);
  const at = end === "lo" ? lo : hi;
  return axis === "x" ? { ...run, x0: at, x1: at } : { ...run, y0: at, y1: at };
}

const isFree = (edge: Rect, others: Rect[]) =>
  !others.some((o) => contact(o, edge) !== "none");

/** The ends of a run that touch nothing: where it can grow, or take a joint. */
export function freeEnds(
  shapes: Shape[],
  shape: Shape & { caps?: Rect[] },
  run: Rect,
) {
  const axis = axisOf(run);
  const others = around(shapes, shape, run);
  return (["lo", "hi"] as const).filter((end) =>
    isFree(endEdge(run, axis, end), others),
  );
}

/** Where a joint goes into an ö.Wall run, or the joint a new run leaves. */
export interface JointSpot {
  /** Index into `docShapes(doc)`. */
  shapeIndex: number;
  /** The run, as `blocksOf` gives it; for `existing`, the joint or cap. */
  run: Rect;
  /** How far along the run (x or y): a panel boundary, or one of its ends. */
  at: number;
  /**
   * `insert` keeps every panel and pushes the free end out by the joint;
   * `replace` swaps one 150 mm panel for the joint, so the wall gets shorter;
   * `existing` uses a joint or end cap that's already there.
   */
  mode: "insert" | "replace" | "existing";
  /** For `existing`: the open side of it the new run leaves from. */
  out?: JointSide;
  /** For `insert` at a free end: the spot is for an end cap, not a joint. */
  cap?: boolean;
}

/** A planned joint: where it goes, and the shape's blocks with it in. */
export interface JointPlan {
  joint: Rect;
  axis: Axis;
  /** Across the run: its two faces. */
  c0: number;
  c1: number;
  rects: Rect[];
  shifts: Stretch[];
  blocked: Stretch[];
  /** The shape's end caps once the joint is in (not counting the joint). */
  caps: Rect[];
  /** For a joint that's already there: the one side a new run may leave. */
  side?: 1 | -1;
}

/**
 * A joint cut into a run whose ends can't move: the joint takes 75 mm of the
 * run and nothing shifts. The starters at a building wall (50-100 mm) stretch
 * to take up the difference, so only spots where both halves still build whole
 * are allowed; the one nearest `at` wins. Null when there is none.
 */
function carve(
  doc: Doc,
  r: {
    axis: Axis;
    lo: number;
    hi: number;
    c0: number;
    c1: number;
    at: number;
  },
) {
  if (!doc.scale) return null;
  const { axis, lo, hi, c0, c1 } = r;
  const unit = fromMetres(doc.scale, 0.001);
  const t = c1 - c0;
  const mid = (c0 + c1) / 2;
  const probe = (a: number) =>
    axis === "x" ? { x: a, y: mid } : { x: mid, y: a };
  const onWall = (a: number) => inBuildingWall(doc, probe(a));
  const loStarter = onWall(lo - 5 * unit);
  const hiStarter = onWall(hi + 5 * unit);
  if (!loStarter && !hiStarter) return { bounded: true as const };
  const mm = (u: number) => Math.round(u / unit);
  const along = (a: number, b: number): Rect =>
    axis === "x"
      ? { x0: a, x1: b, y0: c0, y1: c1 }
      : { x0: c0, x1: c1, y0: a, y1: b };
  const fits = (at: number) =>
    at - lo > EPS &&
    hi - (at + t) > EPS &&
    isBuildable(mm(at - lo), Number(loStarter)) &&
    isBuildable(mm(hi - at - t), Number(hiStarter));
  const from = Math.max(lo, Math.min(hi - t, r.at));
  for (let d = 0; d <= mm(hi - lo); d += 5) {
    for (const at of [from + d * unit, from - d * unit]) {
      if (fits(at)) {
        return {
          at,
          head: along(lo, at),
          joint: along(at, at + t),
          tail: along(at + t, hi),
        };
      }
    }
  }
  return null;
}

/**
 * How a run takes a joint at a spot. Only the free end of the run moves,
 * along with the panels between it and the joint, so every run stays whole
 * panels. Nothing else may be attached to the part that moves.
 */
export function planJoint(
  shapes: Shape[],
  spot: JointSpot,
  panel: number,
  doc?: Doc,
): ({ ok: true } & JointPlan) | { ok: false; error: string } {
  const shape: (Shape & { caps?: Rect[] }) | undefined =
    shapes[spot.shapeIndex];
  if (!shape || shape.group !== PARTITIONS) {
    return { ok: false, error: "Joints only go on ö.Walls." };
  }
  const { runs, joints, caps } = blocksIn(shape);
  if (spot.mode === "existing") {
    const joint = [...joints, ...caps].find((j) => sameRect(j, spot.run));
    const out = spot.out;
    if (!joint || !out) {
      return { ok: false, error: "That joint has changed. Pick it again." };
    }
    if (
      !openSides(shapes, shape, joint).some(
        (o) => o.axis === out.axis && o.side === out.side,
      )
    ) {
      return { ok: false, error: "Something is already on that side." };
    }
    // The new run leaves along `out.axis`, so the plan runs across it.
    const [c0, c1] = span(joint, out.axis);
    return {
      ok: true,
      joint,
      axis: out.axis === "x" ? "y" : "x",
      c0,
      c1,
      rects: [...runs, ...joints, ...caps],
      shifts: [],
      blocked: [],
      caps: caps.filter((c) => c !== joint),
      side: out.side,
    };
  }
  const run = runs.find((r) => sameRect(r, spot.run));
  if (!run) {
    return { ok: false, error: "That wall has changed. Pick the spot again." };
  }
  const axis = axisOf(run);
  const cross: Axis = axis === "x" ? "y" : "x";
  const [lo, hi] = span(run, axis);
  const [c0, c1] = span(run, cross);
  const t = c1 - c0;
  const free = freeEnds(shapes, shape, run);
  // An end with an end cap moves too, cap and all, when nothing is past it.
  const capOn = (e: "lo" | "hi") =>
    caps.find((c) => contact(c, endEdge(run, axis, e)) === "edge");
  const movable = (e: "lo" | "hi") => {
    if (free.includes(e)) return true;
    const cap = capOn(e);
    if (!cap) return false;
    const rest = around(shapes, shape, run).filter((o) => o !== cap);
    return (
      isFree(endEdge(run, axis, e), rest) && isFree(endEdge(cap, axis, e), rest)
    );
  };
  let at = Math.max(lo, Math.min(hi, spot.at));
  const end: "lo" | "hi" | null = nearly(at, hi)
    ? "hi"
    : nearly(at, lo)
      ? "lo"
      : movable("hi")
        ? "hi"
        : movable("lo")
          ? "lo"
          : null;
  if (!end) {
    const carved = doc && carve(doc, { axis, lo, hi, c0, c1, at });
    if (carved && "bounded" in carved) {
      return {
        ok: false,
        error: "Can't add a joint: this ö.Wall is bounded by other ö.Walls.",
      };
    }
    if (carved) {
      const { head, joint, tail, at: where } = carved;
      return {
        ok: true,
        joint,
        axis,
        c0,
        c1,
        rects: [
          ...runs.filter((r) => r !== run),
          ...joints,
          ...caps,
          head,
          tail,
          joint,
        ],
        caps,
        shifts: [],
        blocked: [{ axis, c0, c1, from: where, to: where + t, by: 0 }],
      };
    }
    return {
      ok: false,
      error:
        "Both ends of this wall are attached, and no joint spot near there keeps its panels whole.",
    };
  }
  if (!movable(end)) {
    return {
      ok: false,
      error:
        "This end of the wall is against something, so it can't move for a joint.",
    };
  }
  const dir = end === "hi" ? 1 : -1;
  if (spot.mode === "replace") {
    // The panel on the moving side of the spot becomes the joint.
    if (end === "hi" && at > hi - panel + EPS) at = hi - panel;
    if (end === "lo" && at < lo + panel - EPS) at = lo + panel;
    if (at < lo - EPS || at > hi + EPS) {
      return {
        ok: false,
        error: "There isn't a whole panel there to swap for a joint.",
      };
    }
  }
  const cut = spot.mode === "replace" ? panel : 0;
  const by = dir * (t - cut);
  const along = (a: number, b: number): Rect => {
    const [p, q] = a < b ? [a, b] : [b, a];
    return axis === "x"
      ? { x0: p, x1: q, y0: c0, y1: c1 }
      : { x0: c0, x1: c1, y0: p, y1: q };
  };
  const joint = along(at, at + dir * t);
  const head = end === "hi" ? along(lo, at) : along(at, hi);
  const tailFrom = at + dir * cut;
  const tailTo = end === "hi" ? hi : lo;
  const tail = along(tailFrom, tailTo);
  const tailLength = Math.abs(tailTo - tailFrom);
  const capEnd = capOn(end);
  if (capEnd && tailLength <= EPS) {
    if (spot.mode !== "insert") {
      return {
        ok: false,
        error: "This end has an end cap: use the + beside it to add a wall.",
      };
    }
    // At the capped end itself, the cap is the joint.
    const [k0, k1] = span(capEnd, cross);
    return {
      ok: true,
      joint: capEnd,
      axis,
      c0: k0,
      c1: k1,
      rects: [...runs, ...joints, ...caps],
      shifts: [],
      blocked: [],
      caps: caps.filter((c) => c !== capEnd),
    };
  }
  // The panels that move mustn't take anything with them, but an end cap
  // on the free end moves out with them.
  if (tailLength > EPS) {
    const own = [
      ...runs.filter((r) => r !== run),
      ...joints,
      ...caps.filter((c) => c !== capEnd),
    ];
    if (own.some((o) => contact(o, tail) !== "none")) {
      return {
        ok: false,
        error:
          "Another wall joins further along, so a joint can't push past it.",
      };
    }
  }
  const shifted = (r: Rect): Rect =>
    axis === "x"
      ? { ...r, x0: r.x0 + by, x1: r.x1 + by }
      : { ...r, y0: r.y0 + by, y1: r.y1 + by };
  const [h0, h1] = span(head, axis);
  const [s0, s1] = span(tail, axis);
  // The cap goes out with the panels before it.
  const keptCaps = caps.map((c) => (c === capEnd ? shifted(c) : c));
  const [e0, e1] = capEnd ? span(capEnd, axis) : [s0, s1];
  return {
    ok: true,
    joint,
    axis,
    c0,
    c1,
    rects: [
      ...runs.filter((r) => r !== run),
      ...joints,
      ...keptCaps,
      ...(h1 - h0 > EPS ? [head] : []),
      ...(tailLength > EPS ? [shifted(tail)] : []),
      joint,
    ],
    caps: keptCaps,
    shifts:
      tailLength > EPS
        ? [
            {
              axis,
              c0,
              c1,
              from: Math.min(s0, e0),
              to: Math.max(s1, e1),
              by,
            },
          ]
        : [],
    blocked: [
      {
        axis,
        c0,
        c1,
        from: Math.min(at, at + dir * cut),
        to: Math.max(at, at + dir * cut),
        by: 0,
      },
    ],
  };
}

/** The new wall leaving a joint's free face on `side` of the run, `length` long. */
export function legFrom(
  plan: Pick<JointPlan, "joint" | "axis" | "c0" | "c1">,
  side: 1 | -1,
  length: number,
): Rect {
  const [j0, j1] = span(plan.joint, plan.axis);
  const [p, q] =
    side > 0 ? [plan.c1, plan.c1 + length] : [plan.c0 - length, plan.c0];
  return plan.axis === "x"
    ? { x0: j0, x1: j1, y0: p, y1: q }
    : { x0: p, x1: q, y0: j0, y1: j1 };
}

/**
 * How far one wall may reach into another and still count as touching, in mm.
 * The shared tolerance is in drawing units, which on a traced plan can be
 * several mm. Drawn walls snap to faces, but a joint is a set 75 mm square
 * that doesn't, so it could sit that far into a wall unnoticed.
 */
const TOUCH_MM = 0.5;

/**
 * Whether the blocks a step adds or moves (those in `after` that aren't in
 * `before`) run into another wall by more than `TOUCH_MM`.
 */
function intrudes(
  doc: Doc,
  before: Rect[],
  after: Rect[],
  others: Shape[],
): string | null {
  if (!doc.scale) return null;
  const tol = fromMetres(doc.scale, TOUCH_MM / 1000);
  const fresh = after.filter((r) => !before.some((b) => sameRect(b, r)));
  const around = standing(others).flatMap((s) => s.pieces);
  const hit = fresh.some((r) =>
    around.some((p) => contact(r, p, tol) === "overlap"),
  );
  return hit ? OVERLAP : null;
}

/**
 * Whether every run a step adds or moves (in `after`, not in `before`, and
 * not one of `joints`) builds from whole panels, with a starter only at an
 * end on a building wall.
 */
function buildsWhole(
  doc: Doc,
  before: Rect[],
  after: Rect[],
  joints: Rect[],
): boolean {
  if (!doc.scale) return true;
  const unit = fromMetres(doc.scale, 0.001);
  const mm = (v: number) => Math.round(v / unit);
  const skip = [...before, ...joints];
  return after
    .filter((r) => !skip.some((b) => sameRect(b, r)))
    .every((r) => {
      const axis = axisOf(r);
      const [lo, hi] = span(r, axis);
      const [c0, c1] = span(r, axis === "x" ? "y" : "x");
      const mid = (c0 + c1) / 2;
      const onWall = (a: number) =>
        inBuildingWall(doc, axis === "x" ? { x: a, y: mid } : { x: mid, y: a });
      const starters =
        Number(onWall(lo - 5 * unit)) + Number(onWall(hi + 5 * unit));
      return isBuildable(mm(hi - lo), starters);
    });
}

/** A shape's blocks: its runs, joints and end caps. */
const allBlocks = (shape: Shape & { caps?: Rect[] }) => {
  const { runs, joints, caps } = blocksIn(shape);
  return [...runs, ...joints, ...caps];
};

/**
 * Put a joint into an ö.Wall run and draw a new wall out of it: a corner at
 * the run's end, a T partway along.
 */
export function addJointWall(
  doc: Doc,
  spot: JointSpot,
  side: 1 | -1,
  length: number,
  panel: number,
): Op {
  if (length < panel - EPS) return fail("That wall is too short.");
  const shapes = docShapes(doc);
  const plan = planJoint(shapes, spot, panel, doc);
  if (!plan.ok) return fail(plan.error);
  const shape = shapes[spot.shapeIndex];
  const leg = legFrom(plan, plan.side ?? side, length);
  // The new wall only meets its own shape at the joint.
  const own = plan.rects.filter((r) => !sameRect(r, plan.joint));
  if (own.some((r) => ["edge", "overlap"].includes(contact(r, leg)))) {
    return fail("That would run into the rest of this wall.");
  }
  const rects = [...plan.rects, leg];
  const others = shapes.filter((s) => s !== shape);
  const problem =
    newProblem(shape.pieces, rects, others) ??
    intrudes(doc, allBlocks(shape), rects, others);
  if (problem) return fail(problem);
  const reached = others.filter(
    (s) => s.group === PARTITIONS && touches(rects, s.pieces),
  );
  if (reached.length) {
    return bridgeTo(doc, shapes, { shape, plan, leg }, reached, panel);
  }
  return rebuild(doc, shape.wallIds, PARTITIONS, rects, {
    shifts: plan.shifts,
    blocked: plan.blocked,
    caps: plan.caps,
  });
}

/**
 * A new wall that ends on the side of another ö.Wall's run: that run takes a
 * joint exactly where the wall lands, and the two walls become one. Both
 * joints must line up, else it says by how much they don't.
 */
function bridgeTo(
  doc: Doc,
  shapes: DocShape[],
  from: {
    shape: DocShape;
    plan: { ok: true } & JointPlan;
    leg: Rect;
  },
  reached: DocShape[],
  panel: number,
): Op {
  const { shape, plan, leg } = from;
  const far = reached[0];
  const hit = reached.length === 1 ? landing(leg, blocksIn(far).runs) : null;
  if (!hit) return fail(JOIN_ONLY);
  const axis = axisOf(hit.run);
  const [j0, j1] = span(leg, axis);
  const shapeIndex = shapes.indexOf(far);
  let there: ({ ok: true } & JointPlan) | null = null;
  let near = Infinity;
  // The joint goes in at the leg's start or its end, whichever way it grows.
  for (const at of [j0, j1]) {
    const tried = planJoint(
      shapes,
      { shapeIndex, run: hit.run, at, mode: "insert" },
      panel,
      doc,
    );
    if (!tried.ok) return fail(tried.error);
    const [k0, k1] = span(tried.joint, axis);
    const off = Math.abs(k0 - j0) + Math.abs(k1 - j1);
    if (off < near) {
      near = off;
      there = tried;
    }
  }
  if (!there || near > EPS) {
    return fail(
      "That wall doesn't line up with a joint spot on the wall it meets. Move its start along.",
    );
  }
  const rects = [...plan.rects, ...there.rects, leg];
  const own = [...plan.rects, ...there.rects].filter(
    (r) => !sameRect(r, plan.joint) && !sameRect(r, there.joint),
  );
  if (own.some((r) => ["edge", "overlap"].includes(contact(r, leg)))) {
    return fail("That would run into the rest of this wall.");
  }
  const others = shapes.filter((s) => s !== shape && s !== far);
  const problem =
    newProblem([...shape.pieces, ...far.pieces], rects, others) ??
    intrudes(doc, [...allBlocks(shape), ...allBlocks(far)], rects, others);
  if (problem) return fail(problem);
  // The joint goes where the wall lands, which needn't be on the far wall's
  // panel steps: then its panels either side wouldn't come out whole.
  if (
    !buildsWhole(doc, [...allBlocks(shape), ...allBlocks(far)], rects, [
      plan.joint,
      there.joint,
    ])
  ) {
    return fail(
      "The wall it meets can't take a joint there and keep its panels whole. Move the new wall along to line up with them.",
    );
  }
  if (others.some((s) => s.group === PARTITIONS && touches(rects, s.pieces))) {
    return fail(JOIN_ONLY);
  }
  return rebuild(doc, [...shape.wallIds, ...far.wallIds], PARTITIONS, rects, {
    shifts: [...plan.shifts, ...there.shifts],
    blocked: [...plan.blocked, ...there.blocked],
    caps: [...plan.caps, ...there.caps],
  });
}

/**
 * Put an end cap on the free end of an ö.Wall run: a joint with just that
 * run, past its last panel. New walls can then leave from either side of it.
 */
export function addCap(doc: Doc, spot: JointSpot, panel: number): Op {
  const shapes = docShapes(doc);
  const plan = planJoint(shapes, { ...spot, mode: "insert" }, panel, doc);
  if (!plan.ok) return fail(plan.error);
  const shape = shapes[spot.shapeIndex];
  if (shape.caps.some((c) => sameRect(c, plan.joint))) {
    return fail("That end already has an end cap.");
  }
  const others = shapes.filter((s) => s !== shape);
  const problem =
    newProblem(shape.pieces, plan.rects, others) ??
    intrudes(doc, allBlocks(shape), plan.rects, others);
  if (problem) return fail(problem);
  if (
    others.some((s) => s.group === PARTITIONS && touches(plan.rects, s.pieces))
  ) {
    return fail(JOIN_ONLY);
  }
  return rebuild(doc, shape.wallIds, PARTITIONS, plan.rects, {
    caps: [...plan.caps, plan.joint],
  });
}

/**
 * The doc with an end cap on a free end, and the cap's place in it: what a
 * wall started from that end leaves from. Nothing is changed in `doc`.
 */
export function withCap(doc: Doc, spot: JointSpot, panel: number) {
  const plan = planJoint(
    docShapes(doc),
    { ...spot, mode: "insert" },
    panel,
    doc,
  );
  if (!plan.ok) return { ok: false as const, error: plan.error };
  const capped = addCap(doc, spot, panel);
  if (!capped.ok) return { ok: false as const, error: capped.error };
  const shapes = docShapes(capped.doc);
  const shapeIndex = shapes.findIndex((s) =>
    s.caps.some((c) => sameRect(c, plan.joint)),
  );
  if (shapeIndex < 0) {
    return {
      ok: false as const,
      error: "That end has changed. Pick it again.",
    };
  }
  return {
    ok: true as const,
    doc: capped.doc,
    shapes,
    shapeIndex,
    cap: plan.joint,
  };
}

/**
 * Put an end cap on a free end and a new wall out of one side of it, as one
 * change: nothing is added if the wall can't be.
 */
export function addCapWall(
  doc: Doc,
  spot: JointSpot,
  out: JointSide,
  length: number,
  panel: number,
): Op {
  const capped = withCap(doc, spot, panel);
  if (!capped.ok) return fail(capped.error);
  return addJointWall(
    capped.doc,
    {
      shapeIndex: capped.shapeIndex,
      run: capped.cap,
      at: 0,
      mode: "existing",
      out,
    },
    out.side,
    length,
    panel,
  );
}

/**
 * Delete one run of an ö.Wall. A joint it leaves with one run or none goes
 * too, so the other wall ends where its panels end. A joint left between two
 * runs in line goes as well, and the run past it closes the gap, when its
 * far end is free to move.
 */
function deleteRun(
  doc: Doc,
  shapes: DocShape[],
  shape: DocShape,
  run: Rect,
): Op {
  const { runs, joints, caps } = blocksIn(shape);
  const rest = runs.filter((r) => !sameRect(r, run));
  // Its own end caps go with it.
  const keptCaps = caps.filter((c) => contact(c, run) !== "edge");
  const keptJoints: Rect[] = [];
  const shifts: Stretch[] = [];
  const moved = new Map<Rect, Rect>();
  const elsewhere = shapes.filter((s) => s !== shape).flatMap((s) => s.pieces);
  for (const j of joints) {
    if (contact(j, run) !== "edge") {
      keptJoints.push(j);
      continue;
    }
    const attached = rest.filter((r) => contact(r, j) === "edge");
    if (attached.length <= 1) continue;
    const [a, b] = attached;
    const axis = axisOf(a);
    const [j0, j1] = span(j, axis);
    const [a0] = span(a, axis);
    const [b0] = span(b, axis);
    // In line: the same way, one each side of the joint.
    const inLine =
      attached.length === 2 &&
      axisOf(b) === axis &&
      a0 < j0 !== b0 < j0 &&
      nearly(
        span(a, axis === "x" ? "y" : "x")[0],
        span(j, axis === "x" ? "y" : "x")[0],
      );
    if (!inLine) {
      keptJoints.push(j);
      continue;
    }
    // Close the gap from whichever side is free to move.
    const t = j1 - j0;
    const mover = attached.find((r) => {
      const [r0] = span(r, axis);
      const far: "lo" | "hi" = r0 >= j1 - EPS ? "hi" : "lo";
      const blocks = [
        ...rest.filter((x) => x !== r),
        ...joints.filter((x) => x !== j),
        ...keptCaps,
      ];
      const sideways = blocks.filter((x) => !attached.includes(x));
      return (
        isFree(endEdge(r, axis, far), [...elsewhere, ...blocks]) &&
        !sideways.some((x) => contact(x, r) !== "none")
      );
    });
    if (!mover) {
      return fail(
        "That would leave a joint in the middle of a straight wall, and neither side is free to close up. Shorten or delete a wall either side first.",
      );
    }
    const [m0, m1] = span(mover, axis);
    const by = m0 >= j1 - EPS ? -t : t;
    const [c0, c1] = span(mover, axis === "x" ? "y" : "x");
    moved.set(
      mover,
      axis === "x"
        ? { ...mover, x0: mover.x0 + by, x1: mover.x1 + by }
        : { ...mover, y0: mover.y0 + by, y1: mover.y1 + by },
    );
    shifts.push({ axis, c0, c1, from: m0, to: m1, by });
  }
  const rects = [
    ...rest.map((r) => moved.get(r) ?? r),
    ...keptJoints,
    ...keptCaps,
  ];
  return rebuild(doc, shape.wallIds, PARTITIONS, rects, {
    dropLost: true,
    shifts,
    caps: keptCaps,
  });
}

/** The runs that stretch when a run slides across, and how. */
interface Stretched {
  run: Rect;
  /** Which of its ends is on the joint, and moves. */
  moving: "lo" | "hi";
  /** Its length now, in drawing units. */
  length: number;
  /** Whether its far end is on a building wall, so can take a starter. */
  farOnWall: boolean;
}

/** What sliding a run across moves: the run, its joints, the runs they stretch. */
function slidePlan(
  doc: Doc,
  shapeIndex: number,
  run: Rect,
):
  | {
      ok: true;
      shape: DocShape;
      shapes: DocShape[];
      own: Rect;
      move: Axis;
      ends: Rect[];
      stretched: Stretched[];
      blocks: ReturnType<typeof blocksIn>;
    }
  | { ok: false; error: string } {
  const shapes = docShapes(doc);
  const shape = shapes[shapeIndex];
  if (!shape || shape.group !== PARTITIONS || !doc.scale) {
    return { ok: false, error: "That wall no longer exists." };
  }
  const blocks = blocksIn(shape);
  const { runs, joints } = blocks;
  const own = runs.find((r) => sameRect(r, run));
  if (!own) return { ok: false, error: "That wall no longer exists." };
  const move: Axis = axisOf(own) === "x" ? "y" : "x";
  const ends = joints.filter((j) => contact(j, own) === "edge");
  if (!ends.length) {
    return {
      ok: false,
      error: "Only an ö.Wall on a joint can be moved sideways.",
    };
  }
  const probe = fromMetres(doc.scale, 0.005);
  const stretched: Stretched[] = [];
  for (const r of runs) {
    if (r === own) continue;
    const on = ends.find((j) => contact(j, r) === "edge");
    if (!on) continue;
    if (axisOf(r) !== move) {
      return {
        ok: false,
        error:
          "The wall carrying straight on past the joint would have to move too. Move that one instead.",
      };
    }
    const [r0, r1] = span(r, move);
    const [, j1] = span(on, move);
    const moving = nearly(r0, j1) ? "lo" : "hi";
    // Just past its far end, in the middle of its thickness.
    const [k0, k1] = span(r, move === "x" ? "y" : "x");
    const far = moving === "lo" ? r1 + probe : r0 - probe;
    const mid = (k0 + k1) / 2;
    const past = move === "x" ? { x: far, y: mid } : { x: mid, y: far };
    stretched.push({
      run: r,
      moving,
      length: r1 - r0,
      farOnWall: inBuildingWall(doc, past),
    });
  }
  return { ok: true, shape, shapes, own, move, ends, stretched, blocks };
}

/** Whether every stretched run can still be built after a slide `by`. */
function slideBuildable(doc: Doc, stretched: Stretched[], by: number) {
  const mm = (u: number) => toMetres(doc.scale!, u) * 1000;
  return stretched.every((st) => {
    const length = st.length + (st.moving === "lo" ? -by : by);
    return length > EPS && isBuildable(mm(length), Number(st.farOnWall));
  });
}

/**
 * The nearest slide to `by` (drawing units, along the axis across the run)
 * that leaves every run it stretches buildable: to the mm when their far
 * ends are on building walls and so take starters, in panel steps when not.
 * Null when there's none within a panel or so.
 */
export function slideBy(
  doc: Doc,
  shapeIndex: number,
  run: Rect,
  by: number,
): number | null {
  const plan = slidePlan(doc, shapeIndex, run);
  if (!plan.ok || !doc.scale) return null;
  const units = (mm: number) => fromMetres(doc.scale!, mm / 1000);
  const want = Math.round(toMetres(doc.scale, by) * 1000);
  for (let d = 0; d <= PANEL_STEP_MM; d++) {
    for (const mm of d ? [want + d, want - d] : [want]) {
      if (slideBuildable(doc, plan.stretched, units(mm))) return units(mm);
    }
  }
  return null;
}

/**
 * Move an ö.Wall run sideways by `by` (along the axis across it), with the
 * joints on its ends, like dragging one side of an L in or out. The runs on
 * the other side of those joints stretch or shrink to follow, keeping their
 * far ends where they are, and each has to stay a length that can be built
 * (see `slideBy` for the nearest that does). A run carrying straight on
 * past a joint would have to move too, so that's refused.
 */
export function slideRun(
  doc: Doc,
  phase: Phase,
  shapeIndex: number,
  run: Rect,
  by: number,
): Op {
  const plan = slidePlan(doc, shapeIndex, run);
  if (!plan.ok) return fail(plan.error);
  const { shape, shapes, own, move, ends, stretched, blocks } = plan;
  if (isGroupLocked(phase, shape.group)) {
    return fail("These walls can't be changed now.");
  }
  if (Math.abs(by) < EPS) return ok(doc);
  if (!slideBuildable(doc, stretched, by)) {
    return fail("That would leave a wall that can't be built from panels.");
  }
  const { runs, joints, caps } = blocks;
  const shift = (r: Rect): Rect =>
    move === "x"
      ? { ...r, x0: r.x0 + by, x1: r.x1 + by }
      : { ...r, y0: r.y0 + by, y1: r.y1 + by };
  const lo = move === "x" ? "x0" : "y0";
  const hi = move === "x" ? "x1" : "y1";
  const rects = runs.map((r) => {
    if (r === own) return shift(r);
    const st = stretched.find((x) => x.run === r);
    if (!st) return r;
    // The end at the joint follows it; the far end stays.
    const next = { ...r };
    if (st.moving === "lo") next[lo] += by;
    else next[hi] += by;
    return next;
  });
  const movedJoints = joints.map((j) => (ends.includes(j) ? shift(j) : j));
  const movedCaps = caps.map((c) =>
    contact(c, own) === "edge" ? shift(c) : c,
  );
  const all = [...rects, ...movedJoints, ...movedCaps];
  const after = shapesOf(
    all.map((rect) => ({ rect, group: shape.group })),
    [shape.group],
  );
  if (after.length !== 1) return fail("That would split the wall in two.");
  const others = shapes.filter((s) => s !== shape);
  const problem = newProblem(shape.pieces, after[0].pieces, others);
  if (problem) return fail(problem);
  if (
    others.some(
      (s) => s.group === shape.group && touches(after[0].pieces, s.pieces),
    )
  ) {
    return fail(JOIN_ONLY);
  }
  const along: Axis = move === "x" ? "y" : "x";
  const [from, to] = span(own, along);
  const [c0, c1] = span(own, move);
  return rebuild(doc, shape.wallIds, shape.group, all, {
    shifts: [{ axis: along, c0, c1, from, to, by: 0, across: by }],
    caps: movedCaps,
  });
}
