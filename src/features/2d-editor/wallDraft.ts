import { EPS, type Vec } from "./geometry";
import { contact, type Face, type Rect } from "./outline";
import type { WallSide } from "./types";

/**
 * Drawing a wall as a line, then a box: first its length, as a plain line
 * along x or y from where it starts, then its thickness, to one side of
 * that line. Snapping goes in one fixed order, so it does what it shows:
 * a corner, else a face, else whole steps.
 */

type Axis = "x" | "y";
const other = (a: Axis): Axis => (a === "x" ? "y" : "x");

/** A face the line or box would cross: how far along it is, and whether it faces back. */
interface Hit {
  reach: number;
  entry: boolean;
}

/**
 * Where a wall ahead should be met: its near face. A snap to anything past
 * that face (the wall's far face or corner) comes back to it, so the new wall
 * ends on the wall and joins it instead of running through it. A spot that
 * wasn't snapped to stays as it is, unless it's inside the wall's body.
 * Null when there's no wall to meet before `at`.
 */
function nearFace(hits: Hit[], at: number, snapped: boolean): number | null {
  const sorted = [...hits].sort((p, q) => p.reach - q.reach);
  const entry = sorted.find((h) => h.entry && h.reach < at - EPS);
  if (!entry) return null;
  if (snapped) return entry.reach;
  const exit = sorted.find((h) => !h.entry && h.reach > entry.reach);
  return exit && at < exit.reach ? entry.reach : null;
}

export interface Line {
  /** The axis it runs along, and which way. */
  along: Axis;
  dir: 1 | -1;
  length: number;
  end: Vec;
  /** What its end snapped to. */
  snap: "corner" | "face" | "none";
}

/**
 * The line from `from` toward `cursor`, along whichever axis the cursor is
 * further along. Its end goes to a corner within `snapR` of it, else to a
 * face it runs into within `snapR`, else to whole `step`s (0: as is). A snap
 * to a wall ends at the wall's near face, whichever side it was on. A
 * `typed` length is kept exactly.
 */
export function lineEnd(
  from: Vec,
  cursor: Vec,
  opts: {
    corners: Vec[];
    faces: Face[];
    snapR: number;
    step: number;
    typed?: number;
  },
): Line {
  const dx = cursor.x - from.x;
  const dy = cursor.y - from.y;
  const along: Axis = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
  const cross = other(along);
  const off = along === "x" ? dx : dy;
  const dir = off < 0 ? -1 : 1;
  const raw = Math.abs(off);
  let length = raw;
  let snap: Line["snap"] = "none";
  if (opts.typed !== undefined) {
    length = opts.typed;
  } else {
    let best = opts.snapR;
    for (const c of opts.corners) {
      const reach = (c[along] - from[along]) * dir;
      const d = Math.hypot(reach - raw, c[cross] - from[cross]);
      if (reach > EPS && d <= best) {
        best = d;
        length = reach;
        snap = "corner";
      }
    }
    if (snap === "none") {
      best = opts.snapR;
      for (const f of opts.faces) {
        // A face across the line: constant along it, spanning where it runs.
        if (f.axis !== along) continue;
        if (from[cross] < f.from - EPS || from[cross] > f.to + EPS) continue;
        const reach = (f.at - from[along]) * dir;
        const d = Math.abs(reach - raw);
        if (reach > EPS && d <= best) {
          best = d;
          length = reach;
          snap = "face";
        }
      }
    }
    if (snap === "none" && opts.step > 0) {
      length = Math.max(opts.step, Math.round(raw / opts.step) * opts.step);
    }
    const hits = opts.faces
      .filter(
        (f) =>
          f.axis === along &&
          from[cross] >= f.from - EPS &&
          from[cross] <= f.to + EPS,
      )
      .map((f) => ({
        reach: (f.at - from[along]) * dir,
        entry: f.out[along] * dir < 0,
      }))
      .filter((h) => h.reach > EPS);
    const near = nearFace(
      hits,
      snap === "none" ? raw : length,
      snap !== "none",
    );
    if (near !== null) {
      length = near;
      snap = "face";
    }
  }
  const end = { ...from, [along]: from[along] + dir * length } as Vec;
  return { along, dir, length, end: { x: end.x, y: end.y }, snap };
}

