import { AIRCON_C, OUTDOOR_C, type AirField, type Grid } from "./airflow";
import { STILL_MS } from "./fluid";
import { castRay, seeThrough, type VisField } from "./isovist";
import {
  NEEDS,
  VISIBILITY,
  cellCentre,
  frontDoorCells,
  type RoomDivider,
  type RoomInfo,
  type RoomType,
} from "./roomTypes";
import type { Doc, EditorOpening } from "./types";
import { buildScene, toFloor } from "./walls3d";

/**
 * One layer over the plan's analyses, for comparing layouts: any per-cell
 * result as a `CellField`, the rooms, a score per room, and one number for
 * the whole plan. Isovists and airflow share the slice grid from
 * `gridFor`, so their cells line up one to one.
 */

/** Pieces of open floor smaller than this are slivers or ledges, not rooms. */
const MIN_ROOM_M2 = 1.5;

/** A value per cell on the slice grid, with its range over the indoor cells. */
export interface CellField {
  nx: number;
  nz: number;
  cell: number;
  x0: number;
  z0: number;
  inside: Uint8Array;
  values: Float32Array;
  min: number;
  max: number;
}

function withRange(
  f: Omit<CellField, "values" | "min" | "max">,
  values: Float32Array,
): CellField {
  let min = Infinity;
  let max = -Infinity;
  for (let k = 0; k < values.length; k++) {
    if (!f.inside[k]) continue;
    min = Math.min(min, values[k]);
    max = Math.max(max, values[k]);
  }
  if (min > max) min = max = 0;
  const { nx, nz, cell, x0, z0, inside } = f;
  return { nx, nz, cell, x0, z0, inside, values, min, max };
}

export function fieldFromVis(v: VisField, key: "area" | "maxM" = "area") {
  return withRange(v, v[key]);
}

/** Air speed, or temperature when an aircon is on. Null when there's no temperature. */
export function fieldFromAir(a: AirField, key: "speed" | "temp" = "speed") {
  const values = key === "temp" ? a.temp : a.speed;
  return values ? withRange(a, values) : null;
}

export interface Rooms {
  /** Each cell's room, or -1 for walls, doorways, outdoors and slivers. */
  id: Int32Array;
  count: number;
  areaM2: number[];
}

/**
 * The cells under the user's room dividers: lines that split a room for the
 * analysis only, where the plan merged two rooms through an opening with no
 * door drawn. Sight and air still pass; only `rooms` stops at them.
 */
export function dividerCells(g: Grid, doc: Doc, dividers: RoomDivider[]) {
  const cut = new Uint8Array(g.n);
  for (const d of dividers) {
    const a = toFloor(doc, d.a);
    const b = toFloor(doc, d.b);
    if (!a || !b) continue;
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (g.cell / 2));
    for (let s = 0; s <= steps; s++) {
      const t = steps ? s / steps : 0;
      const k = g.at(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
      if (k >= 0) cut[k] = 1;
    }
  }
  return cut;
}

/**
 * The rooms: pieces of open indoor floor, split at doors and windows, and at
 * the user's dividers (`cut`). Like `opennessOn`, but every piece is
 * labelled, not just the aircon's.
 */
export function rooms(g: Grid, cut: Uint8Array | null = null): Rooms {
  const id = new Int32Array(g.n).fill(-1);
  const open = (k: number) =>
    seeThrough(g, k) && g.gate[k] < 0 && !(cut && cut[k]);
  const cellM2 = g.cell * g.cell;
  const areaM2: number[] = [];
  const queue = new Int32Array(g.n);
  for (let s = 0; s < g.n; s++) {
    if (id[s] !== -1 || !open(s)) continue;
    const room = areaM2.length;
    let head = 0;
    let tail = 0;
    queue[tail++] = s;
    id[s] = room;
    while (head < tail) {
      const k = queue[head++];
      for (let e = k * 4; e < k * 4 + 4; e++) {
        const m = g.nb[e];
        if (m < 0 || id[m] !== -1 || !open(m)) continue;
        id[m] = room;
        queue[tail++] = m;
      }
    }
    if (tail * cellM2 >= MIN_ROOM_M2) {
      areaM2.push(tail * cellM2);
    } else {
      // Too small to be a room: unlabel it, but don't let it be found again.
      for (let q = 0; q < tail; q++) id[queue[q]] = -2;
    }
  }
  for (let k = 0; k < g.n; k++) if (id[k] === -2) id[k] = -1;
  return { id, count: areaM2.length, areaM2 };
}

