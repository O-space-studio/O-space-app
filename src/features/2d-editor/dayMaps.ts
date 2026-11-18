import type { Grid } from "./airflow";
import { clearance, type Rooms } from "./analysis";
import { walkDistance } from "./circulation";
import { castRay, seeThrough } from "./isovist";
import {
  anchors,
  cellCentre,
  frontDoorCells,
  type RoomInfo,
} from "./roomTypes";
import type { Doc } from "./types";

/**
 * A day at home, as two maps that say why a spot suits a purpose:
 *
 * - **Footfall:** a typical day of trips (bed to bathroom, front door to
 *   the bedrooms, kitchen to the table…) walked along the shortest paths.
 *   Floor few trips pass is quiet: good for sleeping or working.
 * - **Seen from where you sit:** what can be seen from the sofa, the dining
 *   table and the kitchen. Floor seen from them is where parents can keep
 *   an eye on kids; floor seen from none of them is private.
 */

/** Where people spend time, which the "seen from" map looks from. */
export interface SitSpot {
  name: "the sofa" | "the dining table" | "the kitchen";
  at: { x: number; z: number };
}

export interface DayMaps {
  /** Trips a day passing each cell. */
  footfall: Float32Array;
  /** Per cell, which sit spots see it (bit n for `spots[n]`). */
  seen: Uint8Array;
  spots: SitSpot[];
  /** The trips walked, for the key: "12 trips a day". */
  trips: number;
}

/** Walked paths count this far either side, m: people don't walk a line. */
const PATH_HALF_M = 0.3;
/** Sit spots keep at least this far from walls, m. */
const SIT_CLEAR_M = 0.6;

type Place = { name: string; cell: number };

