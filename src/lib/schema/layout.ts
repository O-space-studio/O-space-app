import { z } from "zod";

/**
 * The layout model: what the 2D editor loads, edits and saves.
 *
 * - Coordinates are unitless "drawing units" (pixels for an imported raster).
 *   `scale` converts them to metres; while it is null, measuring is disabled.
 * - Rooms are not stored. They are inferred visually from the walls.
 * - Nothing here limits wall angles. Right-angle drawing is an editor rule.
 */

export const Point = z.object({ x: z.number(), y: z.number() });

export const Node = Point.extend({ id: z.string().min(1) });

/** Imported walls come from a confirmed floorplan and are frozen. */
export const WallOrigin = z.enum(["imported", "user"]);

export const Wall = z.object({
  id: z.string().min(1),
  from: z.string().min(1), // node id
  to: z.string().min(1), // node id
  thickness: z.number().positive(), // drawing units
  origin: WallOrigin,
});

export const OpeningType = z.enum(["door", "window"]);

export const Opening = z.object({
  id: z.string().min(1),
  wallId: z.string().min(1),
  type: OpeningType,
  offset: z.number().min(0), // drawing units along the wall, from its `from` node
  width: z.number().positive(), // drawing units
  origin: WallOrigin,
});

export const ScaleSource = z.enum([
  "printed-area", // read from text on the plan
  "printed-dimension", // read from a dimension line on the plan
  "door-width", // assumed from a standard door
  "vector-units", // exact, from a vector file
  "user", // typed in or measured by the user
]);

export const Scale = z.object({
  metresPerUnit: z.number().positive(),
  source: ScaleSource,
});

/** The uploaded image shown faintly behind the walls. Same units as the nodes. */
export const Underlay = z.object({
  src: z.string().min(1), // URL or data URL
  width: z.number().positive(),
  height: z.number().positive(),
  opacity: z.number().min(0).max(1).default(0.4),
});

export const Layout = z
  .object({
    version: z.literal(2),
    scale: Scale.nullable(),
    ceilingHeightM: z.number().positive().nullable(), // used by 3D, not by the 2D view
    nodes: z.array(Node),
    walls: z.array(Wall),
    openings: z.array(Opening),
    underlay: Underlay.optional(),
  })
  .superRefine((layout, ctx) => {
    const issue = (message: string, path: (string | number)[]) =>
      ctx.addIssue({ code: "custom", message, path });

    const nodes = new Map<string, z.infer<typeof Node>>();
    layout.nodes.forEach((n, i) => {
      if (nodes.has(n.id))
        issue(`Duplicate node id "${n.id}"`, ["nodes", i, "id"]);
      nodes.set(n.id, n);
    });

    const wallLength = new Map<string, number>();
    layout.walls.forEach((w, i) => {
      if (wallLength.has(w.id))
        issue(`Duplicate wall id "${w.id}"`, ["walls", i, "id"]);
      const a = nodes.get(w.from);
      const b = nodes.get(w.to);
      if (!a) issue(`Unknown node "${w.from}"`, ["walls", i, "from"]);
      if (!b) issue(`Unknown node "${w.to}"`, ["walls", i, "to"]);
      if (!a || !b) return;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length === 0) issue("Wall has zero length", ["walls", i]);
      wallLength.set(w.id, length);
    });

    const openingIds = new Set<string>();
    layout.openings.forEach((o, i) => {
      if (openingIds.has(o.id))
        issue(`Duplicate opening id "${o.id}"`, ["openings", i, "id"]);
      openingIds.add(o.id);
      const length = wallLength.get(o.wallId);
      if (length === undefined) {
        issue(`Unknown wall "${o.wallId}"`, ["openings", i, "wallId"]);
      } else if (o.offset + o.width > length + 1e-6) {
        issue("Opening extends past the end of its wall", ["openings", i]);
      }
    });
  });

export type Point = z.infer<typeof Point>;
export type Node = z.infer<typeof Node>;
export type Wall = z.infer<typeof Wall>;
export type Opening = z.infer<typeof Opening>;
export type Scale = z.infer<typeof Scale>;
export type Underlay = z.infer<typeof Underlay>;
export type Layout = z.infer<typeof Layout>;