/** A point the home is looked at from: just inside the front door, and the living rooms. */
export type Viewpoint = { x: number; z: number };

/**
 * Where people are when they'd see into a room: just inside each front door,
 * and the middle of every room typed Living.
 */
export function publicPoints(
  g: Grid,
  doc: Doc,
  r: Rooms,
  infos: RoomInfo[],
): Viewpoint[] {
  return [
    ...frontDoorCells(g, doc, r).map((k) => cellCentre(g, k)),
    ...infos.filter((i) => i.type === "living").map((i) => i.anchor),
  ];
}

/** 1 for each open indoor cell that can be seen from any of `points`. */
export function exposureField(g: Grid, points: Viewpoint[]) {
  const seen = new Uint8Array(g.n);
  for (let k = 0; k < g.n; k++) {
    if (!seeThrough(g, k)) continue;
    const c = cellCentre(g, k);
    for (const p of points) {
      const dx = c.x - p.x;
      const dz = c.z - p.z;
      const d = Math.hypot(dx, dz);
      if (
        d < g.cell ||
        castRay(g, p.x, p.z, Math.atan2(dz, dx)) >= d - g.cell / 2
      ) {
        seen[k] = 1;
        break;
      }
    }
  }
  return seen;
}

/** The exposure field as a heatmap. */
export function fieldFromSeen(g: Grid, seen: Uint8Array): CellField {
  const inside = new Uint8Array(g.n);
  for (let k = 0; k < g.n; k++) inside[k] = seeThrough(g, k) ? 1 : 0;
  return withRange(
    { nx: g.nx, nz: g.nz, cell: g.cell, x0: g.minX, z0: g.minZ, inside },
    Float32Array.from(seen),
  );
}

/**
 * For each room, the windows it opens onto, and whether it has a door of its
 * own: an inside door (not the front door) it can shut.
 */
export function roomOpenings(g: Grid, doc: Doc, r: Rooms) {
  const byId = new Map(doc.openings.map((o) => [o.id, o]));
  const inner = innerDoorGates(g, doc);
  const out = Array.from({ length: r.count }, () => ({
    windows: new Set<EditorOpening>(),
    door: false,
  }));
  for (let k = 0; k < g.n; k++) {
    const gate = g.gate[k];
    if (gate < 0) continue;
    const o = byId.get(g.gates[gate]);
    if (!o) continue;
    for (let e = k * 4; e < k * 4 + 4; e++) {
      const m = g.nb[e];
      if (m < 0 || r.id[m] < 0) continue;
      if (o.type === "window") out[r.id[m]].windows.add(o);
      else if (inner.has(gate)) out[r.id[m]].door = true;
    }
  }
  return out.map((x) => ({ windows: [...x.windows], door: x.door }));
}

/** The gates (by index) of doors inside the home: every door but the front door. */
function innerDoorGates(g: Grid, doc: Doc) {
  const doors = new Set(
    doc.openings.filter((o) => o.type === "door").map((o) => o.id),
  );
  const all = new Set<number>();
  const front = new Set<number>();
  for (let k = 0; k < g.n; k++) {
    const gate = g.gate[k];
    if (gate < 0 || !doors.has(g.gates[gate])) continue;
    all.add(gate);
    for (let e = k * 4; e < k * 4 + 4; e++) {
      const m = g.nb[e];
      if (m >= 0 && g.out[m] >= 0) front.add(gate);
    }
  }
  return new Set([...all].filter((gate) => !front.has(gate)));
}

