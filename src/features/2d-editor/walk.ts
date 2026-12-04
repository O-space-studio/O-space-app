import { gridFor } from "./airflow";
import { rooms } from "./analysis";
import type { Vec } from "./geometry";
import { cellCentre, frontDoorCells } from "./roomTypes";
import type { Doc } from "./types";

/**
 * Walking through the home in the 3D view, as if there: where the walk
 * starts. All on the 3D floor, in metres.
 */

/** How far in from the front door the walk starts, m: clear of its frame. */
const IN_FROM_DOOR_M = 0.5;

/**
 * Where a walk starts: just inside the front door, facing into the home
 * (`facing` is a unit step on the floor). With no front door, the middle of
 * the largest room, facing +y. Null when the plan has no scale yet.
 */
export function walkStart(doc: Doc): { at: Vec; facing: Vec } | null {
  const g = gridFor(doc);
  if (!g) return null;
  const r = rooms(g);
  for (const k of frontDoorCells(g, doc, r)) {
    // The doorway cell beside it says which way is in.
    for (let e = k * 4; e < k * 4 + 4; e++) {
      const door = g.nb[e];
      if (door < 0 || g.gate[door] < 0) continue;
      const a = cellCentre(g, door);
      const b = cellCentre(g, k);
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const facing = { x: (b.x - a.x) / len, y: (b.z - a.z) / len };
      return {
        at: {
          x: b.x + facing.x * IN_FROM_DOOR_M,
          y: b.z + facing.y * IN_FROM_DOOR_M,
        },
        facing,
      };
    }
  }
  if (!r.count) return null;
  const largest = r.areaM2.indexOf(Math.max(...r.areaM2));
  const centres: { x: number; z: number }[] = [];
  for (let k = 0; k < g.n; k++) {
    if (r.id[k] === largest) centres.push(cellCentre(g, k));
  }
  const mx = centres.reduce((s, c) => s + c.x, 0) / centres.length;
  const mz = centres.reduce((s, c) => s + c.z, 0) / centres.length;
  // The room's own cell nearest its middle, so an L-shaped room has it inside.
  const off = (c: { x: number; z: number }) =>
    (c.x - mx) ** 2 + (c.z - mz) ** 2;
  const near = centres.reduce((a, c) => (off(c) < off(a) ? c : a));
  return { at: { x: near.x, y: near.z }, facing: { x: 0, y: 1 } };
}
