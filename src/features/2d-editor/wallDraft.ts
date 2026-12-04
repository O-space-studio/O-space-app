import { EPS, type Vec } from "./geometry";
import type { Face } from "./outline";
import type { WallSide } from "./types";

/**
 * Drawing a wall as a line, then a box: first its length, as a plain line
 * along x or y from where it starts, then its thickness, to one side of
 * that line. Snapping goes in one fixed order, so it does what it shows:
 * a corner, else a face, else whole steps.
 */

type Axis = "x" | "y";
const other = (a: Axis): Axis => (a === "x" ? "y" : "x");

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
 * face it runs into within `snapR`, else to whole `step`s (0: as is). A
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
  }
  const end = { ...from, [along]: from[along] + dir * length } as Vec;
  return { along, dir, length, end: { x: end.x, y: end.y }, snap };
}

/**
 * The thickness of a drawn line, toward the side the cursor is on: `fixed`
 * where it's set (ö.Walls), else how far the cursor is from the line, to a
 * face alongside within `snapR` (so it lines up with a wall it carries on
 * from), else whole `step`s, never under `min`.
 */
export function boxSide(
  from: Vec,
  line: Pick<Line, "along" | "dir" | "length">,
  cursor: Vec,
  opts: {
    fixed?: number;
    faces: Face[];
    snapR: number;
    step: number;
    min: number;
  },
): WallSide {
  const axis = other(line.along);
  const off = cursor[axis] - from[axis];
  const sign = off < 0 ? -1 : 1;
  if (opts.fixed !== undefined) return { axis, sign, thickness: opts.fixed };
  const raw = Math.abs(off);
  const a = from[line.along];
  const b = a + line.dir * line.length;
  const [lo, hi] = a < b ? [a, b] : [b, a];
  let best = opts.snapR;
  let snapped: number | null = null;
  for (const f of opts.faces) {
    // A face parallel to the line, beside it, on the cursor's side.
    if (f.axis !== axis || Math.min(f.to, hi) - Math.max(f.from, lo) <= EPS) {
      continue;
    }
    const reach = (f.at - from[axis]) * sign;
    const d = Math.abs(reach - raw);
    if (reach >= opts.min - EPS && d <= best) {
      best = d;
      snapped = reach;
    }
  }
  const stepped = opts.step > 0 ? Math.round(raw / opts.step) * opts.step : raw;
  return { axis, sign, thickness: snapped ?? Math.max(opts.min, stepped) };
}
