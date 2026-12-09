import { gridFor } from "./airflow";
import { rooms } from "./analysis";
import { footprint, overlaps } from "./furniture3d";
import type { Vec } from "./geometry";
import { cellCentre, frontDoorCells } from "./roomTypes";
import type { Doc } from "./types";
import { buildScene, toFloor } from "./walls3d";

/**
 * Walking through the home in the 3D view, as if there: where the walk
 * starts, and each step, kept out of walls and furniture. All on the 3D
 * floor, in metres.
 */

/** How far in from the middle of the front doorway the walk starts, m. */
const IN_FROM_DOOR_M = 0.6;

/**
 * Where a walk starts: just inside the front door (`door`, its opening id),
 * facing into the home (`facing` is a unit step on the floor). With no front
 * door, the middle of the largest room, facing +y. Null when the plan has no
 * scale yet.
 */
export function walkStart(
  doc: Doc,
): { at: Vec; facing: Vec; door?: string } | null {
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
      // In from the middle of the doorway, not its edge.
      const gap: { x: number; z: number }[] = [];
      for (let m = 0; m < g.n; m++) {
        if (g.gate[m] === g.gate[door]) gap.push(cellCentre(g, m));
      }
      const mx = gap.reduce((s, c) => s + c.x, 0) / gap.length;
      const mz = gap.reduce((s, c) => s + c.z, 0) / gap.length;
      return {
        at: {
          x: mx + facing.x * IN_FROM_DOOR_M,
          y: mz + facing.y * IN_FROM_DOOR_M,
        },
        facing,
        door: g.gates[g.gate[door]],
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

/** Half the width of the floor a person takes, m. */
const BODY_HALF_M = 0.2;
/** Walls lower than this off the floor are in the way; lintels over doors aren't. */
const UNDER_M = 0.3;

/**
 * What a walker can't walk into: walls, glass to the floor, furniture but
 * rugs, and the doorways of the doors `shut`.
 */
export function walkBlockers(doc: Doc, shut: readonly string[] = []): Vec[][] {
  const scene = buildScene(doc);
  const walls = (scene?.prisms ?? [])
    .filter((p) => p.bottom < UNDER_M)
    .map((p) => p.outline);
  const doors = (scene?.doors ?? [])
    .filter((d) => shut.includes(d.id))
    .map((d) => {
      // The doorway: its width along the wall, the wall's thickness across.
      const [x, , z] = d.base;
      const [ax, , az] = d.along;
      const w = d.width / 2;
      const t = d.thickness / 2;
      return [
        { x: x - ax * w + az * t, y: z - az * w - ax * t },
        { x: x + ax * w + az * t, y: z + az * w - ax * t },
        { x: x + ax * w - az * t, y: z + az * w + ax * t },
        { x: x - ax * w - az * t, y: z - az * w + ax * t },
      ];
    });
  const pieces = (doc.furniture ?? []).flatMap((f) => {
    const at = toFloor(doc, f);
    if (!at || f.type === "rug") return [];
    return [footprint(f).map((c) => ({ x: at.x + c.x, y: at.y + c.y }))];
  });
  return [...walls, ...doors, ...pieces];
}

/**
 * Where a walker at `at` ends up stepping by `move`: all the way, or failing
 * that only across or only along, so they slide along a wall instead of
 * sticking to it. A walker already inside something walks freely out.
 */
export function walkStep(at: Vec, move: Vec, blockers: readonly Vec[][]): Vec {
  const hits = (p: Vec) => {
    const h = BODY_HALF_M;
    const body = [
      { x: p.x - h, y: p.y - h },
      { x: p.x + h, y: p.y - h },
      { x: p.x + h, y: p.y + h },
      { x: p.x - h, y: p.y + h },
    ];
    return blockers.some((b) => overlaps(body, b));
  };
  const tries = [move, { x: move.x, y: 0 }, { x: 0, y: move.y }].map((m) => ({
    x: at.x + m.x,
    y: at.y + m.y,
  }));
  if (hits(at)) return tries[0];
  return tries.find((p) => !hits(p)) ?? at;
}

/**
 * The `count` lights to keep on while walking, as indices into `lights`
 * (each with the floor point it lights and that point's room, or -1): those
 * lighting the walker's room first, then the nearest. Lighting every window
 * costs more than all else in a frame; the count stays the same as the
 * walker moves so the shaders aren't rebuilt.
 */
export function nearLights(
  lights: readonly { at: Vec; room: number }[],
  at: Vec,
  room: number,
  count: number,
): Set<number> {
  const far = (i: number) =>
    (room >= 0 && lights[i].room === room ? 0 : 1e6) +
    (lights[i].at.x - at.x) ** 2 +
    (lights[i].at.y - at.y) ** 2;
  return new Set(
    lights
      .map((_, i) => i)
      .sort((a, b) => far(a) - far(b))
      .slice(0, count),
  );
}
