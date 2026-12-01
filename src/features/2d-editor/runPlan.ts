import { EPS, PANEL_STEP_MM, fromMetres, toMetres, wallEnds } from "./geometry";
import { direction } from "./faces";
import type { Doc, EditorWall } from "./types";
import type { Vec } from "./geometry";

/**
 * How a straight run of ö.Wall is made: base panels in 150 mm steps, and
 * starter panels at ends on a building wall. Pure rules, shared by the panel
 * count, door positions and the editor's snapping.
 */

/** Wall panel widths in mm, largest first. Every one is a whole number of 150 mm steps. */
export const PANEL_WIDTHS_MM = [900, 600, 300, 150] as const;

/**
 * A starter panel: one piece that stretches or shrinks to any width in this
 * range, in mm. Only a starter mounts on the tracks fixed to a building wall,
 * so it can only go at a run's end where the run meets a building wall: never
 * on a joint, and never two at one end. It's optional: a base panel can meet
 * the wall when the length works out without one.
 */
export const STARTER_MIN_MM = 50;
export const STARTER_MAX_MM = 100;

/** How a straight stretch of ö.Wall is built. */
export interface SpanPlan {
  /** Starter widths in mm: none, one, or two that share what's left evenly. */
  starters: number[];
  /** Base panel widths in mm, largest first. */
  panels: number[];
  /** What nothing covers, when the length can't be built. */
  gapMm: number;
}

/** Base panels for a length, largest first, and what they leave. */
function basePanels(mm: number) {
  const out: number[] = [];
  let rest = mm;
  for (const w of PANEL_WIDTHS_MM) {
    while (rest >= w) {
      out.push(w);
      rest -= w;
    }
  }
  return { panels: out, rest };
}

/**
 * How a stretch `mm` long is built when `ends` of its ends (0, 1 or 2) meet
 * a building wall and so can take a starter. As few starters as can do it,
 * so the base panels get the most length, 900s first. There's at most one
 * way for each number of starters.
 */
export function planSpan(mm: number, ends: number): SpanPlan {
  const total = Math.round(mm);
  if (total <= 0) return { starters: [], panels: [], gapMm: 0 };
  for (let n = 0; n <= Math.min(2, ends); n++) {
    const least = total - STARTER_MAX_MM * n;
    const most = total - STARTER_MIN_MM * n;
    const base = Math.floor(most / PANEL_STEP_MM) * PANEL_STEP_MM;
    if (base < Math.max(0, least)) continue;
    const left = total - base;
    const starters =
      n === 0
        ? []
        : n === 1
          ? [left]
          : [Math.ceil(left / 2), Math.floor(left / 2)];
    return { starters, panels: basePanels(base).panels, gapMm: 0 };
  }
  const { panels, rest } = basePanels(total);
  return { starters: [], panels, gapMm: rest };
}

/** Whether a stretch `mm` long can be built with starters at `ends` of its ends. */
export const isBuildable = (mm: number, ends: number) =>
  planSpan(mm, ends).gapMm === 0;

/**
 * The nearest length to `mm` that can be built with starters at `ends` of
 * its ends: any length with two, whole 150 mm steps or the 50 mm after each
 * with one, whole steps with none. Never less than one panel or starter.
 */
export function nearestBuildable(mm: number, ends: number): number {
  const n = Math.min(2, Math.max(0, ends));
  const k0 = Math.floor(mm / PANEL_STEP_MM);
  let best = n ? STARTER_MIN_MM : PANEL_STEP_MM;
  let bestD = Math.abs(mm - best);
  for (let k = Math.max(0, k0 - 2); k <= k0 + 2; k++) {
    const base = k * PANEL_STEP_MM;
    const ranges: [number, number][] = base > 0 ? [[base, base]] : [];
    for (let i = 1; i <= n; i++) {
      ranges.push([base + STARTER_MIN_MM * i, base + STARTER_MAX_MM * i]);
    }
    for (const [lo, hi] of ranges) {
      const at = Math.min(hi, Math.max(lo, mm));
      const d = Math.abs(mm - at);
      if (d < bestD - 1e-9) {
        best = at;
        bestD = d;
      }
    }
  }
  return best;
}

/**
 * Whether a point is in the material of one of the flat's own walls: the
 * walls a starter's tracks fix to.
 */
export function inBuildingWall(doc: Doc, p: Vec) {
  return doc.walls.some((w) => {
    if (w.origin !== "imported") return false;
    const ends = wallEnds(doc, w);
    if (!ends) return false;
    const [a, b] = ends;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < EPS) return false;
    const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    const along = (p.x - a.x) * u.x + (p.y - a.y) * u.y;
    const across = Math.abs((p.x - a.x) * -u.y + (p.y - a.y) * u.x);
    const half = w.thickness / 2;
    return (
      across <= half + EPS && along >= -half - EPS && along <= len + half + EPS
    );
  });
}

/**
 * Whether a wall's `from` end is its left (or top) end. With one starter
 * and a building wall at both ends, the starter goes there.
 */
export function fromIsFirst(a: Vec, b: Vec) {
  return b.x - a.x + (b.y - a.y) > 0;
}

/**
 * Which ends of a user's wall, built from `start` to `end` along it, meet a
 * building wall and so can take a starter: the material just past where its
 * panels start (or end) is a building wall, not a joint or open floor.
 */
export function startersAt(
  doc: Doc,
  wall: EditorWall,
  start: number,
  end: number,
): { from: boolean; to: boolean } {
  const ends = wallEnds(doc, wall);
  if (!ends || !doc.scale || wall.origin !== "user") {
    return { from: false, to: false };
  }
  const [a, b] = ends;
  const u = direction(a, b);
  const probe = fromMetres(doc.scale, 0.005);
  const at = (d: number) => ({ x: a.x + u.x * d, y: a.y + u.y * d });
  return {
    from: inBuildingWall(doc, at(start - probe)),
    to: inBuildingWall(doc, at(end + probe)),
  };
}

/**
 * Which end each of a plan's starters goes at: one at each end, or the one
 * at whichever end can take it, the left (top) one when both can.
 */
export function placeStarters(
  plan: SpanPlan,
  atFrom: boolean,
  atTo: boolean,
  fromFirst: boolean,
): { from?: number; to?: number } {
  const [s0, s1] = plan.starters;
  if (s1 !== undefined) return { from: s0, to: s1 };
  if (s0 === undefined) return {};
  return atFrom && (!atTo || fromFirst) ? { from: s0 } : { to: s0 };
}

/**
 * The starters at the ends of a user's wall built from `start` to `end`,
 * in drawing units: where its panels (and door positions) really begin and
 * stop. Zero at an end with none.
 */
export function starterSpan(
  doc: Doc,
  wall: EditorWall,
  start: number,
  end: number,
): { from: number; to: number } {
  const ends = wallEnds(doc, wall);
  if (!ends || !doc.scale) return { from: 0, to: 0 };
  const on = startersAt(doc, wall, start, end);
  const plan = planSpan(
    toMetres(doc.scale, end - start) * 1000,
    Number(on.from) + Number(on.to),
  );
  if (plan.gapMm > 0) return { from: 0, to: 0 };
  const placed = placeStarters(
    plan,
    on.from,
    on.to,
    fromIsFirst(ends[0], ends[1]),
  );
  const units = (mm: number) => fromMetres(doc.scale!, mm / 1000);
  return { from: units(placed.from ?? 0), to: units(placed.to ?? 0) };
}
