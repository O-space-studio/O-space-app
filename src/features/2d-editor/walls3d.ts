import type { Facing, Floor } from "@/lib/schema";
import {
  computeFaces,
  computeSurfaces,
  facingVector,
  matchSurface,
  surfaceNeedsRedo,
  type SurfaceGeo,
} from "./faces";
import {
  DOOR_HEIGHT_M,
  WINDOW_SILL_M,
  EPS,
  boundingBox,
  dist,
  openingsOn,
  solidSpans,
  wallEnds,
  type Vec,
} from "./geometry";
import type { Doc, Origin } from "./types";

/**
 * The layout as the 3D view draws it, in metres. The 3D axes are x = east,
 * y = up and z = south, with the layout centred on the origin.
 */

/** Bare walls, when the plan doesn't pick a paint. */
export const WHITE_PAINT = "#f3f1ec";
/** The top of an O.space wall in 3D, and its swatch in the 3D legend. */
export const OWALL_TOP_COLOR = "#717850";
/** Used when the plan doesn't pick a floor. */
export const DEFAULT_FLOOR: Floor = { color: "#d9d2c6", pattern: "plain" };

/** Finishes float this far off their face so they don't flicker into it. */
const FINISH_GAP_M = 0.001;

/** A piece of wall: a floor outline (x, z) raised from `bottom` to `top`. */
export interface Prism {
  outline: Vec[];
  bottom: number;
  top: number;
  glass: boolean;
  origin: Origin;
}

/** One finish rectangle: corners in 3D, wound to face out, with UVs in metres. */
export interface Quad {
  positions: [number, number, number][];
  uvs: [number, number][];
}

export type FinishQuad = Quad & { material: string };

/** A pane of glass, as a light source: daylight comes in through it. */
export interface Window {
  /** The opening it fills. */
  id: string;
  /** Plan windows open (a sash slides into the wall); the user's glass panels don't. */
  openable: boolean;
  /** Middle of the pane, in 3D. */
  centre: [number, number, number];
  /** One way out of the pane, horizontal; light goes both ways. */
  normal: [number, number, number];
  /** Along the wall, horizontal. */
  along: [number, number, number];
  width: number;
  height: number;
  /** Half the wall's thickness: how far the pane's faces are from `centre`. */
  depth: number;
}

/** A closed door filling a door opening. */
export interface Door {
  id: string;
  /** Middle of the opening at floor level, in 3D. */
  base: [number, number, number];
  /** Along the wall, horizontal. */
  along: [number, number, number];
  width: number;
  height: number;
  /** The wall's thickness, which the frame lines. */
  thickness: number;
  /** Catalogue material id, or none for white paint. */
  finish?: string;
  /** The end it hangs from, and the side it opens into, as on the plan. */
  hinge?: "start" | "end";
  swing?: "front" | "back";
}

export interface Scene3D {
  prisms: Prism[];
  windows: Window[];
  doors: Door[];
  finishes: FinishQuad[];
  /** Saved finishes whose wall face has changed, so they aren't shown. */
  stale: number;
  /** Half the layout's extent, to frame the camera. */
  radius: number;
  /** The layout's extent east–west and north–south, centred on the origin. */
  size: [number, number];
}

/** The part of a polygon where `t(p)` lies between `lo` and `hi`. */
function clip(poly: Vec[], t: (p: Vec) => number, lo: number, hi: number) {
  const cut = (pts: Vec[], keep: (v: number) => boolean, edge: number) =>
    pts.flatMap((p, i) => {
      const q = pts[(i + 1) % pts.length];
      const out: Vec[] = keep(t(p)) ? [p] : [];
      if (keep(t(p)) !== keep(t(q))) {
        const k = (edge - t(p)) / (t(q) - t(p));
        out.push({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k });
      }
      return out;
    });
  let out = poly;
  if (Number.isFinite(lo)) out = cut(out, (v) => v >= lo, lo);
  if (Number.isFinite(hi)) out = cut(out, (v) => v <= hi, hi);
  return out;
}

/** Recent scenes, by the plan fields a build reads. Plans are never edited in place, so equal references mean the same scene. */
const scenes: { key: unknown[]; scene: Scene3D | null }[] = [];

/**
 * The plan in 3D, reused while its walls, openings and finishes stay put;
 * callers must not change it. `lowPlan` cuts the plan's walls down to half
 * the ceiling height, so the walls being finished are easy to see over them.
 */
export function buildScene(doc: Doc, lowPlan = false): Scene3D | null {
  const key = [
    doc.nodes,
    doc.walls,
    doc.openings,
    doc.surfaces,
    doc.scale,
    doc.ceilingHeightM,
    doc.underlay,
    lowPlan,
  ];
  const hit = scenes.find((c) => c.key.every((v, i) => v === key[i]));
  if (hit) return hit.scene;
  const scene = makeScene(doc, lowPlan);
  // 4: the 3D view (low plan or not) and the analysis alternate.
  scenes.unshift({ key, scene });
  scenes.length = Math.min(scenes.length, 4);
  return scene;
}

