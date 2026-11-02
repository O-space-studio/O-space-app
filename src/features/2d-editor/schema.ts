import { z } from "zod";
import { FloorplanDraft, Layout } from "@/lib/schema";
import catalogue from "@/lib/materials.json";

/** What the editor can open: a confirmed layout, or a reader's draft to review. */
export type EditorFile =
  { kind: "layout"; layout: Layout } | { kind: "draft"; draft: FloorplanDraft };

/** Parse a user-supplied JSON file. Throws an Error with a readable message. */
export function parseEditorFile(text: string): EditorFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("That file isn't valid JSON.");
  }
  const layout = Layout.safeParse(json);
  if (layout.success) return { kind: "layout", layout: layout.data };
  const draft = FloorplanDraft.safeParse(json);
  if (draft.success) return { kind: "draft", draft: draft.data };

  const version = (json as { version?: unknown } | null)?.version;
  const issues = (version === 3 ? layout : draft).error.issues
    .slice(0, 3)
    .map((i) => `${i.path.join(".") || "file"}: ${i.message}`);
  throw new Error(`Not a valid floor plan file. ${issues.join("; ")}`);
}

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
