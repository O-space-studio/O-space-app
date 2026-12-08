import { gridFor, type Grid } from "./airflow";
import { dividerCells, rooms as analysisRooms } from "./analysis";
import {
  computeFaces,
  computeSurfaces,
  facingVector,
  matchSurface,
  type SurfaceGeo,
} from "./faces";
import { paintSurface } from "./ops";
import type { Vec } from "./geometry";
import {
  describeRooms,
  type RoomDivider,
  type RoomInfo,
  type RoomTag,
} from "./roomTypes";
import type { Doc } from "./types";
import {
  DEFAULT_FLOOR,
  faceRect,
  fromFloor,
  toFloor,
  type Quad,
} from "./walls3d";
import type { Floor } from "@/lib/schema";

/**
 * Rooms aren't stored in the layout. They're found from the walls: the open
 * floor inside the building, split wherever a wall, door or window is, and
 * along any room boundaries the user drew in Check & improve. Floors are
 * saved against a point inside a room, so they survive the walls moving.
 */

export interface Room {
  /** "Room 1", "Room 2"…, from the top left of the plan. */
  name: string;
  /** Grid cells the room covers. */
  cells: number[];
  areaM2: number;
  /** Middle of the room on the 3D floor, metres (x east, y south). */
  centre: Vec;
  /** The 3D floor's extent of the room, metres. */
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
}

export interface Rooms {
  grid: Grid;
  /** Each grid cell's room, as an index into `rooms`, or -1. */
  label: Int32Array;
  rooms: Room[];
}

const cache = new Map<string, Rooms | null>();

/**
 * The rooms of a plan, split along the user's room boundaries, reused while
 * the walls, openings and boundaries stay put.
 */
export function detectRooms(
  doc: Doc,
  dividers: readonly RoomDivider[] = [],
): Rooms | null {
  const grid = gridFor(doc);
  if (!grid) return null;
  const key = dividers.length
    ? `${grid.key}|${JSON.stringify(dividers.map((d) => [d.a, d.b]))}`
    : grid.key;
  if (cache.has(key)) return cache.get(key)!;
  const found = find(
    grid,
    dividers.length ? dividerCells(grid, doc, [...dividers]) : null,
  );
  cache.set(key, found);
  if (cache.size > 4) cache.delete(cache.keys().next().value!);
  return found;
}

function find(grid: Grid, cut: Uint8Array | null): Rooms | null {
  const { nx, n, nb, solid, out, cell } = grid;
  // The same split as the editor's room list and Check & improve, so a room
  // here is a room there, with the same name.
  const split = analysisRooms(grid, cut);
  const cells: number[][] = Array.from({ length: split.count }, () => []);
  for (let k = 0; k < n; k++) if (split.id[k] >= 0) cells[split.id[k]].push(k);

  const m2 = cell * cell;
  const kept = cells
    .map((list) => {
      let sx = 0;
      let sy = 0;
      let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const k of list) {
        const i = k % nx;
        const j = (k - i) / nx;
        const x = grid.minX + (i + 0.5) * cell;
        const y = grid.minZ + (j + 0.5) * cell;
        sx += x;
        sy += y;
        minX = Math.min(minX, x - cell / 2);
        maxX = Math.max(maxX, x + cell / 2);
        minY = Math.min(minY, y - cell / 2);
        maxY = Math.max(maxY, y + cell / 2);
      }
      return {
        list,
        areaM2: list.length * m2,
        centre: { x: sx / list.length, y: sy / list.length },
        bounds: { minX, maxX, minY, maxY },
      };
    })
    // Top to bottom in bands about 2 m tall, then left to right.
    .sort(
      (a, b) =>
        Math.round(a.centre.y / 2) - Math.round(b.centre.y / 2) ||
        a.centre.x - b.centre.x,
    );
  if (kept.length === 0) return null;

  const label = new Int32Array(n).fill(-1);
  kept.forEach((r, i) => r.list.forEach((k) => (label[k] = i)));
  // Doorways, windows and room boundaries belong to the room beside them, so
  // the floor under them is the room's.
  for (let pass = 0; pass < 8; pass++) {
    const next = label.slice();
    for (let k = 0; k < n; k++) {
      if (label[k] >= 0 || solid[k] || out[k] >= 0) continue;
      for (let s = 0; s < 4; s++) {
        const m = nb[k * 4 + s];
        if (m >= 0 && label[m] >= 0) {
          next[k] = label[m];
          break;
        }
      }
    }
    label.set(next);
  }

  return {
    grid,
    label,
    rooms: kept.map((r, i) => ({
      name: `Room ${i + 1}`,
      cells: r.list,
      areaM2: r.areaM2,
      centre: r.centre,
      bounds: r.bounds,
    })),
  };
}

/** The room under a point on the 3D floor, or -1. */
export function roomAtFloor(found: Rooms, p: Vec): number {
  const k = found.grid.at(p.x, p.y);
  return k < 0 ? -1 : found.label[k];
}

/** The room a drawing-units point is in, or -1. */
export function roomAtPoint(doc: Doc, found: Rooms, p: Vec): number {
  const f = toFloor(doc, p);
  return f ? roomAtFloor(found, f) : -1;
}

/** How far in front of a wall face to look for its room, in metres. */
const IN_FRONT_M = 0.2;