const shutGrids = new Map<string, Grid>();

/**
 * The grid with every inside door shut: a room behind a door can be hidden
 * when wanted. The front door stays open, since that's where a visitor
 * stands. The same grid when there's no inside door.
 */
export function doorsShut(g: Grid, doc: Doc): Grid {
  const hit = shutGrids.get(g.key);
  if (hit) return hit;
  const inner = innerDoorGates(g, doc);
  let shut = g;
  if (inner.size) {
    const solid = g.solid.slice();
    for (let k = 0; k < g.n; k++) if (inner.has(g.gate[k])) solid[k] = 1;
    shut = { ...g, solid };
  }
  shutGrids.set(g.key, shut);
  if (shutGrids.size > 4) shutGrids.delete(shutGrids.keys().next().value!);
  return shut;
}

export interface RoomScore {
  room: number;
  type: RoomType;
  name: string;
  areaM2: number;
  /** Mean area seen from a spot in the room, m². */
  visibleAreaM2: number;
  /** Visible area over the room's floor area: under 1 when corners hide parts of the room, over 1 when it opens onto others. */
  openness: number;
  /** Visible area over the whole plan's floor area: how much of the home a spot in this room takes in. */
  reach: number;
  /**
   * Share of the room that can be seen from the front door or the living
   * room, and the share the user wants seen. Null for living rooms, and when
   * there's nowhere to look from.
   */
  exposure: number | null;
  target: number | null;
  /** Mean air speed (m/s) and the share of floor under `STILL_MS`, when airflow is known. */
  breezeMs: number | null;
  stillShare: number | null;
  /** Mean temperature, when an aircon is on. */
  meanTempC: number | null;
  /** Whether it has a door of its own it can shut (never the living room or a hallway). */
  hasDoor: boolean;
  /** Whether shutting its door is what makes it as private as wanted. */
  shutHelps: boolean;
  /** Whether it has a window, and one that is open. */
  hasWindow: boolean;
  openWindow: boolean;
}

/**
 * A score per room. Airflow is left out if it's missing or from a different
 * grid; exposure is left out without `seen`. Rooms without `infos` count as
 * "other". With the plan (`doc`), rooms know their doors and windows; with
 * `seenShut` too (exposure with the inside doors shut), a room with a door
 * of its own counts as seen with the door open or shut, whichever is closer
 * to what's wanted.
 */
