import { gridFor, type Grid } from "./airflow";
import { facingVector, type SurfaceGeo } from "./faces";
import type { Doc } from "./types";
import { toFloor } from "./walls3d";

/** How far in front of a face to look for the home, metres. */
const IN_FRONT_M = 0.2;

/**
 * Whether a wall face can take a finish. Every face of the walls the user
 * drew can. So can the plan's own walls, structural ones included, on the
 * side that faces into the home; not the side facing outdoors or the
 * corridor, which isn't theirs to clad. `grid` is `gridFor(doc)`, passed in
 * when checking many faces.
 */
export function canFinish(
  doc: Doc,
  surface: SurfaceGeo,
  grid: Grid | null = gridFor(doc),
) {
  if (surface.parts.every((p) => p.wall.origin === "user")) return true;
  if (!grid || !doc.scale) return false;
  const ahead = IN_FRONT_M / doc.scale.metresPerUnit;
  const d = facingVector(surface.facing);
  // A quarter, half and three quarters along: any of them indoors will do, so
  // a doorway in front of one point doesn't count the face out.
  return [0.25, 0.5, 0.75].some((t) => {
    const along = surface.from + (surface.to - surface.from) * t;
    const p =
      surface.runs === "east-west"
        ? { x: along, y: surface.at + d.y * ahead }
        : { x: surface.at + d.x * ahead, y: along };
    const f = toFloor(doc, p);
    const k = f ? grid.at(f.x, f.y) : -1;
    return k >= 0 && !grid.solid[k] && grid.out[k] < 0;
  });
}
