import type { Appliance } from "@/lib/schema";

/** A standing fan's speeds, as the share of full speed that's saved. */
export const SPEEDS = [
  { label: "Low", value: 0.35 },
  { label: "Med", value: 0.65 },
  { label: "High", value: 1 },
] as const;

/** The speed button to light for a saved speed, which may be any share. */
export function nearestSpeed(speed = 1) {
  return SPEEDS.reduce((best, s) =>
    Math.abs(s.value - speed) < Math.abs(best.value - speed) ? s : best,
  ).value;
}

const FACING_DEG = { north: 0, east: 90, south: 180, west: 270 };

/** Which way a standing fan is turned: 0 is the top of the plan, clockwise. */
export function turnOf(a: Pick<Appliance, "turnDeg" | "facing">) {
  return a.turnDeg ?? FACING_DEG[a.facing];
}

/** One 45° step round, staying within 0 to 359. */
export function rotate(deg: number, step: 1 | -1) {
  return (deg + step * 45 + 360) % 360;
}

const POINTS = [
  "Up",
  "Up right",
  "Right",
  "Down right",
  "Down",
  "Down left",
  "Left",
  "Up left",
];

/** The direction in words, as seen on the plan. */
export function pointing(deg: number) {
  return POINTS[Math.round(deg / 45) % 8];
}
