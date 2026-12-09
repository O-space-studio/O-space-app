import { z } from "zod";

/**
 * The layout model: what the 2D editor loads, edits and saves.
 *
 * - Coordinates are unitless "drawing units" (pixels for an imported raster).
 *   `scale` converts them to metres; while it is null, measuring is disabled.
 *   +x points east and +y points south, so north is the top of the drawing.
 * - Every wall runs north–south or east–west.
 * - A wall is its centreline plus a thickness. Its two faces, and the corners
 *   where faces meet, are computed from the walls around each node, so they
 *   are never stored and can't go stale. Which end of a wall is `from` only
 *   matters for opening offsets.
 * - Rooms are not stored. They are inferred visually from the walls.
 * - Finishes live on `surfaces`: stretches of wall face identified purely by
 *   their coordinates, so they survive walls being split or renumbered.
 */

export const Point = z.object({ x: z.number(), y: z.number() });

export const Node = Point.extend({ id: z.string().min(1) });

/** How far off north–south or east–west, in drawing units, a wall may be. */
export const AXIS_TOLERANCE = 0.5;

/** Imported walls come from a confirmed floorplan and are frozen. */
export const WallOrigin = z.enum(["imported", "user"]);

/**
 * What a wall is built as, when the plan says. HDB plans draw structural walls
 * solid, non-structural ones as two lines, and gable end walls as two lines
 * with a narrower pair inside.
 */
export const WallKind = z.enum(["structural", "non-structural", "gable-end"]);

export const Wall = z.object({
  id: z.string().min(1),
  from: z.string().min(1), // node id
  to: z.string().min(1), // node id
  thickness: z.number().positive(), // drawing units
  origin: WallOrigin,
  kind: WallKind.optional(), // unknown for user-drawn walls and plans that draw every wall the same
});

/** Which way a wall face looks, on the drawing (north = top). */
export const Facing = z.enum(["north", "south", "east", "west"]);

/**
 * One finish panel on a surface: a rectangle in metres. `from`/`to` run along
 * the surface from its west end (east–west surfaces) or north end (north–south
 * surfaces); `bottom`/`top` are heights above the floor. Panels never overlap.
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
 * A surface as it was when its finishes were placed, in metres. Openings are
 * measured along the surface like finishes. When the surface no longer
 * matches, its finishes need redoing.
 */
export const FaceSnapshot = z.object({
  lengthM: z.number().positive(),
  heightM: z.number().positive(),
  openings: z.array(
    z.object({ id: z.string().min(1), from: z.number(), to: z.number() }),
  ),
});

/**
 * One continuous stretch of wall face that has finishes on it: a straight run
 * where the faces of one or more walls meet end to end. Identified only by
 * coordinates (drawing units): an east–west surface lies on the line y = `at`
 * from x = `from` to x = `to`; a north–south one on x = `at` from y = `from`
 * to y = `to`. Surfaces without finishes aren't stored.
 */
export const Surface = z
  .object({
    id: z.string().min(1),
    runs: z.enum(["east-west", "north-south"]),
    at: z.number(),
    from: z.number(),
    to: z.number(),
    facing: Facing,
    finishedAgainst: FaceSnapshot,
    /** Set by the 2D editor when the surface has changed since `finishedAgainst`. */
    needsRedo: z.boolean().default(false),
    finishes: z.array(Finish),
  })
  .superRefine((surface, ctx) => {
    const issue = (message: string, path: (string | number)[]) =>
      ctx.addIssue({ code: "custom", message, path });
    if (surface.to <= surface.from) issue("Surface has no length", ["to"]);
    const sideways =
      surface.runs === "east-west" ? ["east", "west"] : ["north", "south"];
    if (sideways.includes(surface.facing)) {
      issue(`A ${surface.runs} surface can't face ${surface.facing}`, [
        "facing",
      ]);
    }
    const { lengthM, heightM } = surface.finishedAgainst;
    surface.finishes.forEach((f, i) => {
      if (f.to > lengthM + 1e-6 || f.top > heightM + 1e-6) {
        issue("Finish doesn't fit on its surface", ["finishes", i]);
      }
      surface.finishes.slice(0, i).forEach((g) => {
        const overlaps =
          f.from < g.to - 1e-6 &&
          g.from < f.to - 1e-6 &&
          f.bottom < g.top - 1e-6 &&
          g.bottom < f.top - 1e-6;
        if (overlaps) {
          issue(`Finish "${f.id}" overlaps "${g.id}"`, ["finishes", i]);
        }
      });
    });
  });

