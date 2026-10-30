/**
 * What the landing page's 3D flat shows, taken from the Figma mockup
 * ("J3 · Calm, centred"). Plan coordinates are the mockup's: a 600 × 400
 * floor, x to the east and y to the south, in the same units as wall
 * thickness and height.
 */

export interface Caption {
  title: string;
  desc: string;
}

/** The life stages the flat cycles through. */
export const CHAPTERS: Caption[] = [
  { title: "Today", desc: "Two bedrooms and an open living space." },
  {
    title: "A new arrival",
    desc: "Two walls rise to make a nursery. One afternoon.",
  },
  {
    title: "Growing up",
    desc: "The same walls move to give them a room of their own.",
  },
  {
    title: "Working from home",
    desc: "Later, a quiet study with a door you can close.",
  },
];

/** The layers of one wall, shown in "See inside a wall". */
export const LAYERS: Caption[] = [
  {
    title: "Brackets",
    desc: "Pressed between floor and ceiling. Nothing drilled.",
  },
  {
    title: "Finish panels",
    desc: "The surface you live with, and can change anytime.",
  },
  // TODO: copy from the mockup is a placeholder; confirm with Aaron.
  { title: "Dampeners", desc: "[Confirm purpose with Aaron]" },
  { title: "Skeleton", desc: "The structure inside, in six module sizes." },
];

export const FLOOR = { w: 600, d: 400 };
/** Wall thickness and height. */
export const T = 14;
export const H = 124;

export interface PlanWall {
  x: number;
  y: number;
  len: number;
  /** Runs north–south (along y) rather than east–west. */
  vertical: boolean;
  up: boolean;
}

interface Placed {
  x: number;
  y: number;
}

export interface Stage {
  n1: PlanWall;
  n2: PlanWall;
  sofa: Placed;
  rug: Placed;
  dining: Placed;
  kid: Placed & { w: number; d: number; h: number; up: boolean };
  desk: boolean;
}

const nursery = (up: boolean) => ({
  x: 285,
  y: 40,
  w: 60,
  d: 44,
  h: 30,
  up,
});
const kidsRoom = (up: boolean) => ({
  x: 286,
  y: 28,
  w: 76,
  d: 124,
  h: 22,
  up,
});

/** One arrangement per chapter. n1 and n2 are the walls that move. */
export const STAGES: Stage[] = [
  {
    n1: { x: 213, y: 0, len: 170, vertical: true, up: false },
    n2: { x: 254, y: 170, len: 133, vertical: false, up: false },
    sofa: { x: 60, y: 312 },
    rug: { x: 70, y: 196 },
    dining: { x: 250, y: 70 },
    kid: nursery(false),
    desk: false,
  },
  {
    n1: { x: 213, y: 0, len: 170, vertical: true, up: true },
    n2: { x: 254, y: 170, len: 133, vertical: false, up: true },
    sofa: { x: 50, y: 318 },
    rug: { x: 50, y: 206 },
    dining: { x: 80, y: 80 },
    kid: nursery(true),
    desk: false,
  },
  {
    n1: { x: 233, y: 0, len: 210, vertical: true, up: true },
    // Stops at the face of the second fixed wall (x 373), not inside it.
    n2: { x: 274, y: 210, len: 99, vertical: false, up: true },
    sofa: { x: 50, y: 318 },
    rug: { x: 50, y: 206 },
    dining: { x: 80, y: 80 },
    kid: kidsRoom(true),
    desk: false,
  },
  {
    n1: { x: 143, y: 0, len: 160, vertical: true, up: true },
    n2: { x: 0, y: 160, len: 106, vertical: false, up: true },
    sofa: { x: 200, y: 312 },
    rug: { x: 210, y: 196 },
    dining: { x: 236, y: 70 },
    kid: kidsRoom(false),
    desk: true,
  },
];

/** Walls that never move. The second one is the wall "See inside a wall" opens up. */
export const FIXED_WALLS: PlanWall[] = [
  { x: 373, y: 0, len: 138, vertical: true, up: true },
  { x: 373, y: 196, len: 134, vertical: true, up: true },
  { x: 387, y: 193, len: 213, vertical: false, up: true },
];
export const OPENED_WALL = FIXED_WALLS[1];

/** Catalogue ids (src/lib/materials.json) of the finish on each wall. */
export const WALL_FINISHES = {
  /** FIXED_WALLS, in order. */
  fixed: ["TOUCH-03", "HUE-1-1", "STONE-SARDIN-YELLOW"],
  /** The two walls that move: light oak slats and a warm acoustic felt. */
  n1: "SLAT-03",
  n2: "ACOUSTIC-FELT-05",
};

/**
 * The wall's build-up across its thickness: offset and depth (in the same
 * units as T), colour, and which entry in LAYERS it belongs to.
 */
export const WALL_BUILD_UP: {
  offset: number;
  depth: number;
  color: string;
  layer: number;
}[] = [
  { offset: 0, depth: 2, color: "#efe9e1", layer: 1 },
  { offset: 2, depth: 3, color: "#b9bc98", layer: 2 },
  { offset: 5, depth: 4, color: "#6e4f42", layer: 3 },
  { offset: 9, depth: 3, color: "#b9bc98", layer: 2 },
  { offset: 12, depth: 2, color: "#efe9e1", layer: 1 },
];
export const BRACKET_COLOR = "#b8b0a4";

/**
 * Window openings in the outer walls, as spans along each wall, with the sill
 * and head heights shared by all of them. The north wall runs along x at the
 * top of the plan, the west wall along y on the left.
 */
export const WINDOWS = {
  north: [
    { from: 60, to: 175 },
    { from: 440, to: 560 },
  ],
  west: [{ from: 225, to: 320 }],
};
export const SILL = 28;
export const HEAD = 108;

/** Where the plants and the floor lamp stand: corners no wall ever moves into. */
export const DECOR = {
  fig: { x: 26, y: 374 },
  olive: { x: 584, y: 380 },
  /** On the sill of the first north window. */
  sillPlant: { x: 118, y: -7 },
  lamp: { x: 24, y: 296 },
};

/** Scene colours, from the mockup. */
export const COLORS = {
  finish: "#c4a284",
  shell: "#efe9e0",
  /** Slim brushed-metal track along the top of each O.space wall. */
  cap: "#bdb6ac",
  /** Window frames: a dark bronze. */
  frame: "#6b5a4c",
  /** The paper the model stands on. */
  paper: "#ece4d6",
  pot: "#b98a6a",
  stonePot: "#d8d1c6",
  leaf: "#6f7a4a",
  leafLight: "#8f9a6a",
  olive: "#9aa27a",
  bark: "#7d6a58",
  base: "#e4dbcd",
  rug: "#ebe2d4",
  sofa: "#ddd0bd",
  cushion: "#e7ddcf",
  dining: "#cdb89f",
  wood: "#9c8670",
  bedFrame: "#e2d5c3",
  bed: "#f6f2ea",
  pillow: "#fbf8f3",
  throw: "#d8c3a6",
  /** Colour of shadows on the page around the model. */
  shadow: "#4a3226",
  desk: "#d6c4ac",
  /** What the rest of the flat fades towards while a wall is opened. */
  night: "#2b2a28",
};
