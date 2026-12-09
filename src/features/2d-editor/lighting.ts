/** Times of day the 3D view can be lit for. No three.js here, so the 2D bundle stays small. */
export type Lighting = "day" | "sundown" | "night";

export interface LightingPreset {
  label: string;
  /** Background colour. */
  sky: string;
  /** Soft light from all round: sky colour above, bounce off the ground below. */
  ambient: { sky: string; ground: string; intensity: number };
  /** The sun (the moon at night), which casts the shadows. Angles in degrees. */
  sun: { color: string; intensity: number; elevation: number; azimuth: number };
  /** How strongly reflections of the surroundings show. */
  reflections: number;
  /** Light coming in through each window, both ways. */
  window: { color: string; intensity: number };
  /** How bright the ceiling lights are: full at night, faint in daylight. */
  fittings: number;
  /**
   * The world outside while walking through: `<hdri>.jpg` to see (an HDB
   * estate in Singapore), `<hdri>.hdr` to light by. The sun above is where
   * the light's is.
   */
  hdri: string;
}

export const LIGHTINGS: Record<Lighting, LightingPreset> = {
  day: {
    label: "Day",
    sky: "#eef1f4",
    ambient: { sky: "#dfe9f5", ground: "#b8ad9c", intensity: 0.7 },
    sun: { color: "#fff3e0", intensity: 3, elevation: 48, azimuth: 126 },
    reflections: 0.3,
    window: { color: "#e3f0ff", intensity: 4 },
    fittings: 0.35,
    hdri: "/hdri/day",
  },
  sundown: {
    label: "Sundown",
    sky: "#e7b48c",
    ambient: { sky: "#ffc89a", ground: "#6b5a4c", intensity: 0.5 },
    sun: { color: "#ff9a52", intensity: 2.4, elevation: 8, azimuth: 130 },
    reflections: 0.25,
    window: { color: "#ffb06b", intensity: 5 },
    fittings: 0.7,
    hdri: "/hdri/sundown",
  },
  night: {
    label: "Night",
    sky: "#0e1525",
    ambient: { sky: "#3a4a6e", ground: "#0b0d12", intensity: 0.25 },
    sun: { color: "#a9bbff", intensity: 0.35, elevation: 40, azimuth: 140 },
    reflections: 0.06,
    window: { color: "#8fa8ff", intensity: 1.6 },
    fittings: 1,
    hdri: "/hdri/night",
  },
};
