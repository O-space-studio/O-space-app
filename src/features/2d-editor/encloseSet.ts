import type { Furniture } from "@/lib/schema";
import { pieceCorners, turned } from "./furniture3d";
import { wallEnds, type Vec } from "./geometry";
import { panelWall } from "./suggest";
import type { Doc } from "./types";

/** Floor kept in front of a set, to pull out a chair or get into bed, m. */
const FRONT_M = 0.8;
/** How far past a side a wall may be for that side to count as walled, m. */
const REACH_M = 0.3;

type Side = "n" | "e" | "s" | "w";
const SIDES: Side[] = ["n", "e", "s", "w"];

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A side's line, drawing units, running clockwise round the box. */
function line(b: Box, side: Side): [Vec, Vec] {
  return {
    n: [
      { x: b.x0, y: b.y0 },
      { x: b.x1, y: b.y0 },
    ],
    e: [
      { x: b.x1, y: b.y0 },
      { x: b.x1, y: b.y1 },
    ],
    s: [
      { x: b.x1, y: b.y1 },
      { x: b.x0, y: b.y1 },
    ],
    w: [
      { x: b.x0, y: b.y1 },
      { x: b.x0, y: b.y0 },
    ],
  }[side] as [Vec, Vec];
}

/** The box with one side moved `by` outward. */
function pushed(b: Box, side: Side, by: number): Box {
  return {
    n: { ...b, y0: b.y0 - by },
    e: { ...b, x1: b.x1 + by },
    s: { ...b, y1: b.y1 + by },
    w: { ...b, x0: b.x0 - by },
  }[side];
}

/**
 * The floor a set takes, with room in front, and which of its sides are
 * open: a side with a wall along it (within reach) is moved onto that
 * wall's middle line, so lines on the open sides meet it. Null without a
 * scale, or when the set isn't square to the walls.
 */
export function setSpace(doc: Doc, pieces: Furniture[]) {
  const turn = pieces[0]?.turnDeg;
  if (
    !doc.scale ||
    turn === undefined ||
    turn % 90 !== 0 ||
    pieces.some((p) => p.turnDeg !== turn)
  ) {
    return null;
  }
  const units = (metres: number) => metres / doc.scale!.metresPerUnit;
  const corners = pieces.flatMap((p) => pieceCorners(doc, p) ?? []);
  let box: Box = {
    x0: Math.min(...corners.map((c) => c.x)),
    y0: Math.min(...corners.map((c) => c.y)),
    x1: Math.max(...corners.map((c) => c.x)),
    y1: Math.max(...corners.map((c) => c.y)),
  };
  // The front is +z in a piece's own frame.
  const f = turned(turn, 0, 1);
  const front: Side =
    f.y > 0.5 ? "s" : f.y < -0.5 ? "n" : f.x > 0.5 ? "e" : "w";
  box = pushed(box, front, units(FRONT_M));

  const open: Side[] = [];
  const moves: [Side, number][] = [];
  for (const side of SIDES) {
    const [a, b] = line(box, side);
    const across = side === "n" || side === "s";
    const len = across ? Math.abs(b.x - a.x) : Math.abs(b.y - a.y);
    const out = side === "n" || side === "w" ? -1 : 1;
    let covered = 0;
    let best = { length: 0, by: 0 };
    for (const w of doc.walls) {
      const ends = wallEnds(doc, w);
      if (!ends) continue;
      const [p, q] = ends;
      // Only walls running the same way as the side.
      if (across ? p.y !== q.y : p.x !== q.x) continue;
      const by = across ? (p.y - a.y) * out : (p.x - a.x) * out;
      if (by < 0 || by > units(REACH_M) + w.thickness) continue;
      const [lo, hi] = across
        ? [Math.min(a.x, b.x), Math.max(a.x, b.x)]
        : [Math.min(a.y, b.y), Math.max(a.y, b.y)];
      const length =
        Math.min(hi, Math.max(across ? p.x : p.y, across ? q.x : q.y)) -
        Math.max(lo, Math.min(across ? p.x : p.y, across ? q.x : q.y));
      if (length <= 0) continue;
      covered += length;
      if (length > best.length) best = { length, by };
    }
    if (covered >= 0.9 * len) moves.push([side, best.by]);
    else open.push(side);
  }
  for (const [side, by] of moves) box = pushed(box, side, by);
  return {
    box,
    open,
    front,
    at: { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 },
  };
}

const NOT_SQUARE = "Turn it square to the walls in 3D first.";
const WALLED = "It already has walls all round.";

/** Room boundaries along a set's open sides, and where its room tag goes. */
export function openSpace(
  doc: Doc,
  pieces: Furniture[],
): { error: string } | { at: Vec; lines: [Vec, Vec][] } {
  const space = setSpace(doc, pieces);
  if (!space) return { error: NOT_SQUARE };
  if (!space.open.length) return { error: WALLED };
  return {
    at: space.at,
    lines: space.open.map((side) => line(space.box, side)),
  };
}

/**
 * ö.Walls along a set's open sides, half a wall outside so they clear the
 * furniture, with a door in the front wall (or the longest one that takes
 * it). The plan with them added, and where the room tag goes.
 */
export function walledSpace(
  doc: Doc,
  pieces: Furniture[],
  thickness: number,
): { error: string } | { doc: Doc; at: Vec } {
  const space = setSpace(doc, pieces);
  if (!space) return { error: NOT_SQUARE };
  if (!space.open.length) return { error: WALLED };
  const m = (metres: number) => metres / doc.scale!.metresPerUnit;
  let box = space.box;
  for (const side of space.open) box = pushed(box, side, thickness / 2);
  const length = (side: Side) => {
    const [a, b] = line(box, side);
    return Math.hypot(b.x - a.x, b.y - a.y);
  };
  // Front first, then the rest longest first.
  const doorFirst = [...space.open].sort((p, q) =>
    p === space.front ? -1 : q === space.front ? 1 : length(q) - length(p),
  );
  for (const doorSide of doorFirst) {
    let next: Doc | null = doc;
    for (const side of space.open) {
      if (!next) break;
      const [a, b] = line(box, side);
      next = panelWall(
        next,
        a,
        b,
        thickness,
        side === doorSide ? "p" : null,
        m,
      );
    }
    if (next) return { doc: next, at: space.at };
  }
  return {
    error: "There isn't room for walls and a door there. Try Open space.",
  };
}
