import type { Appliance } from "@/lib/schema";
import { placed, type Grid } from "./airflow";
import { facingVector, type SurfaceGeo } from "./faces";
import type { Vec } from "./geometry";
import type { Doc } from "./types";

/** An aircon or fan about to be placed on the 2D plan. */
export type ApplianceSpot = Omit<Appliance, "id">;

/** How far from a wall face a click still hangs an aircon on it, in metres. */
const REACH_M = 0.6;
/** How far behind a face a click can land: on the wall itself, in metres. */
const BEHIND_M = 0.3;
/** Half an aircon's width, in metres: it stays this far from a face's ends. */
const HALF_AIRCON_M = 0.4;

/**
 * Whether the airflow will use it: it acts from open floor indoors, by the
 * same rule the simulation uses.
 */
export function works(doc: Doc, grid: Grid, spot: ApplianceSpot) {
  const appliances = [{ ...spot, id: "new", on: true }];
  return placed({ ...doc, appliances }, grid).length > 0;
}

/**
 * An aircon on the wall face nearest `at` (drawing units), blowing into the
 * room, as placing one in 3D does. Null when no face indoors is in reach.
 */
export function airconSpot(
  doc: Doc,
  surfaces: SurfaceGeo[],
  grid: Grid,
  at: Vec,
): ApplianceSpot | null {
  const m = doc.scale?.metresPerUnit;
  if (!m) return null;
  const half = HALF_AIRCON_M / m;
  let best: { spot: ApplianceSpot; distance: number } | null = null;
  for (const s of surfaces) {
    const eastWest = s.runs === "east-west";
    const [along, across] = eastWest ? [at.x, at.y] : [at.y, at.x];
    if (along < s.from || along > s.to) continue;
    // How far into the room the click is; negative behind the face.
    const dir = facingVector(s.facing);
    const out = (across - s.at) * (eastWest ? dir.y : dir.x);
    if (out > REACH_M / m || out < -BEHIND_M / m) continue;
    // A face too short for a whole aircon takes it at its middle.
    const pos =
      s.to - s.from < 2 * half
        ? (s.from + s.to) / 2
        : Math.min(s.to - half, Math.max(s.from + half, along));
    const spot: ApplianceSpot = {
      type: "aircon",
      x: eastWest ? pos : s.at,
      y: eastWest ? s.at : pos,
      facing: s.facing,
    };
    const distance = Math.abs(out);
    if ((!best || distance < best.distance) && works(doc, grid, spot)) {
      best = { spot, distance };
    }
  }
  return best?.spot ?? null;
}

/** A fan standing (or hanging) at `at`, if that's open floor indoors. */
export function fanSpot(
  doc: Doc,
  grid: Grid,
  type: "ceiling-fan" | "floor-fan",
  at: Vec,
): ApplianceSpot | null {
  const spot: ApplianceSpot = {
    type,
    x: at.x,
    y: at.y,
    facing: "south",
    ...(type === "floor-fan" && { turnDeg: 180 }),
  };
  return works(doc, grid, spot) ? spot : null;
}
