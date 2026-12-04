import { AXIS_TOLERANCE, type Node, type Scale } from "@/lib/schema";
import type { Side, WallFaces } from "./faces";
import type { Doc, EditorOpening, EditorWall } from "./types";

export interface Vec {
  x: number;
  y: number;
}

/** Two points closer than this are the same point. */
export const EPS = 1e-3;
/** A wall within this many units of horizontal/vertical counts as axis-aligned. */
export const AXIS_EPS = AXIS_TOLERANCE;

export const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);

export function projectOnSegment(p: Vec, a: Vec, b: Vec) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t =
    len2 === 0
      ? 0
      : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  const point = { x: a.x + t * dx, y: a.y + t * dy };
  return { t, point, distance: dist(p, point) };
}

export function nodeMap(doc: Doc) {
  return new Map<string, Node>(doc.nodes.map((n) => [n.id, n]));
}

export function wallEnds(doc: Doc, wall: EditorWall): [Node, Node] | null {
  const nodes = nodeMap(doc);
  const a = nodes.get(wall.from);
  const b = nodes.get(wall.to);
  return a && b ? [a, b] : null;
}

export function wallLength(doc: Doc, wall: EditorWall) {
  const ends = wallEnds(doc, wall);
  return ends ? dist(ends[0], ends[1]) : 0;
}

export const isAxisAligned = (a: Vec, b: Vec) =>
  Math.abs(a.x - b.x) <= AXIS_EPS || Math.abs(a.y - b.y) <= AXIS_EPS;

export const toMetres = (scale: Scale, units: number) =>
  units * scale.metresPerUnit;

export const fromMetres = (scale: Scale, metres: number) =>
  metres / scale.metresPerUnit;

/**
 * The shortest wall allowed, in drawing units: a centimetre, but never so
 * short that its direction is lost inside AXIS_EPS (a wall within AXIS_EPS of
 * straight has to be clearly longer than that to say which way it runs).
 * Points closer together than this are treated as the same point.
 */
export function minWallLength(doc: Pick<Doc, "scale">) {
  return Math.max(2 * AXIS_EPS, doc.scale ? fromMetres(doc.scale, 0.01) : 0);
}

export function formatMetres(m: number) {
  return `${m.toFixed(2)} m`;
}