/**
 * The room a wall face looks into, or -1. Tried a quarter, half and three
 * quarters along, so a doorway in front of one point doesn't hide the room.
 */
export function roomInFront(doc: Doc, found: Rooms, face: SurfaceGeo): number {
  if (!doc.scale) return -1;
  const ahead = IN_FRONT_M / doc.scale.metresPerUnit;
  const d = facingVector(face.facing);
  for (const t of [0.5, 0.25, 0.75]) {
    const along = face.from + (face.to - face.from) * t;
    const p =
      face.runs === "east-west"
        ? { x: along, y: face.at + d.y * ahead }
        : { x: face.at + d.x * ahead, y: along };
    const room = roomAtPoint(doc, found, p);
    if (room >= 0) return room;
  }
  return -1;
}

/** Lifts paint off its wall face, under where a finish would sit. */
const PAINT_GAP_M = 0.0005;

/**
 * The plan's own walls painted by room, in 3D: every face looking into a room
 * with its own paint, cut around doors and windows the way a finish is. Faces
 * with a finish on them keep the finish; the rest show `wallPaint`.
 */
export function roomPaintQuads(
  doc: Doc,
  found: Rooms,
  lowPlan = false,
): (Quad & { color: string })[] {
  if (!doc.roomPaints?.length || doc.ceilingHeightM === null) return [];
  const paint = new Map<number, string>();
  for (const rp of doc.roomPaints) {
    const room = roomAtPoint(doc, found, rp);
    if (room >= 0) paint.set(room, rp.color);
  }
  // Lowered plan walls stand half the ceiling height.
  const height = lowPlan ? doc.ceilingHeightM / 2 : doc.ceilingHeightM;
  return computeSurfaces(doc, computeFaces(doc)).flatMap((face) => {
    if (face.parts.some((p) => p.wall.origin === "user")) return [];
    if (doc.surfaces.some((s) => s.finishes.length && matchSurface(s, [face])))
      return [];
    const color = paint.get(roomInFront(doc, found, face));
    if (!color) return [];
    // A throwaway finish gives the face's pieces around its openings.
    const op = paintSurface(doc, face, "paint");
    if (!op.ok) return [];
    const cut = op.doc.surfaces.at(-1)!;
    return cut.finishes.flatMap((f) => {
      const top = Math.min(f.top, height);
      const quad =
        top - f.bottom > 0.001 &&
        faceRect(doc, cut, { ...f, top }, PAINT_GAP_M);
      return quad ? [{ ...quad, color }] : [];
    });
  });
}

/**
 * A point to save a room's floor against: the room cell nearest its middle
 * (a room's middle can be outside it, as in an L), in drawing units.
 */
export function roomSeed(doc: Doc, found: Rooms, room: number): Vec | null {
  const r = found.rooms[room];
  const { nx, minX, minZ, cell } = found.grid;
  let best = r.cells[0];
  let near = Infinity;
  for (const k of r.cells) {
    const i = k % nx;
    const x = minX + (i + 0.5) * cell - r.centre.x;
    const y = minZ + ((k - i) / nx + 0.5) * cell - r.centre.y;
    if (x * x + y * y < near) {
      near = x * x + y * y;
      best = k;
    }
  }
  const i = best % nx;
  return fromFloor(doc, {
    x: minX + (i + 0.5) * cell,
    y: minZ + ((best - i) / nx + 0.5) * cell,
  });
}

/** What floor each room has: its own if it was set, else the plan's. */
export function roomFloors(doc: Doc, found: Rooms): Floor[] {
  const base = doc.floor ?? DEFAULT_FLOOR;
  const floors = found.rooms.map(() => base);
  for (const rf of doc.roomFloors ?? []) {
    const r = roomAtPoint(doc, found, rf);
    if (r >= 0) floors[r] = rf.floor;
  }
  return floors;
}

/**
 * What the Check & improve step calls each room, and what it knows about it:
 * the user's names and room types (tags), else the plan's printed labels,
 * else a guess. Both steps find rooms from the same walls and boundaries, so
 * each room here is matched to the analysis room covering most of it.
 */
export function describeFound(
  doc: Doc,
  found: Rooms,
  tags: readonly RoomTag[],
  dividers: readonly RoomDivider[],
): { infos: RoomInfo[]; of: (RoomInfo | null)[]; analysis: AnalysisRooms } {
  const g = found.grid;
  const analysis = analysisRooms(g, dividerCells(g, doc, [...dividers]));
  const infos = describeRooms(g, doc, analysis, [...tags]);
  const of = found.rooms.map((r) => {
    const votes = new Map<number, number>();
    for (const k of r.cells) {
      const id = analysis.id[k];
      if (id >= 0) votes.set(id, (votes.get(id) ?? 0) + 1);
    }
    const best = [...votes].sort((a, b) => b[1] - a[1])[0];
    return best ? infos[best[0]] : null;
  });
  return { infos, of, analysis };
}

type AnalysisRooms = ReturnType<typeof analysisRooms>;

/** The rooms with their Check & improve names, or "Room 1"… where there's no match. */
export function nameRooms(
  found: Rooms,
  of: readonly (RoomInfo | null)[],
): Rooms {
  return {
    ...found,
    rooms: found.rooms.map((r, i) => ({ ...r, name: of[i]?.name ?? r.name })),
  };
}
