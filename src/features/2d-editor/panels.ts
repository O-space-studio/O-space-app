import {
  EPS,
  fromMetres,
  solidSpans,
  toMetres,
  wallEnds,
  wallLength,
} from "./geometry";
import {
  computeFaces,
  computeSurfaces,
  matchSurface,
  shownSurfaces,
} from "./faces";
import { splitGlass } from "./glass";
import { builtSpan, isCapWall, nodeRole } from "./ops";
import {
  fromIsFirst,
  placeStarters,
  planSpan,
  startersAt,
  PANEL_WIDTHS_MM,
} from "./runPlan";

export {
  PANEL_WIDTHS_MM,
  STARTER_MAX_MM,
  STARTER_MIN_MM,
  inBuildingWall,
  isBuildable,
  nearestBuildable,
  planSpan,
  type SpanPlan,
} from "./runPlan";
import type { Doc, EditorWall } from "./types";

/**
 * How thick every ö.Wall partition is drawn, in mm: the base and starter
 * panels, from the ö.Wall technical data.
 */
export const OWALL_THICKNESS_MM = 75;

/** Which ends of a user's wall meet a building wall, so can take a starter. */
export function starterEnds(
  doc: Doc,
  wall: EditorWall,
): { from: boolean; to: boolean } {
  const { start, end } = builtSpan(doc, wall);
  return startersAt(doc, wall, start, end);
}

/** What it takes to build the user's walls. Imported walls are already there. */
export interface PanelCount {
  /** Panel width in mm -> how many. Only widths that are used. */
  panels: Record<number, number>;
  doors: number;
  /** Glass panel width in mm -> how many. Only widths that are used. */
  glass: Record<number, number>;
  /** One per 90° corner between two user walls. */
  adaptors: number;
  /** Where three user walls meet. */
  tJoints: number;
  /** Where four user walls meet. */
  crosses: number;
  /** End caps: a joint on the end of just one wall. */
  caps: number;
  /** Starter panels, each 50–100 mm wide. */
  starters: number;
  /** Total leftover that no panel or starter covers. */
  gapMm: number;
}

/** Fill a straight run with panels, largest first. Greedy is optimal for these widths. */
export function fillSpan(mm: number) {
  const panels: Record<number, number> = {};
  let rest = mm;
  for (const w of PANEL_WIDTHS_MM) {
    const n = Math.floor(rest / w);
    if (n > 0) panels[w] = n;
    rest -= n * w;
  }
  return { panels, gapMm: rest };
}

/**
 * One piece of a wall as built, along it from its `from` end in drawing
 * units: a panel, a starter, a door, one glass panel, or a leftover gap no
 * panel fits.
 */
export interface WallPiece {
  kind: "panel" | "starter" | "door" | "glass" | "gap";
  from: number;
  to: number;
  mm: number;
}

/**
 * A wall the user drew, as it will be built: each solid stretch planned by
 * `planSpan`, a starter at an end on a building wall when it needs one, then
 * its doors and glass panels, in order along the wall. Null without a scale,
 * or for a wall from the floor plan.
 */