function makeScene(doc: Doc, lowPlan: boolean): Scene3D | null {
  const { scale, ceilingHeightM: height } = doc;
  const box = boundingBox(doc);
  if (!scale || height === null || !box) return null;
  const m = scale.metresPerUnit;
  const cx = ((box.minX + box.maxX) / 2) * m;
  const cz = ((box.minY + box.maxY) / 2) * m;
  /** Drawing units to 3D floor coordinates (x, z), as a Vec. */
  const floor = (p: Vec): Vec => ({ x: p.x * m - cx, y: p.y * m - cz });

  const faces = computeFaces(doc);
  const prisms: Prism[] = [];
  const windows: Window[] = [];
  const doors: Door[] = [];
  for (const wall of doc.walls) {
    const ends = wallEnds(doc, wall);
    const shape = faces.get(wall.id)?.outline;
    if (!ends || !shape) continue;
    const [a, b] = ends;
    const length = dist(a, b);
    const u = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    const t = (p: Vec) => (p.x - a.x) * u.x + (p.y - a.y) * u.y;
    const pane = (
      id: string,
      openable: boolean,
      from: number,
      to: number,
      bottom: number,
      top: number,
    ) => {
      const mid = floor({
        x: a.x + (u.x * (from + to)) / 2,
        y: a.y + (u.y * (from + to)) / 2,
      });
      windows.push({
        id,
        openable,
        centre: [mid.x, (bottom + top) / 2, mid.y],
        normal: [u.y, 0, -u.x],
        along: [u.x, 0, u.y],
        width: (to - from) * m,
        height: top - bottom,
        depth: (wall.thickness / 2) * m,
      });
    };
    const add = (
      from: number,
      to: number,
      bottom: number,
      top: number,
      glass = false,
    ) => {
      if (lowPlan && wall.origin === "imported")
        top = Math.min(top, height / 2);
      if (top - bottom < 0.001) return;
      // Wall ends keep their mitred corners; only cuts at openings are square.
      const lo = from <= EPS ? -Infinity : from;
      const hi = to >= length - EPS ? Infinity : to;
      const outline = clip(shape, t, lo, hi).map(floor);
      if (outline.length >= 3) {
        prisms.push({ outline, bottom, top, glass, origin: wall.origin });
      }
    };

    for (const [from, to] of solidSpans(doc, wall, length)) {
      add(from, to, 0, height);
    }
    for (const o of openingsOn(doc, wall.id)) {
      const [from, to] = [o.offset, o.offset + o.width];
      const head = Math.min(DOOR_HEIGHT_M, height);
      if (o.type === "door") {
        add(from, to, head, height);
        const mid = floor({
          x: a.x + (u.x * (from + to)) / 2,
          y: a.y + (u.y * (from + to)) / 2,
        });
        doors.push({
          id: o.id,
          base: [mid.x, 0, mid.y],
          along: [u.x, 0, u.y],
          width: (to - from) * m,
          height: head,
          thickness: wall.thickness * m,
          finish: o.finish,
          hinge: o.hinge,
          swing: o.swing,
        });
      } else if (o.origin === "user") {
        add(from, to, 0, height, true);
        pane(o.id, false, from, to, 0, height);
      } else {
        // The 3D view draws its sash, since it slides open.
        add(from, to, 0, Math.min(WINDOW_SILL_M, head));
        pane(o.id, true, from, to, Math.min(WINDOW_SILL_M, head), head);
        add(from, to, head, height);
      }
    }
  }

  const surfaces = computeSurfaces(doc, faces);
  const finishes: FinishQuad[] = [];
  let stale = 0;
  for (const saved of doc.surfaces) {
    if (saved.finishes.length === 0) continue;
    if (surfaceNeedsRedo(doc, saved, surfaces)) {
      stale++;
      continue;
    }
    // On the plan's own walls, a finish is cut down with the wall when the
    // plan's walls are lowered.
    const onPlan =
      lowPlan &&
      !!matchSurface(saved, surfaces)?.parts.some(
        (p) => p.wall.origin === "imported",
      );
    for (const f of saved.finishes) {
      const top = onPlan ? Math.min(f.top, height / 2) : f.top;
      if (top - f.bottom < 0.001) continue;
      finishes.push({
        material: f.material,
        ...faceRect(doc, saved, { ...f, top }, FINISH_GAP_M)!,
      });
    }
  }

  const radius =
    (Math.max(box.maxX - box.minX, box.maxY - box.minY) * m) / 2 || 1;
  const size: [number, number] = [
    (box.maxX - box.minX) * m,
    (box.maxY - box.minY) * m,
  ];
  return { prisms, windows, doors, finishes, stale, radius, size };
}

