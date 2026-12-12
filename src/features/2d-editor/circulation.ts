import type { Grid } from "./airflow";
import { clearance, doorApproaches, type Rooms } from "./analysis";
import { seeThrough } from "./isovist";
import { anchors, frontDoorCells } from "./roomTypes";
import type { Doc } from "./types";

/**
 * How people walk through the home: the routes from the front door to every
 * door (and every room without one), and the floor that must stay clear for them. Layout
 * ideas keep new walls and new rooms off it, so a wall never lands in a
 * hallway or in front of a door.
 */

/** Open floor narrower than this each side of a path's middle is too tight to walk, m (about 0.6 m across). */
const MIN_HALF_M = 0.3;
/** A route keeps this far from walls when it can, m. */
const COMFY_HALF_M = 0.45;
/** Each route is kept clear this wide, m. */
export const ROUTE_WIDTH_M = 0.9;
/** Rooms smaller than this don't get a route to their middle (stores, ledges), m². */
const MIN_ROOM_M2 = 3;

export interface Route {
  /** What it leads to: a door's id, or a room's index. */
  to: { door: string } | { room: number };
  /** The cells along its middle, from the front door. */
  cells: number[];
  lengthM: number;
}

export interface Circulation {
  /** Walking distance from the front door to every cell, m (Infinity where it can't be reached). */
  dist: Float64Array;
  routes: Route[];
  /** Per route, the floor kept clear for it. */
  clear: Uint8Array[];
  /** Per door id, the floor kept clear in front of it. */
  approaches: Map<string, Set<number>>;
  /** The cells each route was aimed at, to compare walking distances on a changed plan. */
  goals: number[];
}

/**
 * Walking distance from the front door over open floor and through doors
 * (not windows), on paths at least about 0.6 m wide, preferring the middle
 * of the floor. Dividers don't block it; they aren't walls. With no front
 * door, from the middle of the largest room; or from the cells `start`.
 */
export function walkDistance(
  g: Grid,
  doc: Doc,
  r: Rooms,
  /** Where to walk from instead of the front door: open floor cells. */
  start: number[] | null = null,
) {
  const doors = new Set(
    doc.openings.filter((o) => o.type === "door").map((o) => o.id),
  );
  const room = clearance(g);
  const minCells = Math.round(MIN_HALF_M / g.cell);
  const comfy = Math.round(COMFY_HALF_M / g.cell);
  const isDoor = (k: number) => g.gate[k] >= 0 && doors.has(g.gates[g.gate[k]]);
  // Near a door, any open floor will do: a doorway is narrower than a path.
  const nearDoor = new Uint8Array(g.n);
  for (let k = 0; k < g.n; k++) {
    if (!isDoor(k)) continue;
    const i = k % g.nx;
    const j = (k - i) / g.nx;
    for (let dj = -minCells - 1; dj <= minCells + 1; dj++) {
      for (let di = -minCells - 1; di <= minCells + 1; di++) {
        const ii = i + di;
        const jj = j + dj;
        if (ii >= 0 && jj >= 0 && ii < g.nx && jj < g.nz) {
          nearDoor[jj * g.nx + ii] = 1;
        }
      }
    }
  }
  const walkable = (k: number) =>
    seeThrough(g, k) &&
    (g.gate[k] >= 0 ? isDoor(k) : room[k] >= minCells || !!nearDoor[k]);

  let seeds = start ?? frontDoorCells(g, doc, r);
  if (!seeds.length && !start && r.count) {
    const largest = r.areaM2.indexOf(Math.max(...r.areaM2));
    const at = anchors(g, r)[largest];
    const k = at ? g.at(at.x, at.z) : -1;
    seeds = k >= 0 ? [k] : [];
  }
  const dist = new Float64Array(g.n).fill(Infinity);
  const from = new Int32Array(g.n).fill(-1);
  const heap = new Heap();
  for (const k of seeds) {
    dist[k] = 0;
    heap.push(k, 0);
  }
  while (heap.size) {
    const [k, d] = heap.pop();
    if (d > dist[k]) continue;
    for (let e = k * 4; e < k * 4 + 4; e++) {
      const m = g.nb[e];
      if (m < 0 || !walkable(m)) continue;
      // Hugging a wall costs a little more, so routes keep to the middle.
      const cost = g.cell * (room[m] < comfy && !nearDoor[m] ? 1.6 : 1);
      if (d + cost < dist[m]) {
        dist[m] = d + cost;
        from[m] = k;
        heap.push(m, dist[m]);
      }
    }
  }
  return { dist, from };
}

/** Which rooms can be walked to from the front door, on paths at least about 0.6 m wide. */
export function reachableRooms(g: Grid, doc: Doc, r: Rooms): boolean[] {
  const { dist } = walkDistance(g, doc, r);
  const reached = Array.from({ length: r.count }, () => false);
  for (let k = 0; k < g.n; k++) {
    if (r.id[k] >= 0 && Number.isFinite(dist[k])) reached[r.id[k]] = true;
  }
  return reached;
}

/**
 * The routes from the front door: to every door, and to the middle of
 * every room big enough to live in that has no door of its own. Each is kept clear 0.9 m
 * wide, and every door has its approach kept clear.
 */