/** Whole millimetres with spaced thousands, like a plan's dimensions: "3 200". */
export function formatMmNumber(mm: number) {
  // A narrow no-break space, so a length never wraps across lines.
  return String(Math.round(mm)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

/** A length in metres, written in millimetres: "3 200 mm". */
export function formatMm(m: number) {
  return `${formatMmNumber(m * 1000)} mm`;
}

/** Openings on a wall, ordered along it. */
export function openingsOn(doc: Doc, wallId: string): EditorOpening[] {
  return doc.openings
    .filter((o) => o.wallId === wallId)
    .sort((a, b) => a.offset - b.offset);
}

/** The parts of a wall that are solid, i.e. not cut by a door or window. */
export function solidSpans(doc: Doc, wall: EditorWall, length: number) {
  const spans: [number, number][] = [];
  let cursor = 0;
  for (const o of openingsOn(doc, wall.id)) {
    if (o.offset > cursor + EPS) spans.push([cursor, o.offset]);
    cursor = Math.max(cursor, o.offset + o.width);
  }
  if (length > cursor + EPS) spans.push([cursor, length]);
  return spans;
}

/** What the view should frame: the walls if there are any, otherwise the underlay image. */
export function boundingBox(doc: Doc) {
  const points: Vec[] = doc.nodes.length
    ? doc.nodes
    : doc.underlay
      ? [
          { x: 0, y: 0 },
          { x: doc.underlay.width, y: doc.underlay.height },
        ]
      : [];
  if (points.length === 0) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

// ---------------------------------------------------------------- snapping

export interface Snap {
  point: Vec;
  /** `corner` and `face` are only offered when measuring, via `opts.faces`. */
  kind: "node" | "corner" | "wall" | "face" | "none";
  nodeId?: string;
  wallId?: string;
  side?: Side;
}

function insideOpening(doc: Doc, wallId: string, along: number) {
  return openingsOn(doc, wallId).some(
    (o) => along > o.offset + EPS && along < o.offset + o.width - EPS,
  );
}

/**
 * Snap a cursor position to the nearest node or wall within `radius`.
 *
 * With `ortho` and a `from` point (a wall being drawn), the result is first
 * constrained to the horizontal or vertical line through `from`, and walls are
 * only snapped where they cross that line. This is what keeps drawn walls at
 * right angles; with `ortho` off, drawing is free.
 *
 * With `faces`, the corners and faces of walls are snap targets too, so a
 * measurement can be taken along either side of a wall, not just its middle.
 */
export function snapPoint(
  doc: Doc,
  cursor: Vec,
  radius: number,
  opts: {
    from?: Vec | null;
    ortho?: boolean;
    faces?: Map<string, WallFaces>;
    /** With `faces`: also snap to face corners (default on). */
    corners?: boolean;
    /** Also snap to wall centrelines (default on). */
    centrelines?: boolean;
    /**
     * With `ortho`: a free end lands a whole number of `step`s from `from`,
     * counted after its first `offset` units.
     */
    grid?: { step: number; offset: number };
  } = {},
): Snap {
  const { from, ortho, faces, grid, corners = true, centrelines = true } = opts;
  let base = cursor;
  let axis: "h" | "v" | null = null;
  if (from && ortho) {
    if (Math.abs(cursor.x - from.x) >= Math.abs(cursor.y - from.y)) {
      base = { x: cursor.x, y: from.y };
      axis = "h";
    } else {
      base = { x: from.x, y: cursor.y };
      axis = "v";
    }
  }

  let bestNode: Node | null = null;
  let bestNodeDist = Infinity;
  for (const n of doc.nodes) {
    if (from && dist(n, from) < EPS) continue;
    const d = dist(n, base);
    if (d > radius || d >= bestNodeDist) continue;
    if (axis === "h" && Math.abs(n.y - from!.y) > AXIS_EPS) continue;
    if (axis === "v" && Math.abs(n.x - from!.x) > AXIS_EPS) continue;
    bestNode = n;
    bestNodeDist = d;
  }
  if (bestNode) {
    return {
      point: { x: bestNode.x, y: bestNode.y },
      kind: "node",
      nodeId: bestNode.id,
    };
  }

  if (faces && corners && axis === null) {
    let corner: Snap | null = null;
    let cornerDist = radius;
    for (const [wallId, f] of faces) {
      for (const side of ["left", "right"] as const) {
        for (const p of [f[side].start, f[side].end]) {
          const d = dist(p, base);
          if (d <= cornerDist) {
            corner = { point: p, kind: "corner", wallId, side };
            cornerDist = d;
          }
        }
      }
    }
    if (corner) return corner;
  }

  const nodes = nodeMap(doc);
  let best: Snap | null = null;
  let bestDist = Infinity;
  if (faces && axis === null) {
    for (const [wallId, f] of faces) {
      for (const side of ["left", "right"] as const) {
        const proj = projectOnSegment(base, f[side].start, f[side].end);
        if (proj.distance > radius || proj.distance >= bestDist) continue;
        best = { point: proj.point, kind: "face", wallId, side };
        bestDist = proj.distance;
      }
    }
  }
  for (const w of centrelines ? doc.walls : []) {
    const a = nodes.get(w.from);
    const b = nodes.get(w.to);
    if (!a || !b) continue;
    let point: Vec;
    let d: number;
    if (axis === null) {
      const proj = projectOnSegment(base, a, b);
      point = proj.point;
      d = proj.distance;
    } else if (axis === "h") {
      if (Math.abs(b.y - a.y) < 1e-9) continue;
      const t = (from!.y - a.y) / (b.y - a.y);
      if (t < 0 || t > 1) continue;
      point = { x: a.x + t * (b.x - a.x), y: from!.y };
      d = Math.abs(point.x - base.x);
    } else {
      if (Math.abs(b.x - a.x) < 1e-9) continue;
      const t = (from!.x - a.x) / (b.x - a.x);
      if (t < 0 || t > 1) continue;
      point = { x: from!.x, y: a.y + t * (b.y - a.y) };
      d = Math.abs(point.y - base.y);
    }
    if (d > radius || d >= bestDist) continue;
    if (insideOpening(doc, w.id, dist(a, point))) continue;
    best = { point, kind: "wall", wallId: w.id };
    bestDist = d;
  }
  if (best) return best;
  if (grid && axis) {
    const k = axis === "h" ? "x" : "y";
    const along = Math.abs(base[k] - from![k]) - grid.offset;
    const snapped = grid.offset + Math.round(along / grid.step) * grid.step;
    base = { ...base, [k]: from![k] + Math.sign(base[k] - from![k]) * snapped };
  }
  return { point: base, kind: "none" };
}

// ---------------------------------------------------------------- hit tests

export type Hit =
  | { kind: "node"; id: string }
  | { kind: "opening"; id: string }
  | { kind: "wall"; id: string }
  | null;

/** What is under the cursor. `k` is the zoom factor, so tolerances stay constant on screen. */
export function hitTest(
  doc: Doc,
  p: Vec,
  k: number,
  opts: { nodes?: boolean } = {},
): Hit {
  if (opts.nodes) {
    const r = 9 / k;
    let best: Node | null = null;
    let bestD = Infinity;
    for (const n of doc.nodes) {
      const d = dist(n, p);
      if (d <= r && d < bestD) {
        best = n;
        bestD = d;
      }
    }
    if (best) return { kind: "node", id: best.id };
  }

  const nodes = nodeMap(doc);
  let bestWall: EditorWall | null = null;
  let bestWallDist = Infinity;
  for (const w of doc.walls) {
    const a = nodes.get(w.from);
    const b = nodes.get(w.to);
    if (!a || !b) continue;
    const proj = projectOnSegment(p, a, b);
    const tol = Math.max(w.thickness / 2, 6 / k);
    if (proj.distance > tol) continue;

    const along = proj.t * dist(a, b);
    const opening = openingsOn(doc, w.id).find(
      (o) => along >= o.offset && along <= o.offset + o.width,
    );
    if (opening) return { kind: "opening", id: opening.id };

    if (proj.distance < bestWallDist) {
      bestWall = w;
      bestWallDist = proj.distance;
    }
  }
  if (bestWall) return { kind: "wall", id: bestWall.id };
  // Off the walls, a door is the whole quarter circle it sweeps.
  for (const o of doc.openings) {
    if (o.type === "door" && insideSwing(doorSwing(doc, o), p)) {
      return { kind: "opening", id: o.id };
    }
  }
  return null;
}

/**
 * Where a door hangs and the way it swings: the hinge, the free end of the
 * opening, the side it opens into (`n`), and the leaf's width. `sweep` is the
 * SVG arc flag for the arc from the free end round to the open leaf.
 */
export function doorSwing(
  doc: Doc,
  opening: Pick<
    EditorOpening,
    "wallId" | "offset" | "width" | "hinge" | "swing"
  >,
) {
  const wall = doc.walls.find((w) => w.id === opening.wallId);
  const geo = wall && pointOnWall(doc, wall, opening.offset);
  if (!geo) return null;
  const start = geo.point;
  const end = {
    x: start.x + geo.u.x * opening.width,
    y: start.y + geo.u.y * opening.width,
  };
  const atEnd = opening.hinge === "end";
  const back = opening.swing === "back";
  return {
    hinge: atEnd ? end : start,
    free: atEnd ? start : end,
    n: back ? { x: -geo.n.x, y: -geo.n.y } : geo.n,
    width: opening.width,
    // Either flip turns the arc the other way round; both turn it back.
    sweep: atEnd === back,
  };
}

/** Whether a point is inside the quarter circle a door sweeps. */
export function insideSwing(swing: ReturnType<typeof doorSwing>, p: Vec) {
  if (!swing) return false;
  const v = { x: p.x - swing.hinge.x, y: p.y - swing.hinge.y };
  if (Math.hypot(v.x, v.y) > swing.width) return false;
  const along = {
    x: (swing.free.x - swing.hinge.x) / swing.width,
    y: (swing.free.y - swing.hinge.y) / swing.width,
  };
  return (
    v.x * along.x + v.y * along.y >= 0 && v.x * swing.n.x + v.y * swing.n.y >= 0
  );
}

/** Nearest wall to a point, with the distance along it. For placing doors and windows. */
export function nearestWall(doc: Doc, p: Vec, tolerance: number) {
  const nodes = nodeMap(doc);
  let best: { wall: EditorWall; along: number; distance: number } | null = null;
  for (const w of doc.walls) {
    const a = nodes.get(w.from);
    const b = nodes.get(w.to);
    if (!a || !b) continue;
    const proj = projectOnSegment(p, a, b);
    if (proj.distance > tolerance + w.thickness / 2) continue;
    if (!best || proj.distance < best.distance) {
      best = { wall: w, along: proj.t * dist(a, b), distance: proj.distance };
    }
  }
  return best;
}

/** Position a point `along` a wall, plus the wall's unit direction and normal. */
export function pointOnWall(doc: Doc, wall: EditorWall, along: number) {
  const ends = wallEnds(doc, wall);
  if (!ends) return null;
  const [a, b] = ends;
  const len = dist(a, b);
  const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  return {
    a,
    b,
    length: len,
    u,
    n: { x: -u.y, y: u.x },
    point: { x: a.x + u.x * along, y: a.y + u.y * along },
  };
}

/**
 * True when the bodies of two straight walls overlap by more than a hair:
 * one runs through the other, or alongside it closer than their thicknesses
 * allow. Each body is the band `t` wide along its centre line, from end to
 * end. Walls that aren't north–south or east–west are never counted.
 */
export function bodiesOverlap(
  a1: Vec,
  a2: Vec,
  ta: number,
  b1: Vec,
  b2: Vec,
  tb: number,
) {
  const band = (p: Vec, q: Vec, t: number) => {
    if (!isAxisAligned(p, q)) return null;
    const flat = Math.abs(p.y - q.y) <= Math.abs(p.x - q.x);
    const mid = flat ? (p.y + q.y) / 2 : (p.x + q.x) / 2;
    const lo = flat ? Math.min(p.x, q.x) : Math.min(p.y, q.y);
    const hi = flat ? Math.max(p.x, q.x) : Math.max(p.y, q.y);
    return flat
      ? { x0: lo, x1: hi, y0: mid - t / 2, y1: mid + t / 2 }
      : { x0: mid - t / 2, x1: mid + t / 2, y0: lo, y1: hi };
  };
  const a = band(a1, a2, ta);
  const b = band(b1, b2, tb);
  if (!a || !b) return false;
  // Touching, like a wall ending on another's surface, isn't overlapping.
  const hair = 0.5;
  return (
    a.x0 < b.x1 - hair &&
    b.x0 < a.x1 - hair &&
    a.y0 < b.y1 - hair &&
    b.y0 < a.y1 - hair
  );
}

/** True when two collinear walls share a stretch longer than a hair. */
export function wallsOverlap(a1: Vec, a2: Vec, b1: Vec, b2: Vec) {
  const len = dist(a1, a2);
  if (len < EPS) return false;
  const u = { x: (a2.x - a1.x) / len, y: (a2.y - a1.y) / len };
  const off = (p: Vec) => Math.abs(u.x * (p.y - a1.y) - u.y * (p.x - a1.x));
  if (off(b1) > 0.05 || off(b2) > 0.05) return false;
  const along = (p: Vec) => u.x * (p.x - a1.x) + u.y * (p.y - a1.y);
  const lo = Math.max(0, Math.min(along(b1), along(b2)));
  const hi = Math.min(len, Math.max(along(b1), along(b2)));
  return hi - lo > 0.5;
}

/** Width of the ö.Wall door module, in mm, and of a new window or glass run. Glass sizes are in `glass.ts`. */
export const OPENING_PANEL_MM = 900;

/** Walls the user draws are built from panels in steps of this many mm. */
export const PANEL_STEP_MM = 150;

/** Solid wall a door panel needs on each side, in mm, so it has something to hang from. */
export const DOOR_RETURN_MM = 150;

/** Height of a door panel. Above it the wall carries on up to the ceiling. */
export const DOOR_HEIGHT_M = 2.1;

/**
 * Where a plan window starts above the floor; its head is at door height. The
 * plan doesn't give either, so these are assumed.
 */
export const WINDOW_SILL_M = 0.9;

/** Standard sizes, converted to drawing units when the scale is known. */
export function defaultOpeningWidth(
  type: "door" | "window",
  scale: Scale | null,
) {
  const metres = OPENING_PANEL_MM / 1000;
  return scale ? fromMetres(scale, metres) : type === "door" ? 50 : 80;
}
