import catalogue from "@/lib/materials.json";
import feltNormal from "@/lib/textures/ACOUSTIC-FELT-05_normal.jpg";
import slatNormal from "@/lib/textures/SLAT-03_normal.jpg";
import stoneNormal from "@/lib/textures/STONE-SARDIN-YELLOW_normal.jpg";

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
}

/**
 * Textures have to be imported to be served, so only the finishes the landing
 * page uses are listed here. The scene is drawn as a model: each finish shows
 * its catalogue colour with its texture only as faint relief, because the
 * catalogue's photos are too small to look real up close.
 */
const RELIEF: Record<string, string> = {
  "SLAT-03": slatNormal.src,
  "ACOUSTIC-FELT-05": feltNormal.src,
  "STONE-SARDIN-YELLOW": stoneNormal.src,
};

interface SeriesLook {
  roughness?: number;
  metalness?: number;
  normalScale?: number;
}

/** Look up a finish by its catalogue id. Throws for an unknown id. */
export function finish(id: string): Finish {
  const material = catalogue.materials.find((m) => m.id === id);
  if (!material) throw new Error(`Unknown finish "${id}"`);
  const series = (catalogue.series as Record<string, SeriesLook>)[
    material.series
  ];
  const normalMap = RELIEF[id];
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
  };
}
