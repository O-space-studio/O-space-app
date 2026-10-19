import { z } from "zod";

/**
 * The layout model: what the 2D editor loads, edits and saves.
 *
 * - Coordinates are unitless "drawing units" (pixels for an imported raster).
 *   `scale` converts them to metres; while it is null, measuring is disabled.
 * - Rooms are not stored. They are inferred visually from the walls.
 * - Nothing here limits wall angles. Right-angle drawing is an editor rule.
 * - A wall is its centreline plus a thickness. Its two faces, and the corners
 *   where faces meet, are computed from the walls around each node, so they
 *   are never stored and can't go stale.
 */

export const Point = z.object({ x: z.number(), y: z.number() });

export const Node = Point.extend({ id: z.string().min(1) });

/** Imported walls come from a confirmed floorplan and are frozen. */
export const WallOrigin = z.enum(["imported", "user"]);

/**
 * The two faces of a wall, named as seen on screen by someone walking along
 * the wall from its `from` node to its `to` node.
 */
export const WallSideName = z.enum(["left", "right"]);

/**
 * One finish panel on a wall face: a rectangle in metres. `from`/`to` run
 * along the face from its start corner (the end at the wall's `from` node);
 * `bottom`/`top` are heights above the floor. Panels never overlap.
 */
export const Finish = z
  .object({
    id: z.string().min(1),
    material: z.string().min(1), // id in the materials catalogue
    thicknessMm: z.number().positive(),
    from: z.number().min(0),
    to: z.number(),
    bottom: z.number().min(0),
    top: z.number(),
  })
  .refine((f) => f.to > f.from && f.top > f.bottom, {
    message: "A finish needs a positive width and height",
  });

/**
 * A face as it was when its finishes were placed, in metres. Openings are
 * measured along the face like finishes. When the face no longer matches,
 * the finishes on it need redoing.
 */
export const FaceSnapshot = z.object({
  lengthM: z.number().positive(),
  heightM: z.number().positive(),
  openings: z.array(
    z.object({ id: z.string().min(1), from: z.number(), to: z.number() }),
  ),
});

export const WallSide = z
  .object({
    finishes: z.array(Finish),
    finishedAgainst: FaceSnapshot,
    /** Set by the 2D editor when the face has changed since `finishedAgainst`. */
    needsRedo: z.boolean().default(false),
  })
  .superRefine((side, ctx) => {
    const { lengthM, heightM } = side.finishedAgainst;
    side.finishes.forEach((f, i) => {
      if (f.to > lengthM + 1e-6 || f.top > heightM + 1e-6) {
        ctx.addIssue({
          code: "custom",
          message: "Finish doesn't fit on its face",
          path: ["finishes", i],
        });
      }
      side.finishes.slice(0, i).forEach((g) => {
        const overlaps =
          f.from < g.to - 1e-6 &&
          g.from < f.to - 1e-6 &&
          f.bottom < g.top - 1e-6 &&
          g.bottom < f.top - 1e-6;
        if (overlaps) {
          ctx.addIssue({
            code: "custom",
            message: `Finish "${f.id}" overlaps "${g.id}"`,
            path: ["finishes", i],
          });
        }
      });
    });
  });

export const Wall = z.object({
  id: z.string().min(1),
  from: z.string().min(1), // node id
  to: z.string().min(1), // node id
  thickness: z.number().positive(), // drawing units
  origin: WallOrigin,
  /** Finishes on each face. Placed in 3D; the 2D editor only keeps them. */
  sides: z
    .object({ left: WallSide.optional(), right: WallSide.optional() })
    .optional(),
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

/**
 * Where a scale set by the user was measured: the two points picked, the real
 * length typed for them, and, if both points lie on one wall, which line of
 * that wall they were on. A wall's faces can differ in length, so this says
 * which one the length refers to.
 */
export const ScaleReference = z.object({
  a: Point,
  b: Point,
  lengthM: z.number().positive(),
  wallId: z.string().min(1).optional(),
  along: z.enum(["left", "right", "centre"]).optional(),
});

export const Scale = z.object({
  metresPerUnit: z.number().positive(),
  source: ScaleSource,
  reference: ScaleReference.optional(),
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
    version: z.literal(3),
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
export type WallSideName = z.infer<typeof WallSideName>;
export type WallSide = z.infer<typeof WallSide>;
export type Finish = z.infer<typeof Finish>;
export type FaceSnapshot = z.infer<typeof FaceSnapshot>;
export type ScaleReference = z.infer<typeof ScaleReference>;
export type Opening = z.infer<typeof Opening>;
export type Scale = z.infer<typeof Scale>;
export type Underlay = z.infer<typeof Underlay>;
export type Layout = z.infer<typeof Layout>;