export function roomScores(
  g: Grid,
  r: Rooms,
  vis: VisField,
  air: AirField | null,
  infos: RoomInfo[] = [],
  seen: Uint8Array | null = null,
  extra: { doc?: Doc; seenShut?: Uint8Array | null } = {},
): RoomScore[] {
  const openings = extra.doc ? roomOpenings(g, extra.doc, r) : null;
  const shut = extra.seenShut ?? null;
  const sameGrid = (f: { nx: number; nz: number }) =>
    f.nx === g.nx && f.nz === g.nz;
  const a = air && sameGrid(air) ? air : null;
  const v = sameGrid(vis) ? vis : null;
  const sums = Array.from({ length: r.count }, () => ({
    cells: 0,
    vis: 0,
    seen: 0,
    shut: 0,
    speed: 0,
    still: 0,
    temp: 0,
  }));
  for (let k = 0; k < g.n; k++) {
    const room = r.id[k];
    if (room < 0) continue;
    const s = sums[room];
    s.cells++;
    if (v) s.vis += v.area[k];
    if (seen) s.seen += seen[k];
    if (shut) s.shut += shut[k];
    if (a) {
      s.speed += a.speed[k];
      if (a.speed[k] < STILL_MS) s.still++;
      if (a.temp) s.temp += a.temp[k];
    }
  }
  const floorM2 = r.areaM2.reduce((sum, x) => sum + x, 0);
  return sums.map((s, room) => {
    const info = infos[room];
    const type = info?.type ?? "other";
    const visibleAreaM2 = s.cells ? s.vis / s.cells : 0;
    const areaM2 = r.areaM2[room];
    const judged = !!seen && !!info && type !== "living" && s.cells > 0;
    const own = openings?.[room];
    // A door between the living room and a bedroom is the bedroom's to shut.
    const hasDoor = !!own?.door && type !== "living" && type !== "corridor";
    const target = judged ? VISIBILITY[info.visibility] : null;
    let exposure = judged ? s.seen / s.cells : null;
    let shutHelps = false;
    if (exposure !== null && target !== null && shut && hasDoor) {
      const closed = s.shut / s.cells;
      if (Math.abs(closed - target) < Math.abs(exposure - target) - 1e-6) {
        exposure = closed;
        shutHelps = true;
      }
    }
    return {
      room,
      type,
      name: info?.name ?? `Room ${room + 1}`,
      areaM2,
      visibleAreaM2,
      openness: areaM2 ? visibleAreaM2 / areaM2 : 0,
      reach: floorM2 ? Math.min(1, visibleAreaM2 / floorM2) : 0,
      exposure,
      target,
      breezeMs: a && s.cells ? s.speed / s.cells : null,
      stillShare: a && s.cells ? s.still / s.cells : null,
      meanTempC: a?.temp && s.cells ? s.temp / s.cells : null,
      hasDoor,
      shutHelps,
      hasWindow: !!own?.windows.length,
      openWindow: !!own?.windows.some((o) => (o.open ?? 1) > 0),
    };
  });
}

/** A breeze this fast or faster scores full marks. */
const GOOD_BREEZE_MS = 0.5;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** How well a room meets its visibility target, 0–1: 1 when seen exactly as much as wanted. */
export const visibilityFit = (s: RoomScore) =>
  s.exposure === null || s.target === null
    ? null
    : 1 - Math.abs(s.exposure - s.target);

/** How much sight, breeze and cool each count in `layoutScore`, 0–1. */
export interface Weights {
  visibility: number;
  breeze: number;
  cool: number;
}
export const DEFAULT_WEIGHTS: Weights = {
  visibility: 0.6,
  breeze: 0.5,
  cool: 0.4,
};

/**
 * One number from 0 to 1 for the whole plan, so two layouts can be compared.
 * Each room's parts are scored 0–1 and weighted by what its type needs
 * (`NEEDS`) times how much each concern counts (`weights`), then averaged by
 * floor area:
 *
 * - **visibility**: how close the room is to being seen as much as the user
 *   wants, from the front door and living room. A target, not "more is
 *   better": a hidden bedroom and a study in full view can both score 1.
 * - **reach**: how much of the home the room takes in (not `openness`, so
 *   splitting a room never looks like opening it up).
 * - **breeze** and **moving air**, and **cool floor** with an aircon.
 *
 * Parts with no data (no airflow yet, no aircon) are left out rather than
 * counted as 0. Layout ideas use it to tell apart ones that meet the same
 * room goals; people see the goals, not this number.
 */
export function layoutScore(
  scores: RoomScore[],
  weights: Weights = DEFAULT_WEIGHTS,
) {
  let total = 0;
  let floor = 0;
  for (const s of scores) {
    const need = NEEDS[s.type];
    const parts: [number, number][] = [
      [weights.visibility * need.reach, s.reach],
    ];
    const fit = visibilityFit(s);
    if (fit !== null) parts.push([weights.visibility * need.visibility, fit]);
    const air = weights.breeze * need.breeze;
    if (s.breezeMs !== null) {
      parts.push([air, clamp01(s.breezeMs / GOOD_BREEZE_MS)]);
    }
    if (s.stillShare !== null) parts.push([air, 1 - s.stillShare]);
    if (s.meanTempC !== null) {
      const cool = (OUTDOOR_C - s.meanTempC) / (OUTDOOR_C - AIRCON_C);
      parts.push([weights.cool * need.cool, clamp01(cool)]);
    }
    const w = parts.reduce((sum, [wt]) => sum + wt, 0);
    if (!w) continue;
    const room = parts.reduce((sum, [wt, x]) => sum + wt * x, 0) / w;
    total += room * s.areaM2;
    floor += s.areaM2;
  }
  return floor ? total / floor : 0;
}

