import type { FaceSnapshot, Facing, Surface } from "@/lib/schema";
import {
  AXIS_EPS,
  EPS,
  dist,
  nodeMap,
  openingsOn,
  projectOnSegment,
  toMetres,
  type Vec,
} from "./geometry";
import type { Doc, EditorWall } from "./types";

/**
 * Wall faces, computed from centrelines.
 *
 * Each wall is offset by half its thickness to either side. At every node the
 * walls meeting there are sorted by angle, and each neighbouring pair has its
 * facing offset lines intersected: that point is the corner where the two
 * faces meet. One rule covers free ends, L corners, T junctions and crossings.
 * Very sharp angles would make a long spike, so past MITRE_LIMIT the corner is
 * cut flat instead.
 *
 * Internally a face is the "left" or "right" one relative to the wall's
 * from → to direction. Nothing outside this file should care: everything
 * user-facing or saved names faces by compass direction (`facingOf`).
 */

/** Corners further than this many half-thicknesses from the node are bevelled. */
const MITRE_LIMIT = 4;

export type Side = "left" | "right";
export const SIDES: Side[] = ["left", "right"];

/** One face of a wall, running in the wall's from → to direction. */
export interface Face {
  start: Vec;
  end: Vec;
}

export interface WallFaces {
  left: Face;
  right: Face;
  /**
   * The wall's end faces, at its `from` and `to` ends: only where it ends
   * on its own, as a node no other wall shares. Where walls share a node,
   * their side faces meet there instead.
   */
  start?: Face;
  end?: Face;
  /** The wall's filled shape, including the wedges it shares at its nodes. */
  outline: Vec[];
}

const add = (a: Vec, b: Vec) => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a: Vec, b: Vec) => ({ x: a.x - b.x, y: a.y - b.y });
const scale = (a: Vec, k: number) => ({ x: a.x * k, y: a.y * k });
const cross = (a: Vec, b: Vec) => a.x * b.y - a.y * b.x;
const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y;