export const OpeningType = z.enum(["door", "window"]);

export const Opening = z.object({
  id: z.string().min(1),
  wallId: z.string().min(1),
  type: OpeningType,
  offset: z.number().min(0), // drawing units along the wall, from its `from` node
  width: z.number().positive(), // drawing units
  origin: WallOrigin,
  finish: z.string().min(1).optional(), // catalogue material id; doors only, painted white when absent
  // How far open, 0 (shut) to 1. When absent: shut in a room with an aircon, else open.
  open: z.number().min(0).max(1).optional(),
  // Doors only. The end of the opening the leaf hangs from: "start" is the end
  // nearer the wall's `from` node. "start" when absent.
  hinge: z.enum(["start", "end"]).optional(),
  // Doors only. The side of the wall the leaf swings into: "front" is the side
  // the wall's normal (-u.y, u.x) points to, u running `from` to `to`.
  // "front" when absent.
  swing: z.enum(["front", "back"]).optional(),
});

/**
 * Something that moves or cools the air, at a point in drawing units. An
 * aircon hangs on a wall and blows the way it faces, out of the wall; a floor
 * fan blows the way it faces; a ceiling fan ignores `facing`.
 */
export const Appliance = z.object({
  id: z.string().min(1),
  type: z.enum(["aircon", "ceiling-fan", "floor-fan"]),
  x: z.number(),
  y: z.number(),
  facing: Facing,
  on: z.boolean().optional(), // on when absent
  turnDeg: z.number().min(0).max(360).optional(), // floor fan: blows this way, 0 = north, clockwise; overrides `facing`
  speed: z.number().min(0).max(1).optional(), // floor fan: 1 when absent
});

/**
 * A socket the buyer places on a wall face in the 3D view. It sits on the face
 * at (`x`, `y`) in drawing units, `heightM` above the floor, facing into the room.
 */
export const Socket = z.object({
  id: z.string().min(1),
  type: z.enum(["3-pin", "usb"]), // 3-pin 13A, or USB A+C 21W
  x: z.number(),
  y: z.number(),
  facing: Facing,
  heightM: z.number().min(0),
});

const Hex = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i, "Expected a colour like #a1b2c3");

/** The floor inside the plan: a colour and the joints drawn on it. */
export const Floor = z.object({
  color: Hex,
  pattern: z.enum(["plank", "tile", "plain"]),
});

/** The kinds of furniture the 3D view can place. Sizes are fixed per kind. */
export const FurnitureType = z.enum([
  "sofa",
  "rug",
  "coffee-table",
  "plant",
  "double-bed",
  "kids-bed",
  "wardrobe",
  "desk",
  "armchair",
  "tv-console",
  "sideboard",
  "floor-lamp",
  "bookshelf",
  "dining-table",
  "bar-stools",
  "bedside-table",
  "dresser",
  "single-bed",
  "filing-cabinet",
  "toilet",
  "vanity",
  "shower",
  "bathtub",
  "kitchen-counter",
  "stove",
  "fridge",
]);

/**
 * A piece of furniture, for the 3D view. `x`, `y` is the middle of its
 * footprint in drawing units. `turnDeg` turns it clockwise seen from above.
 * `w` and `d` resize it (metres across and deep); absent, it's its type's
 * usual size.
 */
export const Furniture = z.object({
  id: z.string().min(1),
  type: FurnitureType,
  x: z.number(),
  y: z.number(),
  turnDeg: z.number().min(0).lt(360).default(0),
  color: Hex,
  w: z.number().positive().max(10).optional(),
  d: z.number().positive().max(10).optional(),
});

/**
 * The floor of one room, when it differs from the plan's `floor`. Rooms aren't
 * stored, so a room is named by one point inside it (drawing units).
 */
export const RoomFloor = z.object({
  id: z.string().min(1),
  x: z.number(),
  y: z.number(),
  floor: Floor,
});

