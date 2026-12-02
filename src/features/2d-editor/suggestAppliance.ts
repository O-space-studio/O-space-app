import { placed, type AirField, type Grid } from "./airflow";
import type { Rooms } from "./analysis";
import { facingVector, type SurfaceGeo } from "./faces";
import { STILL_MS } from "./fluid";
import { airconSpot, fanSpot, type ApplianceSpot } from "./placeAppliance";
import type { RoomInfo } from "./roomTypes";
import type { Doc } from "./types";
import { fromFloor } from "./walls3d";

/**
 * Where an aircon or fan could go in each living room and bedroom. These are
 * rules of thumb, not a simulation of every spot: an aircon faces the most
 * open floor, and a fan goes where it reaches the most still air.
 */

export interface Suggestion {
  /** Stays the same while the room does, so an ignored one stays ignored. */
  id: string;
  room: string;
  spot: ApplianceSpot;
}

type Room = Pick<RoomInfo, "room" | "type" | "name">;

/** How far apart aircon spots are tried along a wall, in metres. */
const STEP_M = 0.5;
/** How far an aircon's air is followed, in metres. */
const THROW_M = 6;
/** Fan spots are tried every this many grid cells. */
const FAN_EVERY = 5;
/** How far a floor fan is taken to reach, in metres. */
const FAN_REACH_M = 2;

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
      if (!spot) continue;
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

function bestFan(
  doc: Doc,
  grid: Grid,
  roomMap: Rooms,
  room: number,
  air: AirField,
) {
  const centre = (k: number) => ({
    x: grid.minX + ((k % grid.nx) + 0.5) * grid.cell,
    z: grid.minZ + (Math.floor(k / grid.nx) + 0.5) * grid.cell,
  });
  const speed = (p: { x: number; z: number }) => {
    const i = Math.floor((p.x - air.x0) / air.cell);
    const j = Math.floor((p.z - air.z0) / air.cell);
    return i >= 0 && i < air.nx && j >= 0 && j < air.nz
      ? air.speed[j * air.nx + i]
      : null;
  };
  const cells: number[] = [];
  for (let k = 0; k < grid.n; k++) if (roomMap.id[k] === room) cells.push(k);
  const still = cells.map(centre).filter((p) => {
    const s = speed(p);
    return s !== null && s < STILL_MS;
  });
  let best: { spot: ApplianceSpot; score: number } | null = null;
  for (const k of cells) {
    if ((k % grid.nx) % FAN_EVERY || Math.floor(k / grid.nx) % FAN_EVERY) {
      continue;
    }
    const at = centre(k);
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

/**
 * One suggestion at most per living room or bedroom: an aircon if it has
 * none, otherwise a fan if it has none and the airflow is known.
 */
export function suggestAppliances(
  doc: Doc,
  grid: Grid,
  surfaces: SurfaceGeo[],
  roomMap: Rooms,
  rooms: Room[],
  air: AirField | null,
): Suggestion[] {
  if (!doc.scale) return [];
  // Switched-off ones still count as being there.
  const there = placed(
    { ...doc, appliances: doc.appliances?.map((a) => ({ ...a, on: true })) },
    grid,
  ).map((p) => ({ type: p.a.type, room: roomMap.id[p.k] }));

  return rooms.flatMap(({ room, type, name }) => {
    if (type !== "living" && type !== "bedroom") return [];
    const mine = there.filter((a) => a.room === room);
    const spot = !mine.some((a) => a.type === "aircon")
      ? bestAircon(doc, grid, surfaces, roomMap, room)
      : air && mine.every((a) => a.type === "aircon")
        ? bestFan(doc, grid, roomMap, room, air)
        : null;
    return spot ? [{ id: `${spot.type}-${name}`, room: name, spot }] : [];
  });
}