/**
 * The thickness of a drawn line, toward the side the cursor is on: how far
 * the cursor is from the line, to a face alongside within `snapR`, else whole
 * `step`s, never under `min`. A snap to a wall alongside ends at its near
 * face, as for a line.
 */
export function boxSide(
  from: Vec,
  line: Pick<Line, "along" | "dir" | "length">,
  cursor: Vec,
  opts: {
    faces: Face[];
    snapR: number;
    step: number;
    min: number;
  },
): WallSide {
  const axis = other(line.along);
  const off = cursor[axis] - from[axis];
  const sign = off < 0 ? -1 : 1;
  const raw = Math.abs(off);
  const a = from[line.along];
  const b = a + line.dir * line.length;
  const [lo, hi] = a < b ? [a, b] : [b, a];
  let best = opts.snapR;
  let snapped: number | null = null;
  const hits: Hit[] = [];
  for (const f of opts.faces) {
    // A face parallel to the line, beside it, on the cursor's side.
    if (f.axis !== axis || Math.min(f.to, hi) - Math.max(f.from, lo) <= EPS) {
      continue;
    }
    const reach = (f.at - from[axis]) * sign;
    if (reach > EPS) hits.push({ reach, entry: f.out[axis] * sign < 0 });
    const d = Math.abs(reach - raw);
    if (reach >= opts.min - EPS && d <= best) {
      best = d;
      snapped = reach;
    }
  }
  const stepped = opts.step > 0 ? Math.round(raw / opts.step) * opts.step : raw;
  const thickness = snapped ?? Math.max(opts.min, stepped);
  const near = nearFace(hits, snapped ?? raw, snapped !== null);
  return { axis, sign, thickness: near ?? thickness };
}

/**
 * Where a wall being drawn should start instead, when its box turns back
 * over a wall it starts on: the line was drawn down that wall's side (from
 * its corner, say), and the thickness went into it. The start moves along
 * the line to where that wall ends, so the box starts just past it, making
 * the L that was most likely meant. Null when that isn't what happened: the
 * box runs into nothing, or into something away from its start, or nothing
 * of the line would be left.
 */
export function startPastWall(
  from: Vec,
  end: Vec,
  box: Rect,
  walls: Rect[],
  min: number,
): Vec | null {
  const along: Axis =
    Math.abs(end.x - from.x) >= Math.abs(end.y - from.y) ? "x" : "y";
  const dir = end[along] >= from[along] ? 1 : -1;
  const span = (r: Rect) =>
    along === "x" ? ([r.x0, r.x1] as const) : ([r.y0, r.y1] as const);
  const hit = walls.filter((w) => contact(w, box) === "overlap");
  if (hit.length === 0) return null;
  let past = from[along];
  for (const w of hit) {
    const [lo, hi] = span(w);
    // Every wall in the way has to be one the line starts on.
    if (from[along] < lo - EPS || from[along] > hi + EPS) return null;
    past = dir > 0 ? Math.max(past, hi) : Math.min(past, lo);
  }
  if ((end[along] - past) * dir < min - EPS) return null;
  const [b0, b1] = span(box);
  const moved: Rect =
    along === "x"
      ? { ...box, x0: dir > 0 ? past : b0, x1: dir > 0 ? b1 : past }
      : { ...box, y0: dir > 0 ? past : b0, y1: dir > 0 ? b1 : past };
  if (walls.some((w) => contact(w, moved) === "overlap")) return null;
  return { ...from, [along]: past } as Vec;
}

/**
 * Where a wall's line should start instead, when it's drawn from one face of
 * a wall and the cursor is pulled to the other side of it: the start goes
 * across to the wall's far face, so the line leaves it the way the cursor
 * went. `end` is where the cursor is along the line. Null when the line
 * doesn't head into a wall it starts on, or the cursor hasn't got `min`
 * clear of the far face yet.
 */
