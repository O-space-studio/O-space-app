import { AIRCON_C, OUTDOOR_C, type AirField, type Grid } from "./airflow";
import { COMFORT, adaptiveUpperC, feelsLike } from "./comfort";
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

/**
 * Pieces of open floor smaller than this are slivers or ledges, not rooms.
 * Small enough to keep a store room or household shelter (often about
 * 1.2 × 1.2 m inside).
 */
const MIN_ROOM_M2 = 0.8;
/**
 * A piece under this size is only a room if it's at least `MIN_SMALL_SIDE_M`
 * across: a store room is, a service duct or a gap between walls isn't.
 */
const SMALL_ROOM_M2 = 1.5;
const MIN_SMALL_SIDE_M = 0.9;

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

/** What the Temperature map shows: how warm it feels, or the air's own temperature. */
export type CoolMode = "feels" | "air";

/**
 * A cell's air temperature: without an aircon, the air indoors is taken as
 * the air outside, so fans alone still show where they make it feel cooler.
 */
const airAt = (a: AirField, k: number) => (a.temp ? a.temp[k] : OUTDOOR_C);

/** The humidity a cell's air is taken at: drier in a room with its aircon on. */
const rhAt = (a: AirField, k: number) =>
  a.airconRoom?.[k] ? COMFORT.rhAircon : COMFORT.rhNoAircon;

/** How warm a cell feels, with its breeze (see `feelsLike`). */
const feelsAt = (a: AirField, k: number) =>
  feelsLike(airAt(a, k), a.speed[k], rhAt(a, k));

/** Whether there's anything cooling the home: an aircon, or a fan's breeze. */
export const cooling = (a: AirField | null) => !!a && (!!a.temp || a.fanOn);

/** Air this fast or faster shows red in 3D. */
const FAST_MS = 1.5;

/** The feels-like scale's cool end: a breeze in an aircon room feels this cool, or near it. */
export const FEELS_MIN_C = AIRCON_C - 5;

/** What the 3D floor is coloured by. */
export type Heat = "speed" | "temp" | "feels";

/** Whether there's anything to colour: temperatures need an aircon, feels-like any cooling. */
export const hasHeat = (a: AirField, heat: Heat) =>
  heat === "speed" || (heat === "temp" ? !!a.temp : cooling(a));

/**
 * Air speed's colour, 0 still to 1 fast: one hue, pale to deep blue. Only the
 * lightness changes, so it reads the same with any kind of colour blindness.
 */
const BLUES: [number, number, number][] = [
  [191, 219, 254], // blue-200: still air must still read as blue on a white page
  [147, 197, 253], // blue-300
  [59, 130, 246], // blue-500
  [29, 78, 216], // blue-700
  [23, 37, 84], // blue-950
];
export function speedColour(t: number): [number, number, number] {
  const x = Math.min(1, Math.max(0, t)) * (BLUES.length - 1);
  const i = Math.min(BLUES.length - 2, Math.floor(x));
  const [a, b] = [BLUES[i], BLUES[i + 1]];
  return [0, 1, 2].map((c) => a[c] + (b[c] - a[c]) * (x - i)) as [
    number,
    number,
    number,
  ];
}

/** A spot's place on the blue (0) to red (1) scale. */
export function heatLevel(a: AirField, k: number, heat: Heat) {
  // Square root, so slow air near the edges still shows some colour.
  if (heat === "speed") return Math.sqrt(Math.min(1, a.speed[k] / FAST_MS));
  const min = heat === "feels" ? FEELS_MIN_C : AIRCON_C;
  const c = heat === "feels" ? feelsAt(a, k) : airAt(a, k);
  return Math.min(1, Math.max(0, (c - min) / (OUTDOOR_C - min)));
}

/** Air temperature, or how warm it feels with the breeze. */
export function fieldFromComfort(a: AirField, mode: CoolMode) {
  const values = new Float32Array(a.speed.length);
  for (let k = 0; k < values.length; k++) {
    if (!a.inside[k]) continue;
    values[k] = mode === "feels" ? feelsAt(a, k) : airAt(a, k);
  }
  return withRange(a, values);
}

/** One room's air: its mean temperature, how warm it feels, and its breeze. */
export interface RoomComfort {
  airC: number;
  feelsC: number;
  breezeMs: number;
  /** Whether it's a room with its aircon on (so its air is drier). */
  aircon: boolean;
  /** Without its aircon on: the warmest it can be and still be comfortable with its breeze (ASHRAE 55 adaptive model). */
  comfortUpC: number | null;
}

