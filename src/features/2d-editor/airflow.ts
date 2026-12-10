import type { Appliance } from "@/lib/schema";
import { facingVector } from "./faces";
import type { Doc } from "./types";
import { buildScene, toFloor } from "./walls3d";

/**
 * The airflow grid: a horizontal slice through the walls at 1.2 m, with doors
 * and windows as far open as they're set, and where each fan and aircon acts.
 * `fluid.ts` runs the air on it.
 */

/** Where the wind comes from, as the (x, z) direction it blows towards (x = east, z = south). */
export const WINDS = {
  N: [0, 1],
  E: [-1, 0],
  S: [0, -1],
  W: [1, 0],
} as const;
export type Wind = keyof typeof WINDS;

/** What every aircon is set to, and the air outside. */
export const AIRCON_C = 25;
export const OUTDOOR_C = 32;
/** Floor at or below this counts as comfortably cool. */
export const COOL_C = 26;

const SLICE_M = 1.2; // through doors and windows, below their heads
const CELL_M = 0.1;
const MAX_CELLS = 200;
const MARGIN_M = 1;
/** How far into the room an aircon's outlet sits. */
const OUTLET_M = 0.3;

export interface AirField {
  nx: number;
  nz: number;
  cell: number;
  /** 3D position of the grid's north-west corner. */
  x0: number;
  z0: number;
  /** 1 where the cell is open air inside the building. */
  inside: Uint8Array;
  /** Velocity in m/s, east and south. */
  vx: Float32Array;
  vz: Float32Array;
  speed: Float32Array;
  /** Air temperature in °C, when an aircon is on. */
  temp: Float32Array | null;
  /** 1 on the cells of a room with an aircon that's on (see `airconRoomCells`); null without one. */
  airconRoom: Uint8Array | null;
  /** Whether a fan that's on is moving the air. */
  fanOn: boolean;
  /** Air changes per hour: how many times an hour outdoor air replaces the indoor air. */
  ach: number;
  /** Mean indoor air speed, m/s. */
  breezeMs: number;
  /** Share of the indoor floor where the air is nearly still. */
  stillShare: number;
  /** Mean indoor temperature and the share at or below `COOL_C`, when an aircon is on. */
  meanTempC: number | null;
  coolShare: number | null;
  /** With an aircon on: simulated minutes of cooling since the last change, and whether the temperature has settled. */
  elapsedMin: number | null;
  tempSettled: boolean;
}

/** What the simulation reports: the plan now, and the original plan's air changes for comparison. */
export interface Airflow {
  /** The wind on show: what the map and arrows draw. */
  current: AirField;
  /**
   * The air over wind from every side (see `combineWinds`): what verdicts,
   * fixes and fan spots go by, so they don't change with the wind on show.
   * Null until every wind has settled.
   */
  all: AirField | null;
  /** Each wind's own settled air, in `WINDS` order, for ideas to start from; null with `all`. */
  winds: AirField[] | null;
  /** The original plan's air changes over every wind; null until it has settled. */
  baseAch: number | null;
  /** The wind on show is still changing after the last edit. */
  settling: boolean;
}

/** Breadth-first distances on the grid; -1 where it never got to. */
function bfs(
  nx: number,
  n: number,
  seeds: number[],
  enter: (k: number) => boolean,
) {
  const d = new Int32Array(n).fill(-1);
  for (const s of seeds) d[s] = 0;
  const queue = [...seeds];
  for (let h = 0; h < queue.length; h++) {
    const k = queue[h];
    const i = k % nx;
    for (const m of [
      i > 0 ? k - 1 : -1,
      i < nx - 1 ? k + 1 : -1,
      k - nx,
      k + nx,
    ]) {
      if (m < 0 || m >= n || d[m] >= 0 || !enter(m)) continue;
      d[m] = d[k] + 1;
      queue.push(m);
    }
  }
  return d;
}

