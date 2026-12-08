import { EPS, PANEL_STEP_MM, fromMetres, toMetres, wallEnds } from "./geometry";
import { builtSpan } from "./ops";
import type { Shape } from "./outline";
import { PARTITIONS, docOutlines } from "./outlineDoc";
import {
  STARTER_MAX_MM,
  STARTER_MIN_MM,
  isBuildable,
  nearestBuildable,
  planSpan,
  startersAt,
  type SpanPlan,
} from "./runPlan";
import type { Doc, EditorWall } from "./types";

/**
 * Where the moving end of an ö.Wall stops. Every way of setting an ö.Wall's
 * length asks this, so they all follow the same rules: drawing it, drawing
 * it out of a joint, dragging its end, and typing or sliding its length.
 *
 * - The end stops on the building wall ahead when it comes close, if a run
 *   that long can be built: with a starter on that wall's tracks, and one at
 *   the other end if that's on a building wall too.
 * - Otherwise it stops on open floor at the nearest length that can be
 *   built, never past the wall.
 * - When the wall was close but couldn't be reached, it says why.
 *
 * Lengths are in mm, from the end that stays.
 */

/** What's in the way of the moving end. */
export interface EndTarget {
  /** How far it is from the end that stays, in mm. */
  mm: number;
  /** Whether a starter mounts on it: a building wall's tracks do. */
  takesStarter: boolean;
}

export interface EndInput {
  /** Where the cursor, or a typed number, puts the end, in mm. */
  rawMm: number;
  /** Whether the end that stays is on a building wall, so takes a starter. */
  fixedOnWall: boolean;
  /** The nearest thing in the way, if any. */
  target: EndTarget | null;
  /** How close the end has to come to the target to stop on it, in mm. */
  reachMm: number;
  /**
   * A typed length: one well past the target isn't pulled back to it, so
   * the number typed isn't quietly changed. It's left to be refused.
   */
  typed?: boolean;
}

/** Why the end couldn't stop on the wall it came close to. */
export interface NearMiss {
  /** How far the wall is from the end that stays, in mm. */
  toWallMm: number;
  /** The starter it would take to reach it, in mm, outside 50–100 mm. */
  starterMm: number | null;
  /** How much longer (or, negative, shorter) a run that reaches it could be. */
  fitMm: number;
}

export interface EndStop {
  /** The length, in mm. */
  mm: number;
  /** Whether the end is on the wall in the way. */
  reached: boolean;
  /** How a run this long is built. */
  plan: SpanPlan;
  nearMiss: NearMiss | null;
}

/** How close a typed length has to be to a wall to reach it, in mm. */
export const TYPED_REACH_MM = 10;

/** The longest length no more than `mm` that can be built, if any. */
function buildableAtMost(mm: number, ends: number): number | null {
  const top = Math.floor(mm);
  for (let m = top; m > 0 && top - m <= PANEL_STEP_MM; m--) {
    if (isBuildable(m, ends)) return m;
  }
  return null;
}

/** Where the moving end of an ö.Wall stops. See the top of this file. */
export function resolveEnd({
  rawMm,
  fixedOnWall,
  target: inWay,
  reachMm,
  typed = false,
}: EndInput): EndStop {
  const fixed = Number(fixedOnWall);
  const target = inWay && typed && rawMm > inWay.mm + reachMm ? null : inWay;
  let nearMiss: NearMiss | null = null;
  if (target && rawMm >= target.mm - reachMm) {
    const ends = fixed + Number(target.takesStarter);
    const at = Math.round(target.mm);
    if (isBuildable(at, ends)) {
      return {
        mm: target.mm,
        reached: true,
        plan: planSpan(at, ends),
        nearMiss: null,
      };
    }
    nearMiss = {
      toWallMm: at,
      // With a starter at one end, it takes what whole panels leave.
      starterMm: ends === 1 ? at % PANEL_STEP_MM : null,
      fitMm: nearestBuildable(at, ends) - at,
    };
  }
  let mm = nearestBuildable(Math.round(rawMm), fixed);
  // Never into the wall: the longest that stops short of it instead.
  if (target && mm > target.mm) mm = buildableAtMost(target.mm, fixed) ?? mm;
  return { mm, reached: false, plan: planSpan(mm, fixed), nearMiss };
}

/** A near miss, said in full: for a notice. */
export function nearMissText(n: NearMiss): string {
  const fit = `the other end moves ${Math.abs(n.fitMm)} mm ${n.fitMm > 0 ? "away from" : "toward"} it`;
  return n.starterMm !== null
    ? `Can't reach the building wall: that leaves ${n.starterMm} mm for a starter, which stretches ${STARTER_MIN_MM}–${STARTER_MAX_MM} mm. It fits if ${fit}.`
    : `Can't reach the wall: ${n.toWallMm} mm can't be built from whole ${PANEL_STEP_MM} mm panels. It fits if ${fit}.`;
}

/** A near miss, said briefly: for the length label while drawing. */
export function nearMissLabel(n: NearMiss): string {
  return n.starterMm !== null
    ? `can't reach wall: starter would be ${n.starterMm} mm`
    : "can't reach wall";
}

/**
 * How far ahead the nearest face of `shapes` is, in drawing units: going
 * along `axis` from `from`, the way `dir` points, across `lo`..`hi`.
 */
export function faceAhead(
  shapes: Shape[],
  axis: "x" | "y",
  from: number,
  dir: 1 | -1,
  lo: number,
  hi: number,
): number | null {
  let best: number | null = null;
  for (const shape of shapes) {
    for (const f of shape.faces) {
      if (f.axis !== axis || Math.min(f.to, hi) - Math.max(f.from, lo) <= EPS) {
        continue;
      }
      const d = (f.at - from) * dir;
      if (d > EPS && (best === null || d < best)) best = d;
    }
  }
  return best;
}

/**
 * Where a user's wall ends if its built length is set to `mm`, moving the
 * `moving` end: in mm and in drawing units along it, and why not the
 * building wall ahead, if it came close. Null without a scale.
 */
export function wallLengthStop(
  doc: Doc,
  wall: EditorWall,
  moving: "from" | "to",
  mm: number,
): (EndStop & { units: number }) | null {
  const ends = wallEnds(doc, wall);
  const scale = doc.scale;
  if (!ends || !scale) return null;
  const [a, b] = ends;
  const along = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? "x" : "y";
  const cross = along === "x" ? "y" : "x";
  const u = b[along] >= a[along] ? 1 : -1;
  const span = builtSpan(doc, wall);
  const on = startersAt(doc, wall, span.start, span.end);
  const fixedAt =
    moving === "to" ? a[along] + u * span.start : a[along] + u * span.end;
  const dir = (moving === "to" ? u : -u) as 1 | -1;
  const half = wall.thickness / 2;
  const ahead = faceAhead(
    docOutlines(doc).filter((s) => s.group !== PARTITIONS),
    along,
    fixedAt,
    dir,
    a[cross] - half,
    a[cross] + half,
  );
  const mmOf = (units: number) => toMetres(scale, units) * 1000;
  const stop = resolveEnd({
    rawMm: mm,
    fixedOnWall: moving === "to" ? on.from : on.to,
    target: ahead === null ? null : { mm: mmOf(ahead), takesStarter: true },
    reachMm: TYPED_REACH_MM,
    typed: true,
  });
  return {
    ...stop,
    units:
      stop.reached && ahead !== null
        ? ahead
        : fromMetres(scale, stop.mm / 1000),
  };
}
