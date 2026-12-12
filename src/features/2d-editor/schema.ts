import { z } from "zod";
import type { FloorplanDraft, Layout } from "@/lib/schema";
import catalogue from "@/lib/materials.json";

/** What the editor can open: a confirmed layout, or a reader's draft to review. */
export type EditorFile =
  { kind: "layout"; layout: Layout } | { kind: "draft"; draft: FloorplanDraft };

const Series = z.object({
  label: z.string(),
  priceFrom: z.number().nullable(),
  roughness: z.number(),
  metalness: z.number(),
  normalScale: z.number().optional(),
  clearcoat: z.number().optional(),
});

const Material = z.object({
  id: z.string(),
  name: z.string(),
  series: z.string(),
  color: z.string(),
  swatch: z.string(), // path under public/, e.g. "textures/X_swatch.jpg"
  map: z.string().optional(),
  normalMap: z.string().optional(),
  repeatMeters: z.number().positive().optional(),
});

export type Material = z.infer<typeof Material>;
export type Series = z.infer<typeof Series>;

/** The finishes catalogue. Image paths are served from `public/`. */
export const CATALOGUE = z
  .object({
    series: z.record(z.string(), Series),
    materials: z.array(Material),
  })
  .parse(catalogue);

export const materialById = new Map(CATALOGUE.materials.map((m) => [m.id, m]));
