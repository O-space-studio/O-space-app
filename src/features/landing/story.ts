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

/** A cot, for the nursery. */
const crib = (up: boolean) => ({ x: 20, y: 30, w: 60, d: 44, h: 30, up });
/** A single bed, once the nursery grows into a kid's room. */
const kidsBed = (up: boolean) => ({ x: 20, y: 20, w: 76, d: 124, h: 22, up });

/**
 * One arrangement per chapter. n1 and n2 are the walls that move: n1 runs
 * south from the north wall, n2 east from the west wall, and the gap between
 * n2's end and n1 is the new room's doorway. Furniture footprints are checked
 * in collisions.ts.
 */
export const STAGES: Stage[] = [
  // Today: one open living space; the table sits where the nursery will go.
  {
    n1: { x: 170, y: 0, len: 184, vertical: true, up: false },
    n2: { x: 0, y: 170, len: 130, vertical: false, up: false },
    sofa: { x: 60, y: 318 },
    rug: { x: 70, y: 220 },
    dining: { x: 60, y: 60 },
    kid: crib(false),
    desk: false,
  },
  // A new arrival: a nursery in the north-west corner, under the window.
  {
    n1: { x: 170, y: 0, len: 184, vertical: true, up: true },
    n2: { x: 0, y: 170, len: 130, vertical: false, up: true },
    sofa: { x: 60, y: 318 },
    rug: { x: 70, y: 220 },
    dining: { x: 230, y: 50 },
    kid: crib(true),
    desk: false,
  },
  // Growing up: the same walls move out to make a kid's room.
  {
    n1: { x: 230, y: 0, len: 214, vertical: true, up: true },
    n2: { x: 0, y: 200, len: 190, vertical: false, up: true },
    sofa: { x: 40, y: 330 },
    rug: { x: 60, y: 232 },
    dining: { x: 270, y: 240 },
    kid: kidsBed(true),
    desk: false,
  },
  // Working from home: a smaller, quiet study with a door.
  {
    n1: { x: 150, y: 0, len: 144, vertical: true, up: true },
    n2: { x: 0, y: 130, len: 110, vertical: false, up: true },
    sofa: { x: 60, y: 318 },
    rug: { x: 70, y: 214 },
    dining: { x: 220, y: 40 },
    kid: kidsBed(false),
    desk: true,
  },
];

/** Doors are 2.1 m tall; above them a lintel joins the walls either side. */
export const DOOR_H = 100;

/**
 * A doorway: a gap of width `w` in a wall line, starting at (x, y). The leaf
 * is hinged at the gap's `start` or `end` and swings to `swing`: +1 east or
 * south, -1 west or north.
 */
export interface Doorway {
  x: number;
  y: number;
  w: number;
  vertical: boolean;
  hinge: "start" | "end";
  swing: 1 | -1;
  up: boolean;
  /** Catalogue id of the lintel's finish, matching the wall it sits in. */
  finish: string;
}

/**
 * Walls that never move. A spine runs the full depth at x 373 with a door
 * into each bedroom, and a divider separates the two bedrooms.
 */
export const FIXED_WALLS: PlanWall[] = [
  { x: 373, y: 0, len: 120, vertical: true, up: true },
  { x: 373, y: 170, len: 130, vertical: true, up: true },
  { x: 373, y: 350, len: 50, vertical: true, up: true },
  { x: 387, y: 193, len: 213, vertical: false, up: true },
];
/** The wall "See inside a wall" opens up: the middle of the spine. */
export const OPENED_WALL = FIXED_WALLS[1];

/** Catalogue ids (src/lib/materials.json) of the finish on each wall. */
export const WALL_FINISHES = {
  /** FIXED_WALLS, in order: the spine in soft off-white, the divider in stone. */
  fixed: ["HUE-1-1", "HUE-1-1", "HUE-1-1", "STONE-SARDIN-YELLOW"],
  /** The two walls that move: light oak slats and a warm acoustic felt. */
  n1: "SLAT-03",
  n2: "ACOUSTIC-FELT-05",
};

/** The bedroom doors in the spine, both opening into the bedrooms. */
export const FIXED_DOORS: Doorway[] = [
  {
    x: 373,
    y: 120,
    w: 50,
    vertical: true,
    hinge: "start",
    swing: 1,
    up: true,
    finish: "HUE-1-1",
  },
  {
    x: 373,
    y: 300,
    w: 50,
    vertical: true,
    hinge: "end",
    swing: 1,
    up: true,
    finish: "HUE-1-1",
  },
];

/** The new room's door: the gap between n2's end and n1, opening into the room. */
export function doorOf(stage: Stage): Doorway {
  const start = stage.n2.x + stage.n2.len;
  return {
    x: start,
    y: stage.n2.y,
    w: stage.n1.x - start,
    vertical: false,
    hinge: "end",
    swing: -1,
    up: stage.n1.up && stage.n2.up,
    finish: WALL_FINISHES.n1,
  };
}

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
    { from: 40, to: 150 },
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
  sillPlant: { x: 98, y: -7 },
  lamp: { x: 24, y: 296 },
};

/** Scene colours, from the mockup. */
export const COLORS = {
  finish: "#c4a284",
  shell: "#efe9e0",
  /** Slim brushed-metal track along the top of each O.space wall. */
  cap: "#bdb6ac",
  /** Door leaves and jambs: light oak. */
  door: "#d9c3a2",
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
  duvet: "#efe6d8",
  headboard: "#cbb89f",
  /** Linen lamp shades. */
  shade: "#f3ece1",
  /** Colour of shadows on the page around the model. */
  shadow: "#4a3226",
  desk: "#d6c4ac",
  /** What the rest of the flat fades towards while a wall is opened. */
  night: "#2b2a28",
};