export function startAcrossWall(
  from: Vec,
  end: Vec,
  walls: Rect[],
  min: number,
): Vec | null {
  const along: Axis =
    Math.abs(end.x - from.x) >= Math.abs(end.y - from.y) ? "x" : "y";
  const cross = other(along);
  const dir = end[along] >= from[along] ? 1 : -1;
  const span = (r: Rect, a: Axis) =>
    a === "x" ? ([r.x0, r.x1] as const) : ([r.y0, r.y1] as const);
  // Strictly inside, so a line along a wall's face, or off its end, isn't.
  const holding = (at: number) =>
    walls.find((w) => {
      const [a0, a1] = span(w, along);
      const [c0, c1] = span(w, cross);
      return (
        at > a0 + EPS &&
        at < a1 - EPS &&
        from[cross] > c0 + EPS &&
        from[cross] < c1 - EPS
      );
    });
  const step = Math.max(min / 10, EPS * 10);
  let wall = holding(from[along] + dir * step);
  if (!wall) return null;
  let past = from[along];
  // Through every wall in a row, such as an L of pieces.
  while (wall) {
    const [a0, a1] = span(wall, along);
    past = dir > 0 ? a1 : a0;
    wall = holding(past + dir * step);
  }
  if ((end[along] - past) * dir < min - EPS) return null;
  return { ...from, [along]: past } as Vec;
}

/**
 * The points to draw as markers `size` across: where two or more would
 * overlap, only the one nearest `near` (the cursor), so there's never a pile
 * of them. All of them stay for the cursor to pick.
 */
export function separated(
  points: Vec[],
  near: Vec | null,
  size: number,
): Vec[] {
  const order = near
    ? [...points].sort(
        (p, q) =>
          Math.hypot(p.x - near.x, p.y - near.y) -
          Math.hypot(q.x - near.x, q.y - near.y),
      )
    : points;
  const shown: Vec[] = [];
  for (const p of order) {
    if (!shown.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < size)) {
      shown.push(p);
    }
  }
  return shown;
}

/**
 * The open side of a joint the cursor is most toward, so a wall can leave by
 * any of them whichever + was clicked. Undefined when none are open.
 */
export function sideToward<T extends { axis: Axis; side: 1 | -1 }>(
  sides: T[],
  joint: Rect,
  cursor: Vec,
): T | undefined {
  const to = {
    x: cursor.x - (joint.x0 + joint.x1) / 2,
    y: cursor.y - (joint.y0 + joint.y1) / 2,
  };
  const heading = (o: T) => (o.axis === "x" ? to.x : to.y) * o.side;
  return [...sides].sort((p, q) => heading(q) - heading(p))[0];
}

/**
 * Where a drawn wall lands on the side of a run of another ö.Wall: the run,
 * the point on its face the wall's end is at, and which side of the run the
 * wall is on. The wall has to run across the run, along the whole width of
 * its end against the run's side. Null when it doesn't: it meets the run's end
 * or goes along it, or touches none.
 */
export function landing(
  rect: Rect,
  runs: Rect[],
): { run: Rect; at: Vec; side: 1 | -1 } | null {
  const axisOf = (r: Rect): Axis => (r.x1 - r.x0 >= r.y1 - r.y0 ? "x" : "y");
  const span = (r: Rect, a: Axis) =>
    a === "x" ? ([r.x0, r.x1] as const) : ([r.y0, r.y1] as const);
  const long = axisOf(rect);
  for (const run of runs) {
    const runAxis = axisOf(run);
    if (runAxis === long || contact(run, rect) !== "edge") continue;
    const [r0, r1] = span(rect, runAxis);
    const [a0, a1] = span(run, runAxis);
    if (r0 < a0 - EPS || r1 > a1 + EPS) continue;
    const [c0, c1] = span(run, long);
    const [s0, s1] = span(rect, long);
    const side = s0 + s1 > c0 + c1 ? 1 : -1;
    const at = { x: 0, y: 0 };
    at[runAxis] = (r0 + r1) / 2;
    at[long] = side > 0 ? c1 : c0;
    return { run, at, side };
  }
  return null;
}