export function dayMaps(
  g: Grid,
  doc: Doc,
  r: Rooms,
  infos: RoomInfo[],
): DayMaps {
  const centres = anchors(g, r);
  const cellOf = (room: number) => {
    const c = centres[room];
    return c ? g.at(c.x, c.z) : -1;
  };
  const rooms = (type: RoomInfo["type"]) =>
    infos.filter((i) => i.type === type && cellOf(i.room) >= 0);
  const front = frontDoorCells(g, doc, r)[0] ?? -1;
  const living = rooms("living")[0];
  const kitchen = rooms("kitchen")[0];
  const baths = rooms("bathroom");
  const beds = [...rooms("bedroom"), ...rooms("study")];

  // Where people sit: the sofa away from the living room's walls and doors,
  // the dining table on the living room's side nearest the kitchen, and the
  // kitchen itself.
  const room = clearance(g);
  const open = (k: number) => room[k] * g.cell >= SIT_CLEAR_M;
  const spots: SitSpot[] = [];
  const nearest = (inRoom: number, to: { x: number; z: number }) => {
    let best = -1;
    let bestD = Infinity;
    for (let k = 0; k < g.n; k++) {
      if (r.id[k] !== inRoom || !open(k)) continue;
      const c = cellCentre(g, k);
      const d = Math.hypot(c.x - to.x, c.z - to.z);
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    return best;
  };
  if (living) {
    const sofa = nearest(living.room, centres[living.room]);
    if (sofa >= 0) spots.push({ name: "the sofa", at: cellCentre(g, sofa) });
    if (kitchen) {
      const table = nearest(living.room, centres[kitchen.room]);
      if (table >= 0 && table !== sofa) {
        spots.push({ name: "the dining table", at: cellCentre(g, table) });
      }
    }
  }
  if (kitchen) {
    const k = nearest(kitchen.room, centres[kitchen.room]);
    if (k >= 0) spots.push({ name: "the kitchen", at: cellCentre(g, k) });
  }

  // A typical day's trips, as (from, to, how many).
  const place = (name: string, cell: number): Place | null =>
    cell >= 0 ? { name, cell } : null;
  const door = place("front door", front);
  const sofa = spots[0]
    ? place("sofa", g.at(spots[0].at.x, spots[0].at.z))
    : null;
  const table = spots.find((s) => s.name === "the dining table");
  const cook = kitchen ? place("kitchen", cellOf(kitchen.room)) : null;
  const eat = table ? place("table", g.at(table.at.x, table.at.z)) : sofa;
  const trips: [Place | null, Place | null, number][] = [];
  const nearestBath = (from: number) => {
    let best: Place | null = null;
    let bestD = Infinity;
    const a = cellCentre(g, from);
    for (const b of baths) {
      const c = centres[b.room];
      const d = Math.hypot(c.x - a.x, c.z - a.z);
      if (d < bestD) {
        bestD = d;
        best = place(b.name, cellOf(b.room));
      }
    }
    return best;
  };
  for (const bed of beds) {
    const p = place(bed.name, cellOf(bed.room));
    if (!p) continue;
    trips.push([p, nearestBath(p.cell), 4]);
    trips.push([p, cook, 2]);
    trips.push([door, p, 2]);
  }
  trips.push([door, cook, 2], [door, sofa, 3], [cook, eat, 6]);
  if (sofa) trips.push([sofa, nearestBath(sofa.cell), 2]);

  // Walk each trip along the shortest path, one search per starting place.
  const footfall = new Float32Array(g.n);
  const half = Math.round(PATH_HALF_M / g.cell);
  let total = 0;
  const byStart = new Map<number, [Place, number][]>();
  for (const [a, b, n] of trips) {
    if (!a || !b || a.cell === b.cell) continue;
    const list = byStart.get(a.cell) ?? [];
    list.push([b, n]);
    byStart.set(a.cell, list);
  }
  for (const [start, ends] of byStart) {
    const { dist, from } = walkDistance(g, doc, r, [start]);
    for (const [end, n] of ends) {
      if (!Number.isFinite(dist[end.cell])) continue;
      total += n;
      const touched = new Set<number>();
      for (let k = end.cell; k >= 0; k = from[k]) {
        const i = k % g.nx;
        const j = (k - i) / g.nx;
        for (let dj = -half; dj <= half; dj++) {
          for (let di = -half; di <= half; di++) {
            const ii = i + di;
            const jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= g.nx || jj >= g.nz) continue;
            const m = jj * g.nx + ii;
            if (seeThrough(g, m)) touched.add(m);
          }
        }
      }
      for (const m of touched) footfall[m] += n;
    }
  }

  // What each sit spot sees.
  const seen = new Uint8Array(g.n);
  for (let k = 0; k < g.n; k++) {
    if (!seeThrough(g, k)) continue;
    const c = cellCentre(g, k);
    spots.forEach((s, n) => {
      const dx = c.x - s.at.x;
      const dz = c.z - s.at.z;
      const d = Math.hypot(dx, dz);
      if (
        d < g.cell ||
        castRay(g, s.at.x, s.at.z, Math.atan2(dz, dx)) >= d - g.cell / 2
      ) {
        seen[k] |= 1 << n;
      }
    });
  }
  return { footfall, seen, spots, trips: total };
}

/**
 * What a day at home is like in and around a space: the most trips a day
 * that pass right by it (within 1 m outside it), and which sit spots see a
 * good part of it.
 */
export function spaceFacts(g: Grid, maps: DayMaps, cells: Uint8Array) {
  const near = Math.round(1 / g.cell);
  let passing = 0;
  let count = 0;
  const seenBy = maps.spots.map(() => 0);
  for (let k = 0; k < g.n; k++) {
    if (!cells[k]) continue;
    count++;
    maps.spots.forEach((_, n) => {
      if (maps.seen[k] & (1 << n)) seenBy[n]++;
    });
    const i = k % g.nx;
    const j = (k - i) / g.nx;
    // Only edge cells look outward.
    if (cells[k - 1] && cells[k + 1] && cells[k - g.nx] && cells[k + g.nx]) {
      continue;
    }
    for (let dj = -near; dj <= near; dj++) {
      for (let di = -near; di <= near; di++) {
        const ii = i + di;
        const jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= g.nx || jj >= g.nz) continue;
        const m = jj * g.nx + ii;
        if (!cells[m]) passing = Math.max(passing, maps.footfall[m]);
      }
    }
  }
  return {
    /** Trips a day that pass right by it. */
    passing: Math.round(passing),
    /** The sit spots that see at least a fifth of it. */
    seenFrom: maps.spots
      .filter((_, n) => count && seenBy[n] / count >= 0.2)
      .map((s) => s.name),
  };
}
