import { placed, type AirField, type Grid } from "./airflow";
import type { Rooms } from "./analysis";
import { facingVector, type SurfaceGeo } from "./faces";
import { wallEnds } from "./geometry";
import { STILL_MS } from "./fluid";
import { airconSpot, fanSpot, type ApplianceSpot } from "./placeAppliance";
import type { Doc } from "./types";
import { fromFloor } from "./walls3d";

/**
 * Where an aircon or fan could go in the rooms that need one. These are
 * rules of thumb, not a simulation of every spot: an aircon faces the most
 * open floor, a standing fan goes where it reaches the most still air, and a
 * ceiling fan near the middle of the room.
 */

export interface Suggestion {
  /** Stays the same while the room does, so an ignored one stays ignored. */
  id: string;
  room: string;
  spot: ApplianceSpot;
}

/**
 * A room to suggest for, and why: "stuffy" wants a fan, "warm" an aircon (a
 * fan if it has one), and "aircon" only an aircon, asked for by the user.
 */
export interface Want {
  room: number;
  name: string;
  need: "stuffy" | "warm" | "aircon";
}

/**
 * What to suggest for, only once the user asks: aircons while one is being
 * added, else a fan or aircon for the room whose button was clicked.
 */
export function wantsFor(
  infos: { room: number; name: string; type: string }[],
  placing: ApplianceSpot["type"] | null,
  asked: Omit<Want, "name"> | null,
): Want[] {
  if (placing === "aircon") {
    return infos
      .filter((i) => i.type === "living" || i.type === "bedroom")
      .map(({ room, name }) => ({ room, name, need: "aircon" }));
  }
  if (placing) return [];
  return infos
    .filter((i) => i.room === asked?.room)
    .map(({ room, name }) => ({ room, name, need: asked!.need }));
}

/** How far apart aircon spots are tried along a wall, in metres. */
const STEP_M = 0.25;
/** How far an aircon's air is followed, in metres. */
const THROW_M = 6;
/** Fan spots are tried every this many grid cells. */
const FAN_EVERY = 5;
/** How far a standing fan is taken to reach, in metres. */
const FAN_REACH_M = 2;
/** How far a ceiling fan's spot is kept from the standing fan's, in metres. */
const APART_M = 1;

/** Whether an aircon there would hang over a window or door. */
function onOpening(doc: Doc, spot: ApplianceSpot) {
  const half = 0.4 / doc.scale!.metresPerUnit;
  const eastWest = spot.facing === "north" || spot.facing === "south";
  const [along, across] = eastWest
    ? (["x", "y"] as const)
    : (["y", "x"] as const);
  return doc.openings.some((o) => {
    const wall = doc.walls.find((w) => w.id === o.wallId);
    const ends = wall && wallEnds(doc, wall);
    if (!wall || !ends) return false;
    const [a, b] = ends;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const at = (d: number) => ({
      x: a.x + ((b.x - a.x) * d) / length,
      y: a.y + ((b.y - a.y) * d) / length,
    });
    const from = at(o.offset);
    const to = at(o.offset + o.width);
    return (
      Math.abs(to[along] - from[along]) > Math.abs(to[across] - from[across]) &&
      Math.abs(spot[across] - from[across]) <= wall.thickness &&
      spot[along] + half > Math.min(from[along], to[along]) &&
      spot[along] - half < Math.max(from[along], to[along])
    );
  });
}

/** The floor open to a straight line from the outlet, within 45° of ahead. */
function reach(
  grid: Grid,
  roomMap: Rooms,
  room: number,
  from: { x: number; z: number; dir: { x: number; y: number } },
) {
  const seen = new Set<number>();
  const ahead = Math.atan2(from.dir.y, from.dir.x);
  for (let turn = -45; turn <= 45; turn += 5) {
    const angle = ahead + (turn * Math.PI) / 180;
    for (let d = 0; d < THROW_M; d += grid.cell) {
      const k = grid.at(
        from.x + Math.cos(angle) * d,
        from.z + Math.sin(angle) * d,
      );
      if (k < 0 || roomMap.id[k] !== room) break;
      seen.add(k);
    }
  }
  return seen.size;
}

function bestAircon(
  doc: Doc,
  grid: Grid,
  surfaces: SurfaceGeo[],
  roomMap: Rooms,
  room: number,
) {
  const m = doc.scale!.metresPerUnit;
  let best: { spot: ApplianceSpot; score: number } | null = null;
  for (const s of surfaces) {
    const dir = facingVector(s.facing);
    for (let pos = s.from; pos <= s.to; pos += STEP_M / m) {
      // Just inside the room from this point of the wall.
      const spot = airconSpot(
        doc,
        surfaces,
        grid,
        s.runs === "east-west"
          ? { x: pos, y: s.at + (dir.y * 0.1) / m }
          : { x: s.at + (dir.x * 0.1) / m, y: pos },
      );
      if (!spot || onOpening(doc, spot)) continue;
      const [on] = placed(
        { ...doc, appliances: [{ ...spot, id: "try", on: true }] },
        grid,
      );
      if (!on || roomMap.id[on.k] !== room) continue;
      const score = reach(grid, roomMap, room, on);
      if (!best || score > best.score) best = { spot, score };
    }
  }
  return best?.spot ?? null;
}

