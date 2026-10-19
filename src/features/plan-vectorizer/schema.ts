import { z } from "zod";

// Shape of plans.json, written by vectorize.py. Everything is in source-image pixels
// (x right, y down), not the metres that @/lib/schema uses. `scale` converts between
// them when the plan's own dimension strings gave one; otherwise the user sets it.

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

// A dimension string read off the plan ("3000") and the line it labels, a → b
export const ScaleSample = z.object({
  text: z.string(),
  metres: z.number().positive(),
  a: Px,
  b: Px,
});

export const DetectedScale = z.object({
  metresPerPx: z.number().positive(),
  confidence: z.enum(["high", "low"]), // low = only one dimension string to go on
  samples: z.array(ScaleSample).min(1),
});
export type DetectedScale = z.infer<typeof DetectedScale>;

export const VectorPlan = z.object({
  size: Px, // width, height of the PNG
  walls: z.array(VectorWall),
  windows: z.array(VectorWindow),
  doors: z.array(VectorDoor),
  scale: DetectedScale.nullable(),
});
export type VectorPlan = z.infer<typeof VectorPlan>;

// keyed by PNG name without extension, e.g. "p6_99"
export const VectorPlans = z.record(z.string(), VectorPlan);
export type VectorPlans = z.infer<typeof VectorPlans>;

// The /plans upload: one image in, one plan out
export const UploadInput = z.object({
  file: z
    .file()
    .mime(["image/png", "image/jpeg"])
    .max(20 * 1024 * 1024),
});

export const UploadResult = z.object({
  plan: VectorPlan,
  scaleNote: z.string().nullable(), // why no scale was read, when plan.scale is null
});
export type UploadResult = z.infer<typeof UploadResult>;
