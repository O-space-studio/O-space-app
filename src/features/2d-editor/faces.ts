import type { FaceSnapshot, WallSideName } from "@/lib/schema";
import { EPS, dist, nodeMap, openingsOn, toMetres, type Vec } from "./geometry";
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
 */

/** Corners further than this many half-thicknesses from the node are bevelled. */
const MITRE_LIMIT = 4;

/** One face of a wall, running in the wall's from → to direction. */
export interface Face {
  start: Vec;
  end: Vec;
}

export interface WallFaces {
  left: Face;
  right: Face;
  /** The wall's filled shape, including the wedges it shares at its nodes. */
  outline: Vec[];
}

const add = (a: Vec, b: Vec) => ({ x: a.x + b.x, y: a.y + b.y });
const scale = (a: Vec, k: number) => ({ x: a.x * k, y: a.y * k });
const cross = (a: Vec, b: Vec) => a.x * b.y - a.y * b.x;
const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y;

/** Unit direction of a wall from its `from` node to its `to` node. */
function direction(a: Vec, b: Vec): Vec {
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
  const s = cross({ x: p2.x - p1.x, y: p2.y - p1.y }, d2) / c;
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
      outline: [leftStart, leftEnd, b, rightEnd, rightStart, a],
    });
  }
  return result;
}

/** Length of a face along its wall. */
export function faceLength(doc: Doc, wall: EditorWall, face: Face) {
  const nodes = nodeMap(doc);
  const a = nodes.get(wall.from);
  const b = nodes.get(wall.to);
  if (!a || !b) return 0;
  const u = direction(a, b);
  return Math.max(
    0,
    dot({ x: face.end.x - face.start.x, y: face.end.y - face.start.y }, u),
  );
}

/**
 * The face as finishes see it, in metres: its length, the room height, and
 * where each opening sits along it. Null without a scale or ceiling height,
 * since finishes can't be placed then.
 */
export function faceSnapshot(
  doc: Doc,
  wall: EditorWall,
  face: Face,
): FaceSnapshot | null {
  if (!doc.scale || doc.ceilingHeightM === null) return null;
  const nodes = nodeMap(doc);
  const a = nodes.get(wall.from);
  const b = nodes.get(wall.to);
  if (!a || !b) return null;
  const u = direction(a, b);
  // How far along the centreline the face starts (negative on an outer corner).
  const shift = dot({ x: face.start.x - a.x, y: face.start.y - a.y }, u);
  // Rounded to the millimetre so saved files stay readable.
  const m = (units: number) =>
    Math.round(toMetres(doc.scale!, units) * 1000) / 1000;
  return {
    lengthM: m(faceLength(doc, wall, face)),
    heightM: doc.ceilingHeightM,
    openings: openingsOn(doc, wall.id).map((o) => ({
      id: o.id,
      from: m(o.offset - shift),
      to: m(o.offset + o.width - shift),
    })),
  };
}

/** Faces closer than this, in metres, count as unchanged. */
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

/** Whether the finishes on one side of a wall no longer match their face. */
export function needsRedo(
  doc: Doc,
  wall: EditorWall,
  side: WallSideName,
  faces: Map<string, WallFaces>,
) {
  const stored = wall.sides?.[side];
  if (!stored || stored.finishes.length === 0) return false;
  const face = faces.get(wall.id)?.[side];
  const now = face && faceSnapshot(doc, wall, face);
  return !now || !sameFace(now, stored.finishedAgainst);
}

/**
 * Which line of which wall both points lie on: one of its faces or its
 * centreline. Used to record what a scale measurement referred to.
 */
export function lineThrough(
  doc: Doc,
  faces: Map<string, WallFaces>,
  p: Vec,
  q: Vec,
): { wallId: string; along: WallSideName | "centre" } | null {
  const nodes = nodeMap(doc);
  const onSegment = (x: Vec, s: Vec, e: Vec) => {
    const len = dist(s, e);
    if (len < EPS) return false;
    const u = direction(s, e);
    const t = dot({ x: x.x - s.x, y: x.y - s.y }, u);
    const off = Math.abs(cross(u, { x: x.x - s.x, y: x.y - s.y }));
    return off < 0.01 && t > -0.01 && t < len + 0.01;
  };
  for (const w of doc.walls) {
    const f = faces.get(w.id);
    const a = nodes.get(w.from);
    const b = nodes.get(w.to);
    if (!f || !a || !b) continue;
    const lines: [WallSideName | "centre", Vec, Vec][] = [
      ["left", f.left.start, f.left.end],
      ["right", f.right.start, f.right.end],
      ["centre", a, b],
    ];
    for (const [along, s, e] of lines) {
      if (onSegment(p, s, e) && onSegment(q, s, e)) {
        return { wallId: w.id, along };
      }
    }
  }
  return null;
}

/** Plain-language description of what a measurement ran along. */
export function describeLine(
  line: { along?: WallSideName | "centre" } | null | undefined,
) {
  if (!line?.along) return "Between two points";
  return line.along === "centre"
    ? "Along the middle of a wall"
    : "Along one face of a wall";
}