/** A point in drawing units to the 3D floor (x, z) in metres, centred like `buildScene`. */
export function toFloor(doc: Doc, p: Vec): Vec | null {
  const box = boundingBox(doc);
  if (!doc.scale || !box) return null;
  const m = doc.scale.metresPerUnit;
  return {
    x: (p.x - (box.minX + box.maxX) / 2) * m,
    y: (p.y - (box.minY + box.maxY) / 2) * m,
  };
}

/** The 3D floor (x, z) in metres back to drawing units. */
export function fromFloor(doc: Doc, p: Vec): Vec | null {
  const box = boundingBox(doc);
  if (!doc.scale || !box) return null;
  const m = doc.scale.metresPerUnit;
  return {
    x: p.x / m + (box.minX + box.maxX) / 2,
    y: p.y / m + (box.minY + box.maxY) / 2,
  };
}

type Place = Pick<SurfaceGeo, "runs" | "facing" | "at" | "from">;

/**
 * A rectangle on a wall face, in 3D. `from`/`to` run along the face from its
 * west or north end and `bottom`/`top` are heights, all in metres; `gap`
 * lifts it off the face.
 */
export function faceRect(
  doc: Doc,
  place: Place,
  rect: { from: number; to: number; bottom: number; top: number },
  gap: number,
): Quad | null {
  const box = boundingBox(doc);
  if (!doc.scale || !box) return null;
  const m = doc.scale.metresPerUnit;
  const cx = ((box.minX + box.maxX) / 2) * m;
  const cz = ((box.minY + box.maxY) / 2) * m;
  const n = facingVector(place.facing);
  const eastWest = place.runs === "east-west";
  const across = place.at * m + gap * (eastWest ? n.y : n.x);
  const point = (along: number, y: number): [number, number, number] =>
    eastWest
      ? [place.from * m + along - cx, y, across - cz]
      : [across - cx, y, place.from * m + along - cz];
  const corners: [number, number][] = [
    [rect.from, rect.bottom],
    [rect.to, rect.bottom],
    [rect.to, rect.top],
    [rect.from, rect.top],
  ];
  // Faces looking north or east see `along` running to their left, so the
  // winding flips to keep the front side outward, and the texture is
  // mirrored back so it reads left to right.
  const flip = place.facing === "north" || place.facing === "east";
  const order = flip ? [1, 0, 3, 2] : [0, 1, 2, 3];
  return {
    positions: order.map((i) => point(...corners[i])),
    uvs: order.map((i) => [
      flip ? -corners[i][0] : corners[i][0],
      corners[i][1],
    ]),
  };
}

/** The whole of a wall face, floor to ceiling, just off it: for highlighting. */
export function wholeFace(doc: Doc, surface: SurfaceGeo) {
  if (!doc.scale || doc.ceilingHeightM === null) return null;
  const length = (surface.to - surface.from) * doc.scale.metresPerUnit;
  return faceRect(
    doc,
    surface,
    { from: 0, to: length, bottom: 0, top: doc.ceilingHeightM },
    0.004,
  );
}

/** Which way a hit face looks, from its 3D normal. Null for tops and floors. */
function facingFrom(nx: number, ny: number, nz: number): Facing | null {
  if (Math.abs(ny) > 0.5) return null;
  if (Math.abs(nz) >= Math.abs(nx)) return nz < 0 ? "north" : "south";
  return nx < 0 ? "west" : "east";
}

/**
 * The wall face under a click in the 3D view: `point` and `normal` are the
 * hit's world position and face normal. Null if nothing matches.
 */
export function surfaceAtHit(
  doc: Doc,
  point: [number, number, number],
  normal: [number, number, number],
): SurfaceGeo | null {
  const box = boundingBox(doc);
  const facing = facingFrom(...normal);
  if (!doc.scale || !box || !facing) return null;
  const m = doc.scale.metresPerUnit;
  const x = (point[0] + ((box.minX + box.maxX) / 2) * m) / m;
  const y = (point[2] + ((box.minY + box.maxY) / 2) * m) / m;
  const runs =
    facing === "north" || facing === "south" ? "east-west" : "north-south";
  const [along, across] = runs === "east-west" ? [x, y] : [y, x];
  // A click can land on a finish, a little proud of the face.
  const near = 0.02 / m;
  const candidates = computeSurfaces(doc, computeFaces(doc)).filter(
    (s) =>
      s.runs === runs &&
      s.facing === facing &&
      Math.abs(s.at - across) < near &&
      along > s.from - near &&
      along < s.to + near,
  );
  return (
    candidates.sort(
      (p, q) => Math.abs(p.at - across) - Math.abs(q.at - across),
    )[0] ?? null
  );
}