/** The middle of a grid cell, in metres. */
function centre(grid: Grid, k: number) {
  return {
    x: grid.minX + ((k % grid.nx) + 0.5) * grid.cell,
    z: grid.minZ + (Math.floor(k / grid.nx) + 0.5) * grid.cell,
  };
}

/** The open floor nearest the room's middle, clear of `avoid`. */
function ceilingFan(
  doc: Doc,
  grid: Grid,
  roomMap: Rooms,
  room: number,
  avoid: ApplianceSpot | null,
) {
  const cells: { x: number; z: number }[] = [];
  for (let k = 0; k < grid.n; k++) {
    if (roomMap.id[k] === room) cells.push(centre(grid, k));
  }
  const mid = {
    x: cells.reduce((a, p) => a + p.x, 0) / cells.length,
    z: cells.reduce((a, p) => a + p.z, 0) / cells.length,
  };
  const off = (p: { x: number; z: number }) =>
    Math.hypot(p.x - mid.x, p.z - mid.z);
  const apart = APART_M / doc.scale!.metresPerUnit;
  for (const p of cells.sort((a, b) => off(a) - off(b))) {
    const point = fromFloor(doc, { x: p.x, y: p.z });
    if (
      !point ||
      (avoid && Math.hypot(point.x - avoid.x, point.y - avoid.y) < apart)
    ) {
      continue;
    }
    const spot = fanSpot(doc, grid, "ceiling-fan", point);
    if (spot) return spot;
  }
  return null;
}

function bestFan(
  doc: Doc,
  grid: Grid,
  roomMap: Rooms,
  room: number,
  air: AirField,
) {
  const speed = (p: { x: number; z: number }) => {
    const i = Math.floor((p.x - air.x0) / air.cell);
    const j = Math.floor((p.z - air.z0) / air.cell);
    return i >= 0 && i < air.nx && j >= 0 && j < air.nz
      ? air.speed[j * air.nx + i]
      : null;
  };
  const cells: number[] = [];
  for (let k = 0; k < grid.n; k++) if (roomMap.id[k] === room) cells.push(k);
  const still = cells
    .map((k) => centre(grid, k))
    .filter((p) => {
      const s = speed(p);
      return s !== null && s < STILL_MS;
    });
  let best: { spot: ApplianceSpot; score: number } | null = null;
  for (const k of cells) {
    if ((k % grid.nx) % FAN_EVERY || Math.floor(k / grid.nx) % FAN_EVERY) {
      continue;
    }
    const at = centre(grid, k);
    const near = still.filter(
      (p) => Math.hypot(p.x - at.x, p.z - at.z) <= FAN_REACH_M,
    );
    if (!near.length || (best && near.length <= best.score)) continue;
    const point = fromFloor(doc, { x: at.x, y: at.z });
    const spot = point && fanSpot(doc, grid, "floor-fan", point);
    if (!spot) continue;
    // Turned towards the middle of the still air it reaches.
    const dx = near.reduce((a, p) => a + p.x - at.x, 0);
    const dz = near.reduce((a, p) => a + p.z - at.z, 0);
    const turnDeg = Math.round((Math.atan2(dx, -dz) * 180) / Math.PI + 360);
    best = { spot: { ...spot, turnDeg: turnDeg % 360 }, score: near.length };
  }
  return best?.spot ?? null;
}

/** What's on the plan, by room. Switched-off ones still count as there. */
function there(doc: Doc, grid: Grid, roomMap: Rooms) {
  return placed(
    { ...doc, appliances: doc.appliances?.map((a) => ({ ...a, on: true })) },
    grid,
  ).map((p) => ({ type: p.a.type, room: roomMap.id[p.k] }));
}

/** The rooms that already have an aircon. */
export function airconRooms(doc: Doc, grid: Grid, roomMap: Rooms) {
  return new Set(
    there(doc, grid, roomMap)
      .filter((a) => a.type === "aircon")
      .map((a) => a.room),
  );
}

/**
 * For each room asked about: one aircon, or a floor and a ceiling fan to
 * choose between. Fans need the airflow to be known, and still air nearby.
 */
export function suggestAppliances(
  doc: Doc,
  grid: Grid,
  surfaces: SurfaceGeo[],
  roomMap: Rooms,
  wants: Want[],
  air: AirField | null,
): Suggestion[] {
  if (!doc.scale) return [];
  const all = there(doc, grid, roomMap);

  return wants.flatMap(({ room, name, need }) => {
    const mine = all.filter((a) => a.room === room);
    const cooled = mine.some((a) => a.type === "aircon");
    const fanned = mine.some((a) => a.type !== "aircon");
    let spots: (ApplianceSpot | null)[] = [];
    if (need !== "stuffy" && !cooled) {
      spots = [bestAircon(doc, grid, surfaces, roomMap, room)];
    } else if (need !== "aircon" && !fanned && air) {
      const floor = bestFan(doc, grid, roomMap, room, air);
      // No still air to reach: no fan of either kind.
      if (floor) {
        spots = [floor, ceilingFan(doc, grid, roomMap, room, floor)];
      }
    }
    return spots.flatMap((spot) =>
      spot ? [{ id: `${spot.type}-${name}`, room: name, spot }] : [],
    );
  });
}
