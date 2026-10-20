import { z } from "zod";

// Shape of plans.json, written by vectorize.py. Everything is in source-image pixels
// (x right, y down), not the metres that @/lib/schema uses: the PNGs carry no scale.

const Px = z.tuple([z.number(), z.number()]);
const Ring = z.array(Px).min(3);

export const VectorWall = z.object({ outer: Ring, holes: z.array(Ring) });

// x0, y0, x1, y1 of the glazing strip
export const VectorWindow = z.tuple([
  z.number(),
  z.number(),
  z.number(),
  z.number(),
]);

export const VectorDoor = z.object({
  hinge: Px,
  radius: z.number(),
  closed: Px, // hinge → closed is the doorway
  open: Px, // hinge → open is the leaf as drawn
});

export const VectorPlan = z.object({
  size: Px, // width, height of the PNG
  walls: z.array(VectorWall),
  windows: z.array(VectorWindow),
  doors: z.array(VectorDoor),
});

// keyed by PNG name without extension, e.g. "p6_99"
export const VectorPlans = z.record(z.string(), VectorPlan);
export type VectorPlans = z.infer<typeof VectorPlans>;
