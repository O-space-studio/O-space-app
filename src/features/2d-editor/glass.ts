import type { EditorWall } from "./types";

/**
 * ö.Wall glass panels, from the ö.Wall technical data sheet: 600, 900 and
 * 1200 mm wide, 54 mm thick, floor to ceiling like the solid panels.
 */
export const GLASS_WIDTHS_MM = [1200, 900, 600] as const;

/** Every run those widths can make is a whole number of these, from 600 mm. */
export const GLASS_STEP_MM = 300;

/** The narrowest glass panel, so the shortest run. */
export const GLASS_MIN_MM = GLASS_WIDTHS_MM[GLASS_WIDTHS_MM.length - 1];

const LARGEST = GLASS_WIDTHS_MM[0];

/** The nearest width a run of glass panels can be: whole 300 mm steps, at least 600 mm. */
export function glassRunMm(mm: number) {
  return Math.max(GLASS_MIN_MM, Math.round(mm / GLASS_STEP_MM) * GLASS_STEP_MM);
}

/**
 * The glass panels for a run, largest first and as few as possible. The
 * run is rounded with `glassRunMm` first. 1200s go first; whatever is left
 * is one 600 or 900 panel, except 300, which trades a 1200 for 900 + 600.
 */
export function splitGlass(mm: number): number[] {
  const run = glassRunMm(mm);
  const large = Math.floor(run / LARGEST);
  const rest = run - large * LARGEST;
  if (rest === GLASS_STEP_MM) {
    return [...Array<number>(large - 1).fill(LARGEST), 900, 600];
  }
  return [...Array<number>(large).fill(LARGEST), ...(rest ? [rest] : [])];
}

/**
 * The Window tool and the Glass panel tool are one tool in two parts of the
 * editor. Both put glass in a wall to let light through. In Existing walls,
 * a window records glass the flat already has, in its own walls. In New
 * walls, a glass panel is an ö.Wall panel you add to a partition: full
 * height, made to order in the widths above, and part of what you buy.
 */
export function glassToolTakes(
  partitions: boolean,
  wall: Pick<EditorWall, "origin">,
) {
  return partitions ? wall.origin === "user" : wall.origin !== "user";
}

/** Why the tool won't go in a wall it doesn't take. */
export function glassToolRefusal(partitions: boolean) {
  return partitions
    ? "Glass panels go in your ö.Wall partitions. Windows in the flat's own walls belong in Existing walls."
    : "That's an ö.Wall partition. Add glass panels to it in New walls.";
}
