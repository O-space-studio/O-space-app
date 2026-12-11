import type { Furniture } from "@/lib/schema";
import { pieceCorners, turned } from "./furniture3d";
import type { Vec } from "./geometry";
import type { Doc } from "./types";
import { fromFloor, toFloor } from "./walls3d";

/** Floor kept in front of a set, to pull out a chair or get into bed, m. */
export const FRONT_M = 0.8;

/**
 * The floor a set of furniture needs: the box round its pieces, in their
 * own frame, reaching `FRONT_M` past the front: four corners, and where its
 * label goes (in the free floor in front), in drawing units. Null without a
 * scale or when the pieces aren't all turned alike.
 */
export function setOutline(
  doc: Doc,
  pieces: Furniture[],
): { corners: Vec[]; labelAt: Vec } | null {
  const turn = pieces[0]?.turnDeg;
  if (turn === undefined || pieces.some((p) => p.turnDeg !== turn)) {
    return null;
  }
  // Every corner on the floor, turned back into the set's own frame.
  const local: Vec[] = [];
  for (const p of pieces) {
    for (const c of pieceCorners(doc, p) ?? []) {
      const f = toFloor(doc, c);
      if (!f) return null;
      local.push(turned(-turn, f.x, f.y));
    }
  }
  if (!local.length) return null;
  const x0 = Math.min(...local.map((c) => c.x));
  const x1 = Math.max(...local.map((c) => c.x));
  const z0 = Math.min(...local.map((c) => c.y));
  // The front is +z in a piece's own frame.
  const z1 = Math.max(...local.map((c) => c.y)) + FRONT_M;
  const out: Vec[] = [];
  for (const [x, z] of [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
    [(x0 + x1) / 2, z1 - FRONT_M / 2],
  ]) {
    const p = fromFloor(doc, turned(turn, x, z));
    if (!p) return null;
    out.push(p);
  }
  return { corners: out.slice(0, 4), labelAt: out[4] };
}