/** Which rooms touch a window: daylight and a view out. */
export function windowRooms(g: Grid, doc: Doc, r: Rooms): boolean[] {
  const windows = new Set(
    doc.openings.filter((o) => o.type === "window").map((o) => o.id),
  );
  const lit = Array.from({ length: r.count }, () => false);
  for (let k = 0; k < g.n; k++) {
    if (g.gate[k] < 0 || !windows.has(g.gates[g.gate[k]])) continue;
    for (let e = k * 4; e < k * 4 + 4; e++) {
      const m = g.nb[e];
      if (m >= 0 && r.id[m] >= 0) lit[r.id[m]] = true;
    }
  }
  return lit;
}

/** For each cell, how many cells it is from the nearest wall or the outdoors. */
function clearance(g: Grid) {
  const d = new Int32Array(g.n).fill(-1);
  const queue: number[] = [];
  for (let k = 0; k < g.n; k++) {
    if (!seeThrough(g, k)) {
      d[k] = 0;
      queue.push(k);
    }
  }
  for (let h = 0; h < queue.length; h++) {
    const k = queue[h];
    for (let e = k * 4; e < k * 4 + 4; e++) {
      const m = g.nb[e];
      if (m < 0 || d[m] >= 0) continue;
      d[m] = d[k] + 1;
      queue.push(m);
    }
  }
  return d;
}

/** A path this far from walls each side is wide enough to walk past: about 0.5 m across. */
const PATH_HALF_M = 0.25;

/**
 * Which rooms can be walked to from the front door, along a path wide
 * enough to walk (not a 20 cm squeeze), and through doorways, not windows.
 * Dividers don't block the way; they aren't walls. With no front door, from
 * the largest room instead.
 */
export function reachableRooms(g: Grid, doc: Doc, r: Rooms): boolean[] {
  const doors = new Set(
    doc.openings.filter((o) => o.type === "door").map((o) => o.id),
  );
  const room = clearance(g);
  const minCells = Math.round(PATH_HALF_M / g.cell);
  const walk = (k: number) =>
    seeThrough(g, k) &&
    (g.gate[k] >= 0 ? doors.has(g.gates[g.gate[k]]) : room[k] >= minCells);
  let seeds = frontDoorCells(g, doc, r);
  if (!seeds.length && r.count) {
    const largest = r.areaM2.indexOf(Math.max(...r.areaM2));
    const k = r.id.indexOf(largest);
    seeds = k >= 0 ? [k] : [];
  }
  // Doorways are narrower than paths, so within a few cells of a door (or
  // the doorstep) any open floor will do; elsewhere the path must be wide.
  const seen = new Uint8Array(g.n);
  const sinceDoor = new Int32Array(g.n);
  const queue = [...seeds];
  for (const s0 of seeds) seen[s0] = 1;
  for (let h = 0; h < queue.length; h++) {
    const k = queue[h];
    for (let e = k * 4; e < k * 4 + 4; e++) {
      const m = g.nb[e];
      if (m < 0 || seen[m] || !seeThrough(g, m)) continue;
      const atDoor = g.gate[m] >= 0 && doors.has(g.gates[g.gate[m]]);
      const steps = atDoor ? 0 : sinceDoor[k] + 1;
      if (!atDoor && !walk(m) && steps > minCells + 1) continue;
      if (g.gate[m] >= 0 && !atDoor) continue; // not through windows
      seen[m] = 1;
      sinceDoor[m] = steps;
      queue.push(m);
    }
  }
  const reached = Array.from({ length: r.count }, () => false);
  for (let k = 0; k < g.n; k++)
    if (seen[k] && r.id[k] >= 0) reached[r.id[k]] = true;
  return reached;
}

