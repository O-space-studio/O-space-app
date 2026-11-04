import catalogue from "@/lib/materials.json";

/** A catalogue finish, as the quiz shows it. */
export interface Finish {
  id: string;
  name: string;
  color: string;
  series: string;
  /** A small photo of the finish, served from public/, when the catalogue has one. */
  swatch?: string;
}

/** Look up a finish by its catalogue id. Throws for an unknown id. */
export function finish(id: string): Finish {
  const material = catalogue.materials.find((m) => m.id === id);
  if (!material) throw new Error(`Unknown finish "${id}"`);
  const series = (catalogue.series as Record<string, { label: string }>)[
    material.series
  ];
  const photo = "swatch" in material ? material.swatch : undefined;
  return {
    id,
    name: material.name,
    color: material.color,
    series: series?.label ?? material.series,
    ...(photo && { swatch: `/${photo}` }),
  };
}

export type Role = "main" | "highlight" | "accent";
export const ROLES: Role[] = ["main", "highlight", "accent"];
export const ROLE_LABEL: Record<Role, string> = {
  main: "Main walls",
  highlight: "Highlight wall",
  accent: "Accent panel",
};

/** How light the highlight wall is, which decides how it sits with the floor and sofa. */
export type Tone = "light" | "mid" | "dark";

export interface Look {
  id: string;
  name: string;
  tone: Tone;
  tags: string[];
  /** Catalogue ids for each wall. */
  main: string;
  highlight: string;
  accent: string;
}

/** Starting looks, each made of three real O.space finishes. */
export const LOOKS: Look[] = [
  {
    id: "warm-oak",
    name: "Warm Oak",
    tone: "mid",
    tags: ["wood", "calm"],
    main: "HUE-1-1",
    highlight: "SLAT-02",
    accent: "ACOUSTIC-FABRIC-02",
  },
  {
    id: "soft-birch",
    name: "Soft Birch",
    tone: "light",
    tags: ["wood", "light"],
    main: "TOUCH-01",
    highlight: "SLAT-03",
    accent: "ACOUSTIC-FELT-03",
  },
  {
    id: "walnut-night",
    name: "Walnut Night",
    tone: "dark",
    tags: ["wood", "bold"],
    main: "HUE-2-5",
    highlight: "OAK-02",
    accent: "ACOUSTIC-FELT-11",
  },
  {
    id: "sunbaked-clay",
    name: "Sunbaked Clay",
    tone: "light",
    tags: ["texture", "calm"],
    main: "HUE-2-4",
    highlight: "STONE-LIME-YELLOW",
    accent: "ACOUSTIC-FABRIC-10",
  },
  {
    id: "city-concrete",
    name: "City Concrete",
    tone: "dark",
    tags: ["texture", "bold"],
    main: "STONE-GREY-WHITE",
    highlight: "STONE-LIME-BLACK-GREY",
    accent: "ACOUSTIC-FELT-07",
  },
  {
    id: "quiet-mist",
    name: "Quiet Mist",
    tone: "dark",
    tags: ["light", "calm"],
    main: "HUE-1-1",
    highlight: "GLOSSY-05",
    accent: "STONE-VENUS-GREY",
  },
];

// Fail at build time, not on screen, if a look names a finish that isn't in the catalogue.
for (const look of LOOKS) for (const role of ROLES) finish(look[role]);

export interface Floor {
  name: string;
  /** Front and back colours of the floor, and the joints drawn on it. */
  front: string;
  back: string;
  lines: "plank" | "tile" | null;
}

export const FLOORS = {
  light: {
    name: "Light wood",
    front: "#DCC9A6",
    back: "#C9B288",
    lines: "plank",
  },
  mid: { name: "Mid wood", front: "#B89C72", back: "#9E7F55", lines: "plank" },
  dark: {
    name: "Dark wood",
    front: "#6E5440",
    back: "#553F2F",
    lines: "plank",
  },
  tile: {
    name: "Light tile",
    front: "#EEEAE3",
    back: "#E2DDD4",
    lines: "tile",
  },
  grey: { name: "Grey tile", front: "#BDBCB6", back: "#ABAAA4", lines: "tile" },
  none: {
    name: "Not decided yet",
    front: "#D9D2C6",
    back: "#CEC6B8",
    lines: null,
  },
} satisfies Record<string, Floor>;
export type FloorId = keyof typeof FLOORS;

export interface Sofa {
  name: string;
  back: string;
  seat: string;
  cushion: string;
}

export const SOFAS = {
  light: {
    name: "Light",
    back: "#EFEAE1",
    seat: "#E4DDD1",
    cushion: "#D6CCBD",
  },
  mid: {
    name: "Mid tones",
    back: "#BDB2A1",
    seat: "#AFA392",
    cushion: "#9C8F7C",
  },
  dark: { name: "Dark", back: "#4E4A45", seat: "#433F3B", cushion: "#5E5953" },
  colour: {
    name: "Colourful",
    back: "#4F7486",
    seat: "#456879",
    cushion: "#D9A441",
  },
  none: {
    name: "Not bought yet",
    back: "#EFEAE1",
    seat: "#E4DDD1",
    cushion: "#D6CCBD",
  },
} satisfies Record<string, Sofa>;
export type SofaId = keyof typeof SOFAS;
