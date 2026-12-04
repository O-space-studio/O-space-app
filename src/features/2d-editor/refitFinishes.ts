import {
  computeFaces,
  computeSurfaces,
  matchSurface,
  surfaceNeedsRedo,
} from "./faces";
import { paintSurface } from "./ops";
import type { Doc } from "./types";

/** Faces on the same line, in drawing units. */
const SAME_LINE = 0.5;

/**
 * Keep finishes on walls that changed: each one that was shown in `before`
 * and no longer fits in `after` is laid again over the face it became, or
 * dropped when that face is gone or it's unclear which it is (split in two).
 * Finishes already hidden in `before` are left as they are.
 */
export function refitFinishes(before: Doc, after: Doc) {
  const adjusted: string[] = [];
  let removed = 0;
  // Without a scale and height, no face can be measured.
  if (!after.scale || after.ceilingHeightM === null) {
    return { doc: after, adjusted, removed };
  }
  const old = computeSurfaces(before, computeFaces(before));
  const now = computeSurfaces(after, computeFaces(after));
  const shown = before.surfaces.filter(
    (s) => !surfaceNeedsRedo(before, s, old),
  );
  const stale = after.surfaces.filter((s) => surfaceNeedsRedo(after, s, now));
  let surfaces = after.surfaces.filter((s) => !stale.includes(s));
  for (const saved of stale) {
    const materials = new Set(saved.finishes.map((f) => f.material));
    // The editor only lays one material per face; anything else is kept.
    if (!shown.some((s) => s.id === saved.id) || materials.size !== 1) {
      surfaces.push(saved);
      continue;
    }
    const walls = new Set(
      matchSurface(saved, old)?.parts.map((p) => p.wall.id),
    );
    // The same side, still overlapping, and on the same line or the same wall
    // (which may have moved across).
    const next = now.filter(
      (s) =>
        s.runs === saved.runs &&
        s.facing === saved.facing &&
        Math.min(s.to, saved.to) > Math.max(s.from, saved.from) &&
        (Math.abs(s.at - saved.at) < SAME_LINE ||
          s.parts.some((p) => walls.has(p.wall.id))),
    );
    const painted =
      next.length === 1 && !surfaces.some((s) => matchSurface(s, next))
        ? paintSurface({ ...after, surfaces: [] }, next[0], [...materials][0])
        : null;
    if (!painted?.ok) {
      removed++;
      continue;
    }
    const [fresh] = painted.doc.surfaces;
    surfaces = [
      ...surfaces,
      {
        ...fresh,
        id: saved.id,
        finishes: fresh.finishes.map((f, i) => ({
          ...f,
          id: `${saved.id}-f${i + 1}`,
        })),
      },
    ];
    adjusted.push(saved.id);
  }
  return {
    doc: stale.length ? { ...after, surfaces } : after,
    adjusted,
    removed,
  };
}