/** Unit direction from `a` to `b`. */
export function direction(a: Vec, b: Vec): Vec {
  const len = dist(a, b);
  return { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
}

/**
 * Unit normal pointing to a wall's left, as seen on screen (y grows downward)
 * by someone walking from → to.
 */
export const leftNormal = (u: Vec): Vec => ({ x: u.y, y: -u.x });

/** Where two lines cross, or null if they are parallel. */
function intersect(p1: Vec, d1: Vec, p2: Vec, d2: Vec): Vec | null {
  const c = cross(d1, d2);
  if (Math.abs(c) < 1e-9) return null;
  const s = cross(sub(p2, p1), d2) / c;
  return add(p1, scale(d1, s));
}

interface Ray {
  wall: EditorWall;
  /** Direction pointing away from the node, along the wall. */
  d: Vec;
  half: number;
  atFrom: boolean;
}

export function computeFaces(
  doc: Pick<Doc, "nodes" | "walls">,
): Map<string, WallFaces> {
  const nodes = nodeMap(doc as Doc);
  const corners = new Map<
    string,
    Partial<Record<"leftStart" | "leftEnd" | "rightStart" | "rightEnd", Vec>>
  >();
  const rays = new Map<string, Ray[]>();

  for (const w of doc.walls) {
    const a = nodes.get(w.from);
    const b = nodes.get(w.to);
    if (!a || !b || dist(a, b) < EPS) continue;
    const u = direction(a, b);
    const half = w.thickness / 2;
    corners.set(w.id, {});
    rays.set(a.id, [
      ...(rays.get(a.id) ?? []),
      { wall: w, d: u, half, atFrom: true },
    ]);
    rays.set(b.id, [
      ...(rays.get(b.id) ?? []),
      { wall: w, d: scale(u, -1), half, atFrom: false },
    ]);
  }

  for (const [nodeId, list] of rays) {
    const p = nodes.get(nodeId)!;
    const sorted = [...list].sort(
      (r, s) => Math.atan2(r.d.y, r.d.x) - Math.atan2(s.d.y, s.d.x),
    );
    sorted.forEach((ray, i) => {
      // The wedge between this ray and the next one round is bounded by this
      // ray's +perp face and the next ray's −perp face.
      const next = sorted[(i + 1) % sorted.length];
      const perpThis = { x: -ray.d.y, y: ray.d.x };
      const perpNext = { x: -next.d.y, y: next.d.x };
      const onThis = add(p, scale(perpThis, ray.half));
      const onNext = add(p, scale(perpNext, -next.half));

      let cornerThis = onThis;
      let cornerNext = onNext;
      if (next !== ray) {
        const hit = intersect(onThis, ray.d, onNext, next.d);
        const limit = MITRE_LIMIT * Math.max(ray.half, next.half);
        if (hit && dist(hit, p) <= limit) {
          cornerThis = hit;
          cornerNext = hit;
        }
      }

      // +perp of the outgoing direction is the wall's right side at its `from`
      // node and its left side at its `to` node.
      const own = corners.get(ray.wall.id)!;
      if (ray.atFrom) own.rightStart = cornerThis;
      else own.leftEnd = cornerThis;
      const other = corners.get(next.wall.id)!;
      if (next.atFrom) other.leftStart = cornerNext;
      else other.rightEnd = cornerNext;
    });
  }

  const result = new Map<string, WallFaces>();
  const alone = (nodeId: string) => (rays.get(nodeId)?.length ?? 0) === 1;
  for (const w of doc.walls) {
    const c = corners.get(w.id);
    const a = nodes.get(w.from);
    const b = nodes.get(w.to);
    if (!c || !a || !b) continue;
    const { leftStart, leftEnd, rightStart, rightEnd } = c;
    if (!leftStart || !leftEnd || !rightStart || !rightEnd) continue;
    result.set(w.id, {
      left: { start: leftStart, end: leftEnd },
      right: { start: rightStart, end: rightEnd },
      ...(alone(w.from)
        ? { start: { start: rightStart, end: leftStart } }
        : {}),
      ...(alone(w.to) ? { end: { start: leftEnd, end: rightEnd } } : {}),
      outline: [leftStart, leftEnd, b, rightEnd, rightStart, a],
    });
  }
  return result;
}

function wallDirection(doc: Doc, wall: EditorWall) {
  const nodes = nodeMap(doc);
  const a = nodes.get(wall.from);
  const b = nodes.get(wall.to);
  return a && b && dist(a, b) >= EPS ? { a, b, u: direction(a, b) } : null;
}

/** Which way one face of a wall looks on the drawing. */
export function facingOf(doc: Doc, wall: EditorWall, side: Side): Facing {
  const geo = wallDirection(doc, wall);
  const left = geo ? leftNormal(geo.u) : { x: 0, y: -1 };
  const n = side === "left" ? left : scale(left, -1);
  if (Math.abs(n.y) >= Math.abs(n.x)) return n.y < 0 ? "north" : "south";
  return n.x < 0 ? "west" : "east";
}

/** The unit direction a face looks in, on the drawing (+y is south). */
export function facingVector(facing: Facing): Vec {
  return {
    north: { x: 0, y: -1 },
    south: { x: 0, y: 1 },
    east: { x: 1, y: 0 },
    west: { x: -1, y: 0 },
  }[facing];
}

/** Length of a face along its wall. */
export function faceLength(doc: Doc, wall: EditorWall, face: Face) {
  const geo = wallDirection(doc, wall);
  return geo ? Math.max(0, dot(sub(face.end, face.start), geo.u)) : 0;
}

const onSegment = (p: Vec, s: Vec, e: Vec) => {
  const len = dist(s, e);
  if (len < EPS) return dist(p, s) < 0.01;
  const u = direction(s, e);
  const t = dot(sub(p, s), u);
  return Math.abs(cross(u, sub(p, s))) < 0.01 && t > -0.01 && t < len + 0.01;
};

/** The wall face a point lies on, if any. */
export function faceAt(doc: Doc, faces: Map<string, WallFaces>, p: Vec) {
  for (const w of doc.walls) {
    const f = faces.get(w.id);
    if (!f) continue;
    for (const side of SIDES) {
      if (onSegment(p, f[side].start, f[side].end)) {
        return { wall: w, side, face: f[side], facing: facingOf(doc, w, side) };
      }
    }
  }
  return null;
}

/**
 * Which line of which wall both points lie on: one of its faces (by compass
 * direction) or its centreline. Used to say what a measurement ran along.
 */
export function lineThrough(
  doc: Doc,
  faces: Map<string, WallFaces>,
  p: Vec,
  q: Vec,
): { wall: EditorWall; side?: Side; along: Facing | "centre" } | null {
  for (const w of doc.walls) {
    const f = faces.get(w.id);
    const geo = wallDirection(doc, w);
    if (!f || !geo) continue;
    for (const side of SIDES) {
      const { start, end } = f[side];
      if (onSegment(p, start, end) && onSegment(q, start, end)) {
        return { wall: w, side, along: facingOf(doc, w, side) };
      }
    }
    if (onSegment(p, geo.a, geo.b) && onSegment(q, geo.a, geo.b)) {
      return { wall: w, along: "centre" };
    }
  }
  return null;
}

/** Plain-language description of what a measurement ran along. */
export function describeLine(
  line: { along?: Facing | "centre" } | null | undefined,
) {
  if (!line?.along) return "Between two points";
  return line.along === "centre"
    ? "Along the middle of a wall"
    : `Along the ${line.along} face of a wall`;
}

/**
 * How far a new wall leaving `p` in direction `d` travels inside existing
 * walls before it comes out of a surface: half the thickness of the thickest
 * wall it crosses there. Zero in open space or when carrying straight on from
 * the end of a wall. Lengths users see are measured from that surface.
 */
export function exitOffset(doc: Doc, p: Vec, d: Vec) {
  const nodes = nodeMap(doc);
  let offset = 0;
  for (const w of doc.walls) {
    const a = nodes.get(w.from);
    const b = nodes.get(w.to);
    if (!a || !b || dist(a, b) < EPS) continue;
    if (projectOnSegment(p, a, b).distance > EPS) continue;
    const across = Math.abs(dot(direction(a, b), d)) < 0.5;
    if (across) offset = Math.max(offset, w.thickness / 2);
  }
  return offset;
}

/**
 * `exitOffset` counting only walls from the floor plan. Walls the user draws
 * are built from panels measured along their centrelines, so only an existing
 * building wall shortens them, by however far they would reach inside it.
 */
export const buildingOffset = (doc: Doc, p: Vec, d: Vec) =>
  exitOffset(
    { ...doc, walls: doc.walls.filter((w) => w.origin === "imported") },
    p,
    d,
  );

// ---------------------------------------------------------------- surfaces

/** Which face of a wall: one of its sides, or the end at its `from` or `to`. */
export type FaceSide = Side | "start" | "end";

/**
 * A straight stretch of wall face, made of one or more faces that meet end to
 * end. Same coordinates as a saved `Surface`, plus which faces it is made of.
 */
export interface SurfaceGeo {
  runs: Surface["runs"];
  at: number;
  from: number;
  to: number;
  facing: Facing;
  parts: { wall: EditorWall; side: FaceSide }[];
}

/** Coordinates closer than this, in drawing units, are the same. */
const SAME_UNITS = 0.01;

/** The compass direction of a unit vector along x or y (+y is south). */
const facingAlong = (d: Vec): Facing =>
  Math.abs(d.y) >= Math.abs(d.x)
    ? d.y < 0
      ? "north"
      : "south"
    : d.x < 0
      ? "west"
      : "east";

interface Box {
  wall: EditorWall;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The material of each straight wall, as the box around its filled shape. */
function boxesOf(doc: Doc, faces: Map<string, WallFaces>): Box[] {
  return doc.walls.flatMap((wall) => {
    const geo = wallDirection(doc, wall);
    const f = faces.get(wall.id);
    if (!geo || !f) return [];
    const straight =
      Math.abs(geo.a.x - geo.b.x) <= AXIS_EPS ||
      Math.abs(geo.a.y - geo.b.y) <= AXIS_EPS;
    if (!straight) return [];
    const xs = f.outline.map((p) => p.x);
    const ys = f.outline.map((p) => p.y);
    return [
      {
        wall,
        x0: Math.min(...xs),
        y0: Math.min(...ys),
        x1: Math.max(...xs),
        y1: Math.max(...ys),
      },
    ];
  });
}

/**
 * A wall face, cut wherever another wall's material lies right against it,
 * on the side it faces: a wall butting into it (an ö.Wall drawn out from a
 * plan wall's face, a T's stem), the end of a wall that runs on into the
 * next, or a wall lying alongside it. No one sees or finishes those parts.
 */
function cutWhereCovered(
  wall: EditorWall,
  piece: SurfaceGeo,
  boxes: Box[],
): SurfaceGeo[] {
  const [along, across] =
    piece.runs === "east-west" ? (["x", "y"] as const) : (["y", "x"] as const);
  // Just in front of the face.
  const front = piece.at + facingVector(piece.facing)[across] * SAME_UNITS;
  const gaps: [number, number][] = [];
  for (const box of boxes) {
    if (box.wall === wall) continue;
    const [c0, c1] = across === "x" ? [box.x0, box.x1] : [box.y0, box.y1];
    if (front <= c0 || front >= c1) continue;
    const [lo, hi] = along === "x" ? [box.x0, box.x1] : [box.y0, box.y1];
    if (hi <= piece.from + EPS || lo >= piece.to - EPS) continue;
    gaps.push([lo, hi]);
  }
  if (gaps.length === 0) return [piece];
  gaps.sort((g, h) => g[0] - h[0]);
  const cut: SurfaceGeo[] = [];
  let from = piece.from;
  for (const [lo, hi] of gaps) {
    if (lo - from >= EPS) {
      cut.push({ ...piece, from, to: lo, parts: [...piece.parts] });
    }
    from = Math.max(from, hi);
  }
  if (piece.to - from >= EPS) {
    cut.push({ ...piece, from, parts: [...piece.parts] });
  }
  return cut;
}

/**
 * Every surface in the layout. Two faces join when they lie on the same line,
 * face the same way, and one ends exactly where the next begins: the end of
 * one wall and the side of the next, at an L drawn as two blocks, make one
 * surface round the outside. Where another wall lies against a face, that
 * part isn't a surface (`cutWhereCovered`), so faces either side of it don't
 * join.
 */
export function computeSurfaces(
  doc: Doc,
  faces: Map<string, WallFaces>,
): SurfaceGeo[] {
  const pieces: SurfaceGeo[] = [];
  const boxes = boxesOf(doc, faces);
  for (const w of doc.walls) {
    const f = faces.get(w.id);
    const geo = wallDirection(doc, w);
    if (!f || !geo) continue;
    const runs: Surface["runs"] =
      Math.abs(geo.a.y - geo.b.y) <= AXIS_EPS ? "east-west" : "north-south";
    const [along, across] = runs === "east-west" ? ["x", "y"] : ["y", "x"];
    const straight =
      Math.abs(geo.a[across as "y"] - geo.b[across as "y"]) <= AXIS_EPS;
    const add = (
      { start, end }: Face,
      side: FaceSide,
      facing: Facing,
      lineRuns: Surface["runs"],
    ) => {
      const [on, off] = lineRuns === runs ? [along, across] : [across, along];
      const lo = Math.min(start[on as "x"], end[on as "x"]);
      const hi = Math.max(start[on as "x"], end[on as "x"]);
      if (hi - lo < EPS) return;
      const piece: SurfaceGeo = {
        runs: lineRuns,
        at: (start[off as "y"] + end[off as "y"]) / 2,
        from: lo,
        to: hi,
        facing,
        parts: [{ wall: w, side }],
      };
      pieces.push(...(straight ? cutWhereCovered(w, piece, boxes) : [piece]));
    };
    for (const side of SIDES) add(f[side], side, facingOf(doc, w, side), runs);
    // A crooked wall's ends aren't surfaces anyone finishes.
    if (!straight) continue;
    const endRuns = runs === "east-west" ? "north-south" : "east-west";
    if (f.start) add(f.start, "start", facingAlong(scale(geo.u, -1)), endRuns);
    if (f.end) add(f.end, "end", facingAlong(geo.u), endRuns);
  }

  const key = (s: SurfaceGeo) => `${s.runs}|${s.facing}`;
  pieces.sort(
    (p, q) => key(p).localeCompare(key(q)) || p.at - q.at || p.from - q.from,
  );
  const merged: SurfaceGeo[] = [];
  for (const piece of pieces) {
    const last = merged.at(-1);
    if (
      last &&
      key(last) === key(piece) &&
      Math.abs(last.at - piece.at) < SAME_UNITS &&
      // Meeting end to end, or overlapping: walls flush on one line.
      piece.from <= last.to + SAME_UNITS
    ) {
      last.to = Math.max(last.to, piece.to);
      last.parts.push(...piece.parts);
    } else {
      merged.push({ ...piece, parts: [...piece.parts] });
    }
  }
  return merged;
}

/** The current surface at the same place as a saved one, if it still exists. */
export function matchSurface(
  saved: Pick<Surface, "runs" | "facing" | "at" | "from" | "to">,
  surfaces: SurfaceGeo[],
) {
  return surfaces.find(
    (s) =>
      s.runs === saved.runs &&
      s.facing === saved.facing &&
      Math.abs(s.at - saved.at) < SAME_UNITS &&
      Math.abs(s.from - saved.from) < SAME_UNITS &&
      Math.abs(s.to - saved.to) < SAME_UNITS,
  );
}

/**
 * A surface as finishes see it, in metres: its length, the room height, and
 * where each opening sits along it from its west or north end. Null without a
 * scale or ceiling height, since finishes can't be placed then.
 */
export function surfaceSnapshot(
  doc: Doc,
  surface: SurfaceGeo,
): FaceSnapshot | null {
  if (!doc.scale || doc.ceilingHeightM === null) return null;
  // Rounded to the millimetre so saved files stay readable.
  const m = (units: number) =>
    Math.round(toMetres(doc.scale!, units) * 1000) / 1000;
  const along = surface.runs === "east-west" ? "x" : "y";
  const openings = surface.parts.flatMap(({ wall, side }) => {
    // A wall's end holds none of its doors and windows.
    if (side === "start" || side === "end") return [];
    const geo = wallDirection(doc, wall);
    if (!geo) return [];
    return openingsOn(doc, wall.id).map((o) => {
      const p = add(geo.a, scale(geo.u, o.offset))[along];
      const q = add(geo.a, scale(geo.u, o.offset + o.width))[along];
      return {
        id: o.id,
        from: m(Math.min(p, q) - surface.from),
        to: m(Math.max(p, q) - surface.from),
      };
    });
  });
  const lengthM = m(surface.to - surface.from);
  return {
    lengthM,
    heightM: doc.ceilingHeightM,
    // A face cut where another wall butts into it holds only its own share
    // of the wall's openings.
    openings: openings
      .filter((o) => o.to > 0 && o.from < lengthM)
      .map((o) => ({
        ...o,
        from: Math.max(0, o.from),
        to: Math.min(lengthM, o.to),
      }))
      .sort((p, q) => p.from - q.from),
  };
}

/** Surfaces closer than this, in metres, count as unchanged. */
const SAME_M = 0.005;

export function sameFace(a: FaceSnapshot, b: FaceSnapshot) {
  const near = (x: number, y: number) => Math.abs(x - y) <= SAME_M;
  return (
    near(a.lengthM, b.lengthM) &&
    near(a.heightM, b.heightM) &&
    a.openings.length === b.openings.length &&
    a.openings.every((o, i) => {
      const p = b.openings[i];
      return o.id === p.id && near(o.from, p.from) && near(o.to, p.to);
    })
  );
}

/**
 * Whether a saved surface's finishes need redoing: the surface is gone (it was
 * cut, shortened or extended), or it has changed since they were placed.
 */
export function surfaceNeedsRedo(
  doc: Doc,
  saved: Surface,
  surfaces: SurfaceGeo[],
) {
  if (saved.finishes.length === 0) return false;
  const now = matchSurface(saved, surfaces);
  const snapshot = now && surfaceSnapshot(doc, now);
  return !snapshot || !sameFace(snapshot, saved.finishedAgainst);
}

/**
 * The saved surfaces whose finishes are still shown: the only ones to price.
 */
export function shownSurfaces(doc: Doc) {
  const current = computeSurfaces(doc, computeFaces(doc));
  return doc.surfaces.filter((s) => !surfaceNeedsRedo(doc, s, current));
}

/**
 * Clear distances across the rooms either side of a wall: from each of its
 * faces to the nearest parallel surface facing it that overlaps the wall.
 * `side` is -1 for the west (or north) side and 1 for the east (or south).
 * Sides with nothing opposite are left out.
 */
export function clearances(
  doc: Doc,
  wall: EditorWall,
  faces: Map<string, WallFaces>,
  surfaces: SurfaceGeo[],
): { from: Vec; to: Vec; units: number; side: -1 | 1 }[] {
  const geo = wallDirection(doc, wall);
  const f = faces.get(wall.id);
  if (!geo || !f) return [];
  const northSouth = Math.abs(geo.a.x - geo.b.x) <= AXIS_EPS;
  const [across, along] = northSouth
    ? (["x", "y"] as const)
    : (["y", "x"] as const);
  const runs: Surface["runs"] = northSouth ? "north-south" : "east-west";
  const lo = Math.min(geo.a[along], geo.b[along]);
  const hi = Math.max(geo.a[along], geo.b[along]);
  const faceAt = SIDES.map((side) => f[side].start[across]);
  const near = Math.min(...faceAt);
  const far = Math.max(...faceAt);
  const point = (a: number, b: number): Vec =>
    northSouth ? { x: a, y: b } : { x: b, y: a };

  const result: { from: Vec; to: Vec; units: number; side: -1 | 1 }[] = [];
  for (const [mine, sign, facing] of [
    [near, -1, northSouth ? "east" : "south"],
    [far, 1, northSouth ? "west" : "north"],
  ] as const) {
    let best: { at: number; mid: number } | null = null;
    for (const s of surfaces) {
      if (s.runs !== runs || s.facing !== facing) continue;
      if ((s.at - mine) * sign <= EPS) continue;
      const overlap = Math.min(hi, s.to) - Math.max(lo, s.from);
      if (overlap <= EPS) continue;
      if (best && Math.abs(s.at - mine) >= Math.abs(best.at - mine)) continue;
      best = { at: s.at, mid: (Math.max(lo, s.from) + Math.min(hi, s.to)) / 2 };
    }
    if (best) {
      result.push({
        from: point(best.at, best.mid),
        to: point(mine, best.mid),
        units: Math.abs(mine - best.at),
        side: sign,
      });
    }
  }
  return result;
}
