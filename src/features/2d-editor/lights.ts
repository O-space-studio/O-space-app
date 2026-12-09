import type { Light } from "@/lib/schema";
import type { Vec } from "./geometry";
import type { RoomType } from "./roomTypes";
import { roomAtFloor, roomSeed, type Rooms } from "./rooms";
import type { Doc } from "./types";
import { fromFloor, toFloor } from "./walls3d";

/**
 * Ceiling lights, for the 3D view's realism: their tones, and where they'd
 * usually go in each kind of room. No three.js here.
 */

/** Each tone's name and colour temperature, with its light colour. */
export const TONES: Record<
  Light["tone"],
  { label: string; kelvin: number; color: string }
> = {
  cool: { label: "Cool", kelvin: 6500, color: "#fff9fd" },
  "warm-white": { label: "Warm white", kelvin: 4000, color: "#ffd1a3" },
  warm: { label: "Warm", kelvin: 2700, color: "#ffa957" },
};

/** How bright each kind of room is usually lit, lux, and in what tone. */
const ROOM_LIGHT: Record<RoomType, { lux: number; tone: Light["tone"] }> = {
  living: { lux: 150, tone: "warm" },
  bedroom: { lux: 100, tone: "warm" },
  study: { lux: 250, tone: "warm-white" },
  kitchen: { lux: 250, tone: "warm-white" },
  bathroom: { lux: 200, tone: "cool" },
  storage: { lux: 100, tone: "warm-white" },
  corridor: { lux: 100, tone: "warm-white" },
  other: { lux: 150, tone: "warm-white" },
};

/** Light a downlight puts on the floor, lumens: about 80% of its 900 lm. */
const DOWNLIGHT_LM = 700;
/** How far in from the room's edge lights go, m. */
const INSET_M = 0.5;
/** A pendant takes the place of downlights this near it, m. */
const PENDANT_CLEAR_M = 0.8;

/**
 * Lights for every room, as an electrician would put them: downlights in an
 * even grid, enough for the room's kind and size (rounded up to whole rows),
 * and a pendant over each dining table. `types` is each room's kind, or null for unknown ("other").
 */
export function autoLights(
  doc: Doc,
  found: Rooms,
  types: readonly (RoomType | null)[],
): Omit<Light, "id">[] {
  const tables = (doc.furniture ?? []).flatMap((f) => {
    const at = f.type === "dining-table" && toFloor(doc, f);
    return at ? [at] : [];
  });
  return found.rooms.flatMap((room, i) => {
    const { lux, tone } = ROOM_LIGHT[types[i] ?? "other"];
    const inside = (p: Vec) => roomAtFloor(found, p) === i;
    const pendants = tables.filter(inside);
    const { minX, maxX, minY, maxY } = room.bounds;
    const w = Math.max(maxX - minX - 2 * INSET_M, 0);
    const d = Math.max(maxY - minY - 2 * INSET_M, 0);
    const count = Math.max(1, Math.round((room.areaM2 * lux) / DOWNLIGHT_LM));
    const cols = Math.max(
      1,
      Math.round(Math.sqrt((count * (w || 1)) / (d || 1))),
    );
    const rows = Math.max(1, Math.ceil(count / cols));
    const grid: Vec[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        grid.push({
          x: minX + INSET_M + (w * (c + 0.5)) / cols,
          y: minY + INSET_M + (d * (r + 0.5)) / rows,
        });
      }
    }
    const downs = grid
      .filter(inside)
      .filter((p) =>
        pendants.every(
          (t) => Math.hypot(p.x - t.x, p.y - t.y) > PENDANT_CLEAR_M,
        ),
      );
    const placed = [
      ...downs.map((p) => ({ type: "downlight" as const, p })),
      ...pendants.map((p) => ({ type: "pendant" as const, p })),
    ].flatMap(({ type, p }) => {
      const at = fromFloor(doc, p);
      return at ? [{ type, ...at, tone }] : [];
    });
    // An L-shaped room's grid can miss it altogether: one in its middle.
    const seed = !placed.length && roomSeed(doc, found, i);
    return seed ? [{ type: "downlight" as const, ...seed, tone }] : placed;
  });
}
