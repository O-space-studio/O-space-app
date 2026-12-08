import catalogue from "@/lib/materials.json";

/** A wall finish from the O.space catalogue, as the 3D scene needs it. */
export interface Finish {
  id: string;
  name: string;
  color: string;
  roughness: number;
  metalness: number;
  normalScale: number;
  /** Surface relief and the real-world size of one tile, for textured finishes. */
  normalMap?: string;
  repeatMeters?: number;
  /** The catalogue photo of the surface, when asked for and the catalogue has one. */
  map?: string;
}

/**
 * The finishes that show their texture. The scene is drawn as a model: each
 * finish shows its catalogue colour with its texture only as faint relief,
 * because the catalogue's photos are too small to look real up close.
 */
const RELIEF = new Set(["SLAT-03", "ACOUSTIC-FELT-05", "STONE-SARDIN-YELLOW"]);

interface SeriesLook {
  roughness?: number;
  metalness?: number;
  normalScale?: number;
}

function lookup(id: string) {
  const material = catalogue.materials.find((m) => m.id === id);
  if (!material) throw new Error(`Unknown finish "${id}"`);
  return material;
}

/** URL of a catalogue texture, served from public/. Throws if the finish has none. */
export function textureUrl(id: string, kind: "map" | "normalMap"): string {
  const material = lookup(id);
  if (!(kind in material)) throw new Error(`Finish "${id}" has no ${kind}`);
  return `/${(material as Record<typeof kind, string>)[kind]}`;
}

/**
 * Look up a finish by its catalogue id. Throws for an unknown id. `relief`
 * adds its surface texture as faint relief, and `photo` its catalogue photo,
 * when the catalogue has them.
 */
export function finish(
  id: string,
  { relief = RELIEF.has(id), photo = false } = {},
): Finish {
  const material = lookup(id);
  const series = (catalogue.series as Record<string, SeriesLook>)[
    material.series
  ];
  const normalMap =
    relief && "normalMap" in material ? textureUrl(id, "normalMap") : undefined;
  const map = photo && "map" in material ? textureUrl(id, "map") : undefined;
  return {
    id,
    name: material.name,
    color: material.color,
    roughness: series?.roughness ?? 0.8,
    metalness: series?.metalness ?? 0,
    normalScale: series?.normalScale ?? 0.5,
    ...(normalMap && {
      normalMap,
      repeatMeters:
        "repeatMeters" in material ? material.repeatMeters : undefined,
    }),
    ...(map && { map }),
  };
}