export function circulation(g: Grid, doc: Doc, r: Rooms): Circulation {
  const { dist, from } = walkDistance(g, doc, r);
  const approaches = doorApproaches(g, doc);
  const routes: Route[] = [];
  const goals: number[] = [];
  const trace = (k: number) => {
    const cells: number[] = [];
    for (let c = k; c >= 0; c = from[c]) cells.push(c);
    return cells.reverse();
  };
  // Each door: the nearest reachable cell just beyond it, on each side.
  const doorCells = new Map<string, number[]>();
  for (let k = 0; k < g.n; k++) {
    const gate = g.gate[k];
    if (gate < 0) continue;
    const id = g.gates[gate];
    if (!approaches.has(id)) continue;
    const list = doorCells.get(id) ?? [];
    list.push(k);
    doorCells.set(id, list);
  }
  for (const [id, cells] of doorCells) {
    // The door's own cells are on every route through it; aim for its middle.
    const reached = cells.filter((k) => Number.isFinite(dist[k]));
    if (!reached.length) continue;
    const mid = reached[reached.length >> 1];
    routes.push({ to: { door: id }, cells: trace(mid), lengthM: dist[mid] });
    goals.push(mid);
  }
  // Rooms with a door are reached through it. A room with none (a kitchen
  // or study open to the living room) gets a route to its middle instead.
  // The living room's middle is never somewhere people walk to: they walk
  // through it, to doors.
  const withDoor = new Set<number>();
  for (const cells of doorCells.values()) {
    for (const k of cells) {
      for (let e = k * 4; e < k * 4 + 4; e++) {
        const m = g.nb[e];
        if (m >= 0 && r.id[m] >= 0) withDoor.add(r.id[m]);
      }
    }
  }
  const centres = anchors(g, r);
  for (let room = 0; room < r.count; room++) {
    if (r.areaM2[room] < MIN_ROOM_M2 || withDoor.has(room)) continue;
    const k = g.at(centres[room].x, centres[room].z);
    if (k < 0 || !Number.isFinite(dist[k])) continue;
    routes.push({ to: { room }, cells: trace(k), lengthM: dist[k] });
    goals.push(k);
  }
  const radius = Math.round(ROUTE_WIDTH_M / 2 / g.cell);
  const clear = routes.map((route) => widen(g, route.cells, radius));
  return { dist, routes, clear, approaches, goals };
}

/** Open floor within `radius` cells of a line of cells. */
function widen(g: Grid, cells: number[], radius: number) {
  const mask = new Uint8Array(g.n);
  const r2 = radius * radius;
  for (const k of cells) {
    const i = k % g.nx;
    const j = (k - i) / g.nx;
    for (let dj = -radius; dj <= radius; dj++) {
      for (let di = -radius; di <= radius; di++) {
        if (di * di + dj * dj > r2) continue;
        const ii = i + di;
        const jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= g.nx || jj >= g.nz) continue;
        const m = jj * g.nx + ii;
        if (seeThrough(g, m)) mask[m] = 1;
      }
    }
  }
  return mask;
}

/**
 * The floor that must stay clear while changing `room`: every route and
 * every door's approach, except the route to that room's own middle (which
 * moves when the room is divided).
 */
export function keepClear(g: Grid, c: Circulation, room: number | null) {
  const mask = new Uint8Array(g.n);
  c.routes.forEach((route, n) => {
    if ("room" in route.to && route.to.room === room) return;
    const cells = c.clear[n];
    for (let k = 0; k < g.n; k++) if (cells[k]) mask[k] = 1;
  });
  for (const cells of c.approaches.values()) {
    for (const k of cells) if (seeThrough(g, k)) mask[k] = 1;
  }
  return mask;
}

/** How far each open cell is from the nearest cell of `mask`, m (Infinity where unreachable). */
export function routeDistance(g: Grid, mask: Uint8Array) {
  const d = new Float64Array(g.n).fill(Infinity);
  const queue: number[] = [];
  for (let k = 0; k < g.n; k++) {
    if (mask[k]) {
      d[k] = 0;
      queue.push(k);
    }
  }
  for (let h = 0; h < queue.length; h++) {
    const k = queue[h];
    for (let e = k * 4; e < k * 4 + 4; e++) {
      const m = g.nb[e];
      if (m < 0 || d[m] <= d[k] + g.cell || !seeThrough(g, m)) continue;
      d[m] = d[k] + g.cell;
      queue.push(m);
    }
  }
  return d;
}

/** A small binary min-heap of cells by distance. */
class Heap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size() {
    return this.keys.length;
  }
  push(key: number, val: number) {
    const { keys, vals } = this;
    let i = keys.length;
    keys.push(key);
    vals.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (vals[p] <= val) break;
      keys[i] = keys[p];
      vals[i] = vals[p];
      i = p;
    }
    keys[i] = key;
    vals[i] = val;
  }
  pop(): [number, number] {
    const { keys, vals } = this;
    const top: [number, number] = [keys[0], vals[0]];
    const key = keys.pop()!;
    const val = vals.pop()!;
    if (keys.length) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= keys.length) break;
        const c = l + 1 < keys.length && vals[l + 1] < vals[l] ? l + 1 : l;
        if (vals[c] >= val) break;
        keys[i] = keys[c];
        vals[i] = vals[c];
        i = c;
      }
      keys[i] = key;
      vals[i] = val;
    }
    return top;
  }
}