/**
 * A ceiling light, for the 3D view's realism only: not sold or priced. `x`,
 * `y` is where it hangs, in drawing units. `tone` is its colour temperature:
 * cool 6500K, warm white 4000K, warm 2700K.
 */
export const Light = z.object({
  id: z.string().min(1),
  type: z.enum(["downlight", "pendant"]),
  x: z.number(),
  y: z.number(),
  tone: z.enum(["cool", "warm-white", "warm"]),
});

/** The paint on the plan's own walls in one room, named by a point inside it. */
export const RoomPaint = z.object({
  id: z.string().min(1),
  x: z.number(),
  y: z.number(),
  color: Hex,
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
 * that wall they were on: one of its faces or its centre. A wall's faces can
 * differ in length, so this says which one the length refers to.
 */
export const ScaleReference = z.object({
  a: Point,
  b: Point,
  lengthM: z.number().positive(),
  along: z.union([Facing, z.literal("centre")]).optional(),
});

export const Scale = z.object({
  metresPerUnit: z.number().positive(),
  source: ScaleSource,
  reference: ScaleReference.optional(),
});

/**
 * A word printed on the plan, like "BEDROOM 3" or "KITCHEN", where it sits
 * (same units as the nodes). The editor names rooms from these.
 */
export const PlanLabel = z.object({
  text: z.string().min(1).max(60),
  x: z.number(),
  y: z.number(),
});
export type PlanLabel = z.infer<typeof PlanLabel>;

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
    surfaces: z.array(Surface).default([]),
    underlay: Underlay.optional(),
    labels: z.array(PlanLabel).default([]), // room names printed on the plan
    floor: Floor.optional(), // used by 3D; a default floor when absent
    wallPaint: Hex.optional(), // used by 3D; white when absent
    appliances: z.array(Appliance).default([]), // used by 3D airflow
    sockets: z.array(Socket).default([]), // placed in 3D, priced in the buy step
    furniture: z.array(Furniture).default([]), // placed in 3D
    roomFloors: z.array(RoomFloor).default([]), // used by 3D; beat `floor` in their room
    lights: z.array(Light).default([]), // placed in 3D, for looks only
    roomPaints: z.array(RoomPaint).default([]), // used by 3D; beat `wallPaint` in their room
    // Compass bearing of the top of the drawing, in degrees clockwise from
    // true north. Used by the feng shui lens; unknown when absent.
    northDeg: z.number().min(0).lt(360).optional(),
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
      if (
        Math.abs(a.x - b.x) > AXIS_TOLERANCE &&
        Math.abs(a.y - b.y) > AXIS_TOLERANCE
      ) {
        issue(
          `Wall "${w.id}" isn't straight: walls run north–south or east–west`,
          ["walls", i],
        );
      }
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

    const surfaceIds = new Set<string>();
    layout.surfaces.forEach((surface, i) => {
      if (surfaceIds.has(surface.id))
        issue(`Duplicate surface id "${surface.id}"`, ["surfaces", i, "id"]);
      surfaceIds.add(surface.id);
    });
  });

export type Point = z.infer<typeof Point>;
export type Node = z.infer<typeof Node>;
export type WallKind = z.infer<typeof WallKind>;
export type Wall = z.infer<typeof Wall>;
export type Facing = z.infer<typeof Facing>;
export type Surface = z.infer<typeof Surface>;
export type Finish = z.infer<typeof Finish>;
export type FaceSnapshot = z.infer<typeof FaceSnapshot>;
export type ScaleReference = z.infer<typeof ScaleReference>;
export type Opening = z.infer<typeof Opening>;
export type Scale = z.infer<typeof Scale>;
export type Underlay = z.infer<typeof Underlay>;
export type Floor = z.infer<typeof Floor>;
export type Appliance = z.infer<typeof Appliance>;
export type Socket = z.infer<typeof Socket>;
export type FurnitureType = z.infer<typeof FurnitureType>;
export type Furniture = z.infer<typeof Furniture>;
export type RoomFloor = z.infer<typeof RoomFloor>;
export type Light = z.infer<typeof Light>;
export type RoomPaint = z.infer<typeof RoomPaint>;
export type Layout = z.infer<typeof Layout>;