/** Narrower than this, open floor is a passage. */
const PASSAGE_M = 1.5;

/**
 * Walkways inside rooms: open floor narrower than 1.5 m across or down, in a
 * room that is itself wider than that. A hallway arm of the living room,
 * like the strip down to the front door, is one; a whole narrow room (a
 * bathroom, a hallway on its own) is handled by its type instead. The
 * user's room boundaries count as edges (`cut`).
 */
export function walkway(g: Grid, r: Rooms, cut: Uint8Array | null = null) {
  const open = (k: number) => seeThrough(g, k) && !(cut && cut[k]);
  const runX = new Float32Array(g.n);
  const runZ = new Float32Array(g.n);
  for (let j = 0; j < g.nz; j++) {
    let i = 0;
    while (i < g.nx) {
      if (!open(j * g.nx + i)) {
        i++;
        continue;
      }
      let e = i;
      while (e < g.nx && open(j * g.nx + e)) e++;
      for (let q = i; q < e; q++) runX[j * g.nx + q] = (e - i) * g.cell;
      i = e;
    }
  }
  for (let i = 0; i < g.nx; i++) {
    let j = 0;
    while (j < g.nz) {
      if (!open(j * g.nx + i)) {
        j++;
        continue;
      }
      let e = j;
      while (e < g.nz && open(e * g.nx + i)) e++;
      for (let q = j; q < e; q++) runZ[q * g.nx + i] = (e - j) * g.cell;
      j = e;
    }
  }
  const wide = roomShortSides(g, r).map((m) => m >= PASSAGE_M);
  const mask = new Uint8Array(g.n);
  for (let k = 0; k < g.n; k++) {
    const room = r.id[k];
    if (room < 0 || !wide[room] || !open(k)) continue;
    if (Math.min(runX[k], runZ[k]) < PASSAGE_M) mask[k] = 1;
  }
  return mask;
}

/** Each room's bounding box short side, m. */
function roomShortSides(g: Grid, r: Rooms) {
  const lo = Array.from({ length: r.count }, () => [Infinity, Infinity]);
  const hi = Array.from({ length: r.count }, () => [-Infinity, -Infinity]);
  for (let k = 0; k < g.n; k++) {
    const room = r.id[k];
    if (room < 0) continue;
    const i = k % g.nx;
    const j = (k - i) / g.nx;
    lo[room] = [Math.min(lo[room][0], i), Math.min(lo[room][1], j)];
    hi[room] = [Math.max(hi[room][0], i), Math.max(hi[room][1], j)];
  }
  return lo.map(
    (l, n) => Math.min(hi[n][0] - l[0] + 1, hi[n][1] - l[1] + 1) * g.cell,
  );
}

/** Room a door needs to open, each side, m. */
const SWING_M = 0.9;

/**
 * The floor each door needs to open: its width, 0.9 m out on both sides.
 * Per door id, as cells; new walls stay out, and a new door needs it clear.
 */
export function doorZones(g: Grid, doc: Doc) {
  const scene = buildScene(doc);
  const zones = new Map<string, Set<number>>();
  for (const d of scene?.doors ?? []) {
    const [bx, , bz] = d.base;
    const [ux, , uz] = d.along;
    const cells = new Set<number>();
    const step = g.cell / 2;
    // Just inside the door's width, so the wall it sits next to doesn't count.
    for (let t = -d.width / 2 + g.cell; t <= d.width / 2 - g.cell; t += step) {
      for (const side of [1, -1]) {
        for (
          let s = d.thickness / 2 + g.cell;
          s <= d.thickness / 2 + SWING_M;
          s += step
        ) {
          const k = g.at(
            bx + ux * t - uz * s * side,
            bz + uz * t + ux * s * side,
          );
          if (k >= 0) cells.add(k);
        }
      }
    }
    zones.set(d.id, cells);
  }
  return zones;
}
