import {
  OPENING_PANEL_MM,
  fromMetres,
  solidSpans,
  toMetres,
  wallLength,
} from "./geometry";
import { computeFaces, computeSurfaces, matchSurface } from "./faces";
import { builtSpan, nodeRole } from "./ops";
import type { Doc, EditorWall } from "./types";

/** Wall panel widths in mm, largest first. Every one is a whole number of 150 mm steps. */
export const PANEL_WIDTHS_MM = [900, 600, 300, 150] as const;

/**
 * How thick every ö.Wall partition is drawn, in mm. Not yet confirmed with
 * the panel supplier: change it here once it is.
 */
export const OWALL_THICKNESS_MM = 100;

/** What it takes to build the user's walls. Imported walls are already there. */
export interface PanelCount {
  /** Panel width in mm -> how many. Only widths that are used. */
  panels: Record<number, number>;
  doors: number;
  glass: number;
  /** One per 90° corner between two user walls. */
  adaptors: number;
  /** Where three user walls meet. */
  tJoints: number;
  /** Where four user walls meet. Too unusual to price, so the user checks it. */
  crosses: number;
  /** Total leftover, under 150 mm per span, that no panel covers. */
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
 * units: a panel, a door or glass opening, or a leftover gap no panel fits.
 */
export interface WallPiece {
  kind: "panel" | "door" | "glass" | "gap";
  from: number;
  to: number;
  mm: number;
}

/**
 * A wall the user drew, as it will be built: each solid stretch filled with
 * panels largest first, then its doors and glass, in order along the wall.
 * Null without a scale, or for a wall from the floor plan.
 */
export function wallPieces(doc: Doc, wall: EditorWall): WallPiece[] | null {
  const { scale } = doc;
  if (!scale || wall.origin !== "user") return null;
  const { start, end } = builtSpan(doc, wall);
  const pieces: WallPiece[] = [];
  for (const span of solidSpans(doc, wall, wallLength(doc, wall))) {
    const from = Math.max(span[0], start);
    const to = Math.min(span[1], end);
    if (to <= from) continue;
    let at = from;
    let rest = Math.round(toMetres(scale, to - from) * 1000);
    for (const w of PANEL_WIDTHS_MM) {
      while (rest >= w) {
        const next = at + fromMetres(scale, w / 1000);
        pieces.push({ kind: "panel", from: at, to: next, mm: w });
        at = next;
        rest -= w;
      }
    }
    if (rest > 0) pieces.push({ kind: "gap", from: at, to, mm: rest });
  }
  for (const o of doc.openings) {
    if (o.wallId !== wall.id) continue;
    pieces.push({
      kind: o.type === "door" ? "door" : "glass",
      from: o.offset,
      to: o.offset + o.width,
      mm: Math.round(toMetres(scale, o.width) * 1000),
    });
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
    glass: 0,
    adaptors: 0,
    tJoints: 0,
    crosses: 0,
    gapMm: 0,
  };

  for (const wall of walls) {
    for (const piece of wallPieces(doc, wall) ?? []) {
      if (piece.kind === "panel") {
        count.panels[piece.mm] = (count.panels[piece.mm] ?? 0) + 1;
      } else if (piece.kind === "gap") {
        count.gapMm += piece.mm;
      } else if (piece.kind === "door") {
        count.doors++;
      } else {
        count.glass += Math.max(1, Math.round(piece.mm / OPENING_PANEL_MM));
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

/** Finish strips lower than this off the floor are above a door, not a wall's solid part. */
const FLOOR_M = 0.001;

/**
 * The cladding that finishes on the plan's own walls need to mount on, as
 * the core panels an ö.Wall the same length would use (width in mm -> how
 * many). Only the wall's solid parts are clad: a finish is laid floor to
 * ceiling between the openings, and the strips above doors are skipped.
 * Faces of walls the user drew need none; the wall itself is the mount.
 */
export function claddingPanels(doc: Doc): Record<number, number> {
  const panels: Record<number, number> = {};
  if (!doc.scale) return panels;
  const surfaces = computeSurfaces(doc, computeFaces(doc));
  for (const saved of doc.surfaces) {
    const geo = matchSurface(saved, surfaces);
    if (!geo || !geo.parts.some((p) => p.wall.origin === "imported")) continue;
    for (const f of saved.finishes) {
      if (f.bottom > FLOOR_M) continue;
      const fill = fillSpan(Math.round((f.to - f.from) * 1000));
      for (const [w, n] of Object.entries(fill.panels)) {
        panels[+w] = (panels[+w] ?? 0) + n;
      }
    }
  }
  return panels;
}