/** The slice as a grid: walls, the outside, and which cells are doors or windows. */
function sliceGrid(doc: Doc) {
  const scene = buildScene(doc);
  if (!scene || scene.prisms.length === 0) return null;
  const boxes = scene.prisms.map((p) => {
    const xs = p.outline.map((v) => v.x);
    const zs = p.outline.map((v) => v.y);
    return {
      p,
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minZ: Math.min(...zs),
      maxZ: Math.max(...zs),
    };
  });
  const minX = Math.min(...boxes.map((b) => b.minX)) - MARGIN_M;
  const minZ = Math.min(...boxes.map((b) => b.minZ)) - MARGIN_M;
  const w = Math.max(...boxes.map((b) => b.maxX)) + MARGIN_M - minX;
  const h = Math.max(...boxes.map((b) => b.maxZ)) + MARGIN_M - minZ;
  const cell = Math.max(CELL_M, Math.max(w, h) / MAX_CELLS);
  const nx = Math.ceil(w / cell);
  const nz = Math.ceil(h / cell);
  const n = nx * nz;
  /** Every cell an axis-aligned box touches. */
  const cells = (x0: number, x1: number, z0: number, z1: number) => {
    const out: number[] = [];
    const i1 = Math.ceil((x1 - minX) / cell);
    const j1 = Math.ceil((z1 - minZ) / cell);
    for (let j = Math.floor((z0 - minZ) / cell); j < j1; j++) {
      for (let i = Math.floor((x0 - minX) / cell); i < i1; i++) {
        out.push(j * nx + i);
      }
    }
    return out;
  };

  // Every wall from above, and the walls the slice cuts. Walls run N–S or E–W,
  // so marking every cell their box touches is close to exact and never leaks.
  const footprint = new Uint8Array(n);
  const solid = new Uint8Array(n);
  for (const { p, ...b } of boxes) {
    const cut = p.bottom < SLICE_M && p.top > SLICE_M;
    for (const k of cells(b.minX, b.maxX, b.minZ, b.maxZ)) {
      footprint[k] = 1;
      if (cut) solid[k] = 1;
    }
  }

  // Doors and plan windows: the gap they fill, through the wall.
  const gate = new Int32Array(n).fill(-1);
  const gates: string[] = [];
  const openings = [
    ...scene.windows
      .filter((w) => w.openable)
      .map((w) => ({
        id: w.id,
        x: w.centre[0],
        z: w.centre[2],
        along: w.along,
        width: w.width,
        half: w.depth,
      })),
    ...scene.doors.map((d) => ({
      id: d.id,
      x: d.base[0],
      z: d.base[2],
      along: d.along,
      width: d.width,
      half: d.thickness / 2,
    })),
  ];
  for (const o of openings) {
    const ex =
      Math.abs(o.along[0]) * (o.width / 2) + Math.abs(o.along[2]) * o.half;
    const ez =
      Math.abs(o.along[2]) * (o.width / 2) + Math.abs(o.along[0]) * o.half;
    const g = gates.push(o.id) - 1;
    for (const k of cells(o.x - ex, o.x + ex, o.z - ez, o.z + ez)) {
      if (!solid[k]) gate[k] = g;
    }
  }

  // A cell is indoors if, looking along the grid, walls lie on at least 3 of
  // its 4 sides. Then a gap in the outline of any width, like a wide doorway
  // with no door drawn, is an opening rather than letting the outside in.
  const sides = new Uint8Array(n);
  const look = (first: number, step: number, length: number) => {
    let wall = false;
    for (let s = 0, k = first; s < length; s++, k += step) {
      if (wall) sides[k]++;
      if (footprint[k]) wall = true;
    }
  };
  for (let j = 0; j < nz; j++) {
    look(j * nx, 1, nx);
    look(j * nx + nx - 1, -1, nx);
  }
  for (let i = 0; i < nx; i++) {
    look(i, nx, nz);
    look((nz - 1) * nx + i, -nx, nz);
  }
  const border = Array.from({ length: n }, (_, k) => k).filter((k) => {
    const i = k % nx;
    const j = (k - i) / nx;
    return i === 0 || j === 0 || i === nx - 1 || j === nz - 1;
  });
  const out = bfs(nx, n, border, (k) => !footprint[k] && sides[k] < 3);

  /** The cell under a 3D floor point, or -1 off the grid. */
  const at = (x: number, z: number) => {
    const i = Math.floor((x - minX) / cell);
    const j = Math.floor((z - minZ) / cell);
    return i >= 0 && i < nx && j >= 0 && j < nz ? j * nx + i : -1;
  };
  return { nx, nz, n, cell, minX, minZ, solid, gate, gates, out, at };
}

export type Grid = NonNullable<ReturnType<typeof sliceGrid>> & {
  key: string;
  /** Each cell's 4 neighbours (west, east, north, south), -1 off the grid. */
  nb: Int32Array;
};

/** Keeps a few recent results. The base plan and the current one alternate, so 4 is plenty. */
function remember<T>(cache: Map<string, T>, key: string, make: () => T) {
  if (cache.has(key)) return cache.get(key)!;
  const value = make();
  cache.set(key, value);
  if (cache.size > 4) cache.delete(cache.keys().next().value!);
  return value;
}

const grids = new Map<string, Grid | null>();

