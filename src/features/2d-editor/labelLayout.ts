import type { Vec } from "./geometry";

/**
 * Where a room label centred at `at` (`w` × `h`) goes so it covers no
 * circle in `keepOut`: where it is if it's clear, else the nearest spot just
 * above, below or beside one of them that is.
 */
export function labelClearOf(
  at: Vec,
  w: number,
  h: number,
  keepOut: { c: Vec; r: number }[],
  gap: number,
): Vec {
  const covers = (p: Vec) =>
    keepOut.some(({ c, r }) => {
      const dx = Math.max(Math.abs(c.x - p.x) - w / 2, 0);
      const dy = Math.max(Math.abs(c.y - p.y) - h / 2, 0);
      return dx * dx + dy * dy < (r + gap) * (r + gap);
    });
  if (!covers(at)) return at;
  const spots = keepOut.flatMap(({ c, r }) => {
    const d = r + gap * 1.5;
    return [
      { x: at.x, y: c.y + d + h / 2 },
      { x: at.x, y: c.y - d - h / 2 },
      { x: c.x + d + w / 2, y: at.y },
      { x: c.x - d - w / 2, y: at.y },
    ];
  });
  spots.sort(
    (p, q) =>
      Math.hypot(p.x - at.x, p.y - at.y) - Math.hypot(q.x - at.x, q.y - at.y),
  );
  return spots.find((p) => !covers(p)) ?? at;
}