export function wallPieces(doc: Doc, wall: EditorWall): WallPiece[] | null {
  const { scale } = doc;
  if (!scale || wall.origin !== "user" || isCapWall(doc, wall)) return null;
  const ends = wallEnds(doc, wall);
  if (!ends) return null;
  const { start, end } = builtSpan(doc, wall);
  const on = starterEnds(doc, wall);
  const units = (mm: number) => fromMetres(scale, mm / 1000);
  const pieces: WallPiece[] = [];
  for (const span of solidSpans(doc, wall, wallLength(doc, wall))) {
    const from = Math.max(span[0], start);
    const to = Math.min(span[1], end);
    if (to <= from) continue;
    const atFrom = on.from && from <= start + EPS;
    const atTo = on.to && to >= end - EPS;
    const plan = planSpan(
      toMetres(scale, to - from) * 1000,
      Number(atFrom) + Number(atTo),
    );
    const { from: fromStarter, to: toStarter } = placeStarters(
      plan,
      atFrom,
      atTo,
      fromIsFirst(ends[0], ends[1]),
    );
    let at = from;
    if (fromStarter !== undefined) {
      const next = at + units(fromStarter);
      pieces.push({ kind: "starter", from: at, to: next, mm: fromStarter });
      at = next;
    }
    for (const w of plan.panels) {
      const next = at + units(w);
      pieces.push({ kind: "panel", from: at, to: next, mm: w });
      at = next;
    }
    if (plan.gapMm > 0) {
      pieces.push({ kind: "gap", from: at, to, mm: plan.gapMm });
    } else if (toStarter !== undefined) {
      pieces.push({ kind: "starter", from: at, to, mm: toStarter });
    }
  }
  for (const o of doc.openings) {
    if (o.wallId !== wall.id) continue;
    const mm = Math.round(toMetres(scale, o.width) * 1000);
    if (o.type === "door") {
      pieces.push({ kind: "door", from: o.offset, to: o.offset + o.width, mm });
      continue;
    }
    // A run of glass is built from separate panels, largest first.
    let at = o.offset;
    for (const w of splitGlass(mm)) {
      const next = at + fromMetres(scale, w / 1000);
      pieces.push({ kind: "glass", from: at, to: next, mm: w });
      at = next;
    }
  }
  return pieces.sort((p, q) => p.from - q.from);
}

/** The panels, openings and joints the user's walls need. Null until the scale is known. */
export function countPanels(doc: Doc): PanelCount | null {
  if (!doc.scale) return null;
  const walls = doc.walls.filter((w) => w.origin === "user");
  const count: PanelCount = {
    panels: {},
    doors: 0,
    glass: {},
    adaptors: 0,
    tJoints: 0,
    crosses: 0,
    caps: 0,
    starters: 0,
    gapMm: 0,
  };

  for (const wall of walls) {
    if (isCapWall(doc, wall)) {
      count.caps++;
      continue;
    }
    for (const piece of wallPieces(doc, wall) ?? []) {
      if (piece.kind === "panel") {
        count.panels[piece.mm] = (count.panels[piece.mm] ?? 0) + 1;
      } else if (piece.kind === "starter") {
        count.starters++;
      } else if (piece.kind === "gap") {
        count.gapMm += piece.mm;
      } else if (piece.kind === "door") {
        count.doors++;
      } else {
        count.glass[piece.mm] = (count.glass[piece.mm] ?? 0) + 1;
      }
    }
  }

  // Only user walls, so a user wall meeting the building isn't a joint.
  const userDoc = { ...doc, walls };
  for (const id of new Set(walls.flatMap((w) => [w.from, w.to]))) {
    const role = nodeRole(userDoc, id);
    if (role === "corner") count.adaptors++;
    if (role !== "junction") continue;
    const n = walls.filter((w) => w.from === id || w.to === id).length;
    if (n === 3) count.tJoints++;
    if (n === 4) count.crosses++;
  }
  return count;
}

/** How close a finish must come to the floor and ceiling to be full height. */
const FLOOR_M = 0.001;

/**
 * The cladding that finishes on the plan's own walls need to mount on, as
 * the core panels an ö.Wall the same length would use (width in mm -> how
 * many). Only the wall's solid parts are clad: a finish is laid floor to
 * ceiling between the openings, and the shorter strips above doors and around
 * windows are skipped.
 * Faces of walls the user drew need none; the wall itself is the mount.
 */
export function claddingPanels(doc: Doc): Record<number, number> {
  const panels: Record<number, number> = {};
  if (!doc.scale) return panels;
  const surfaces = computeSurfaces(doc, computeFaces(doc));
  for (const saved of shownSurfaces(doc)) {
    const geo = matchSurface(saved, surfaces);
    if (!geo || !geo.parts.some((p) => p.wall.origin === "imported")) continue;
    for (const f of saved.finishes) {
      const full =
        f.bottom <= FLOOR_M && f.top >= saved.finishedAgainst.heightM - FLOOR_M;
      if (!full) continue;
      const fill = fillSpan(Math.round((f.to - f.from) * 1000));
      for (const [w, n] of Object.entries(fill.panels)) {
        panels[+w] = (panels[+w] ?? 0) + n;
      }
    }
  }
  return panels;
}