/** The slice grid, reused while the walls and openings stay put. */
export function gridFor(doc: Doc): Grid | null {
  const key = JSON.stringify([
    doc.scale?.metresPerUnit,
    doc.ceilingHeightM,
    doc.nodes,
    doc.walls.map((w) => [w.id, w.from, w.to, w.thickness, w.origin]),
    doc.openings.map((o) => [
      o.id,
      o.wallId,
      o.type,
      o.offset,
      o.width,
      o.origin,
    ]),
  ]);
  return remember(grids, key, () => {
    const g = sliceGrid(doc);
    if (!g) return null;
    const nb = new Int32Array(g.n * 4);
    for (let k = 0; k < g.n; k++) {
      const i = k % g.nx;
      nb[k * 4] = i > 0 ? k - 1 : -1;
      nb[k * 4 + 1] = i < g.nx - 1 ? k + 1 : -1;
      nb[k * 4 + 2] = k - g.nx >= 0 ? k - g.nx : -1;
      nb[k * 4 + 3] = k + g.nx < g.n ? k + g.nx : -1;
    }
    return { ...g, key, nb };
  });
}

/** Which way an appliance blows, as (x, z). A standing fan's `turnDeg` beats its `facing`. */
export function blowDir(a: Pick<Appliance, "type" | "facing" | "turnDeg">) {
  if (a.type === "floor-fan" && a.turnDeg !== undefined) {
    const t = (a.turnDeg * Math.PI) / 180;
    return { x: Math.sin(t), y: -Math.cos(t) };
  }
  return facingVector(a.facing);
}

/** Where an appliance acts in 3D: an aircon's outlet sits just off its wall. */
function source(doc: Doc, a: Appliance) {
  const p = toFloor(doc, a);
  if (!p) return null;
  const d = blowDir(a);
  const off = a.type === "aircon" ? OUTLET_M : 0;
  return { x: p.x + d.x * off, z: p.y + d.y * off, dir: d };
}

/** The appliances that are on, with the cell each acts from. Ones off the open floor are left out. */
export function placed(doc: Doc, g: Grid) {
  return (doc.appliances ?? []).flatMap((a) => {
    if (a.on === false) return [];
    const s = source(doc, a);
    const k = s ? g.at(s.x, s.z) : -1;
    return s && k >= 0 && g.out[k] < 0 && !g.solid[k] && g.gate[k] < 0
      ? [{ a, k, ...s }]
      : [];
  });
}

/**
 * The rooms with an aircon that's on, as 1 per cell: the open floor around
 * each aircon, bounded by walls and every door and window. Null without one.
 */
export function airconRoomCells(doc: Doc, g: Grid): Uint8Array | null {
  const aircons = placed(doc, g).filter((p) => p.a.type === "aircon");
  if (!aircons.length) return null;
  const room = (k: number) => g.out[k] < 0 && !g.solid[k] && g.gate[k] < 0;
  const cooled = bfs(
    g.nx,
    g.n,
    aircons.map((p) => p.k),
    room,
  );
  return Uint8Array.from(cooled, (d) => (d >= 0 ? 1 : 0));
}

/**
 * How far open each opening is, 0 to 1: as set, or by default shut when it
 * leads into a room with an aircon that's on, open otherwise. Rooms are the
 * open floor with every door and window shut.
 */
export function opennessOn(doc: Doc, g: Grid | null) {
  const result = new Map(doc.openings.map((o) => [o.id, o.open ?? 1]));
  if (!g) return result;
  const cooled = airconRoomCells(doc, g);
  if (!cooled) return result;
  const shut = new Set<string>();
  for (let k = 0; k < g.n; k++) {
    if (g.gate[k] < 0) continue;
    for (let e = k * 4; e < k * 4 + 4; e++) {
      if (g.nb[e] >= 0 && cooled[g.nb[e]]) shut.add(g.gates[g.gate[k]]);
    }
  }
  for (const o of doc.openings) {
    if (o.open === undefined && shut.has(o.id)) result.set(o.id, 0);
  }
  return result;
}

export function openness(doc: Doc) {
  return opennessOn(doc, gridFor(doc));
}

/** The plan as it was read, before the user added walls, openings or appliances, with every opening open. */
export function baseDoc(doc: Doc): Doc {
  const walls = doc.walls.filter((w) => w.origin === "imported");
  const kept = new Set(walls.map((w) => w.id));
  const used = new Set(walls.flatMap((w) => [w.from, w.to]));
  return {
    ...doc,
    walls,
    nodes: doc.nodes.filter((nd) => used.has(nd.id)),
    openings: doc.openings
      .filter((o) => o.origin === "imported" && kept.has(o.wallId))
      .map((o) => ({ ...o, open: undefined })),
    appliances: [],
  };
}