/** Each room's air, by room index; null for a room with no cells. */
export function roomComfort(a: AirField, r: Rooms): (RoomComfort | null)[] {
  const sums = Array.from({ length: r.count }, () => ({
    air: 0,
    feels: 0,
    breeze: 0,
    cooled: 0,
    n: 0,
  }));
  for (let k = 0; k < r.id.length; k++) {
    const room = r.id[k];
    if (room < 0 || !a.inside[k]) continue;
    const s = sums[room];
    s.air += airAt(a, k);
    s.feels += feelsAt(a, k);
    s.breeze += a.speed[k];
    s.cooled += a.airconRoom?.[k] ?? 0;
    s.n++;
  }
  return sums.map((s) =>
    s.n
      ? {
          airC: s.air / s.n,
          feelsC: s.feels / s.n,
          breezeMs: s.breeze / s.n,
          aircon: s.cooled > s.n / 2,
          comfortUpC:
            s.cooled > s.n / 2
              ? null
              : adaptiveUpperC(s.air / s.n, s.breeze / s.n),
        }
      : null,
  );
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
    let [minI, maxI, minJ, maxJ] = [g.nx, -1, g.n, -1];
    while (head < tail) {
      const k = queue[head++];
      const i = k % g.nx;
      const j = (k - i) / g.nx;
      [minI, maxI] = [Math.min(minI, i), Math.max(maxI, i)];
      [minJ, maxJ] = [Math.min(minJ, j), Math.max(maxJ, j)];
      for (let e = k * 4; e < k * 4 + 4; e++) {
        const m = g.nb[e];
        if (m < 0 || id[m] !== -1 || !open(m)) continue;
        id[m] = room;
        queue[tail++] = m;
      }
    }
    const area = tail * cellM2;
    const side = Math.min(maxI - minI + 1, maxJ - minJ + 1) * g.cell;
    if (
      area >= SMALL_ROOM_M2 ||
      (area >= MIN_ROOM_M2 && side >= MIN_SMALL_SIDE_M)
    ) {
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
export function fieldFromSeen(g: Grid, seen: ArrayLike<number>): CellField {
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
  /** How warm it feels on average, with the breeze, when an aircon or fan is on. */
  feelsC: number | null;
  /** Whether it's a room with its aircon on. */
  aircon: boolean;
  /**
   * Without its aircon on, when an aircon or fan is on somewhere: the
   * warmest it can be and still be comfortable, with its breeze (ASHRAE 55
   * adaptive model), °C.
   */
  comfortUpC: number | null;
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
    feels: 0,
    cooled: 0,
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
      if (cooling(a)) s.feels += feelsAt(a, k);
      s.cooled += a.airconRoom?.[k] ?? 0;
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
      feelsC: a && cooling(a) && s.cells ? s.feels / s.cells : null,
      aircon: s.cooled > s.cells / 2,
      comfortUpC:
        a && cooling(a) && s.cells && s.cooled <= s.cells / 2
          ? adaptiveUpperC(
              a.temp ? s.temp / s.cells : OUTDOOR_C,
              s.speed / s.cells,
            )
          : null,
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
export function clearance(g: Grid) {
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

/** Room a door needs to open, each side, m. */
const SWING_M = 0.9;

/**
 * The floor each door needs to open: its width, 0.9 m out on both sides.
 * Per door id, as cells; new walls stay out, and a new door needs it clear.
 */
export function doorZones(g: Grid, doc: Doc) {
  // Just inside the door's width, so the wall it sits next to doesn't count.
  return doorBoxes(g, doc, SWING_M, -g.cell);
}

/** Clear floor in front of a door, each side, to step through it, m. */
const APPROACH_M = 1.0;
/** And this much past each side of the door, for the frame and a hand on the handle, m. */
const APPROACH_SIDE_M = 0.15;

/**
 * The floor each door needs kept clear to walk up to it and through: 1 m
 * (or `depth`) out on both sides, and a little wider than the door. Per
 * door id, as cells. No new wall may stand in it, and no new room may take
 * it in.
 */
export function doorApproaches(g: Grid, doc: Doc, depth = APPROACH_M) {
  return doorBoxes(g, doc, depth, APPROACH_SIDE_M);
}

/** Floor kept clear in front of a window, each side: no new wall stands right against the glass, m. */
const WINDOW_CLEAR_M = 0.6;

/**
 * The floor in front of each window, 0.6 m out on both sides and as wide
 * as the window. Per window id, as cells. No new wall may stand in it, so
 * none runs across a window or right beside its glass.
 */
export function windowApproaches(g: Grid, doc: Doc) {
  const scene = buildScene(doc);
  return openingBoxes(
    g,
    (scene?.windows ?? []).map((w) => ({
      id: w.id,
      base: w.centre,
      along: w.along,
      width: w.width,
      thickness: 2 * w.depth,
    })),
    WINDOW_CLEAR_M,
    0,
  );
}

/** Cells in a box each side of every door: `depth` out, the door's width plus `side` each end. */
function doorBoxes(g: Grid, doc: Doc, depth: number, side: number) {
  return openingBoxes(g, buildScene(doc)?.doors ?? [], depth, side);
}

/** Cells in a box each side of each opening: `depth` out, its width plus `side` each end. */
function openingBoxes(
  g: Grid,
  openings: {
    id: string;
    base: [number, number, number];
    along: [number, number, number];
    width: number;
    thickness: number;
  }[],
  depth: number,
  side: number,
) {
  const zones = new Map<string, Set<number>>();
  for (const d of openings) {
    const [bx, , bz] = d.base;
    const [ux, , uz] = d.along;
    const cells = new Set<number>();
    const step = g.cell / 2;
    const half = d.width / 2 + side;
    for (let t = -half; t <= half; t += step) {
      for (const side of [1, -1]) {
        for (
          let s = d.thickness / 2 + g.cell;
          s <= d.thickness / 2 + depth;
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
