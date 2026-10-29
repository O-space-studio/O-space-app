import { buildingOffset, direction } from "./faces";
import {
  OPENING_PANEL_MM,
  dist,
  solidSpans,
  toMetres,
  wallEnds,
} from "./geometry";
import { nodeRole } from "./ops";
import type { Doc } from "./types";

/** Wall panel widths in mm, largest first. */
export const PANEL_WIDTHS_MM = [900, 600, 300, 150, 100, 50] as const;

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
  /** Total leftover, under 50 mm per span, that no panel covers. */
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

/** The panels, openings and joints the user's walls need. Null until the scale is known. */
export function countPanels(doc: Doc): PanelCount | null {
  const { scale } = doc;
  if (!scale) return null;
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
    const ends = wallEnds(doc, wall);
    if (!ends) continue;
    const [a, b] = ends;
    const length = dist(a, b);
    // Only the part outside building walls is built.
    const start = buildingOffset(doc, a, direction(a, b));
    const end = length - buildingOffset(doc, b, direction(b, a));
    for (const span of solidSpans(doc, wall, length)) {
      const from = Math.max(span[0], start);
      const to = Math.min(span[1], end);
      if (to <= from) continue;
      const fill = fillSpan(Math.round(toMetres(scale, to - from) * 1000));
      for (const [w, n] of Object.entries(fill.panels)) {
        count.panels[+w] = (count.panels[+w] ?? 0) + n;
      }
      count.gapMm += fill.gapMm;
    }
  }

  const ids = new Set(walls.map((w) => w.id));
  for (const o of doc.openings) {
    if (!ids.has(o.wallId)) continue;
    if (o.type === "door") count.doors++;
    else {
      const mm = toMetres(scale, o.width) * 1000;
      count.glass += Math.max(1, Math.round(mm / OPENING_PANEL_MM));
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
