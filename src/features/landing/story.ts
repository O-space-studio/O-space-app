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
  { title: "Connectors", desc: "Hold the finish panels to the wall core." },
  { title: "Wall Core", desc: "The structure inside, in six module sizes." },
];

/** The entry in LAYERS for the finish panels. */
export const FINISH_LAYER = 1;
/**
 * Catalogue ids (src/lib/materials.json) the opened wall's finish panels step
 * through while their layer is shown, alternating light and dark: one from
 * each series but the slats, and a second stone in their place.
 */
export const FINISH_CYCLE = [
  "OAK-01", // light oak
  "ACOUSTIC-FELT-11", // navy
  "GLOSSY-05", // charcoal
  "STONE-DANISH-TRAVERTINE", // travertine
  "HUE-METALIC-1-2", // dark bronze
  "ACOUSTIC-FABRIC-04", // warm greige
  "HUE-LEATHER-1-2", // dark taupe
  "HUE-2-4", // beige
];
/**
 * Finishes in FINISH_CYCLE shown with their catalogue photo: the wood and
 * stone. The rest show their colour with faint relief.
 */
export const FINISH_PHOTOS = new Set([
  "OAK-01",
  "STONE-DANISH-TRAVERTINE",
  "REAL-03",
  "STONE-FANTASY-FOREST",
]);
/** How long each finish in FINISH_CYCLE stays on the wall. */
export const FINISH_MS = 800;
/** The opened wall's finish before the cycle starts: the off-white on the flat's other walls. */
export const FINISH_NEUTRAL = "HUE-1-1";

/** How long each life stage, and each wall layer, stays on screen. The videos are cut to these. */
export const CHAPTER_MS = 6000;
/**
 * The overview clip opens settled on the first stage. After the last one, it
 * goes back to the first over this long, so it loops without a jump.
 */
export const RETURN_MS = 4000;
export const OVERVIEW_CLIP_MS = CHAPTERS.length * CHAPTER_MS + RETURN_MS;
/** The life stage on screen `ms` into the overview clip: the first again during the return. */
export function chapterAt(ms: number) {
  const i = Math.floor(ms / CHAPTER_MS);
  return i < CHAPTERS.length ? i : 0;
}
export const LAYER_MS = 2600;
/** Each wall layer's time on screen. The finish panels stay until every finish has shown. */
export const LAYER_DURATIONS_MS = LAYERS.map((_, i) =>
  i === FINISH_LAYER ? FINISH_MS * FINISH_CYCLE.length : LAYER_MS,
);
/** Where wall layer `i` starts in one pass through the layers, in ms. */
export const layerOffset = (i: number) =>
  LAYER_DURATIONS_MS.slice(0, i).reduce((sum, ms) => sum + ms, 0);
/** One pass through every wall layer, in ms. */
export const INSIDE_PASS_MS = layerOffset(LAYER_DURATIONS_MS.length);
/**
 * The inside clip runs through the layers twice. The first pass flies in
 * under "Brackets" and plays once; the second starts with the camera already
 * inside, and loops. It begins just as the first pass ends, so the loop
 * joins without a jump.
 */
export const INSIDE_LOOP_START_MS = INSIDE_PASS_MS;
export const INSIDE_CLIP_MS = 2 * INSIDE_PASS_MS;
/** Where wall layer `i` starts in the inside clip's looping pass, and how long it lasts, in ms. */
export const layerSlice = (i: number) => ({
  start: INSIDE_LOOP_START_MS + layerOffset(i),
  ms: LAYER_DURATIONS_MS[i],
});
/**
 * The finish on the opened wall `ms` into the inside clip, as an index into
 * FINISH_CYCLE: in each pass, -1 (the neutral finish) until the finish
 * panels' caption, then each in turn, holding on the last.
 */
export function finishAt(ms: number) {
  const t = (ms % INSIDE_PASS_MS) - layerOffset(FINISH_LAYER);
  if (t < 0) return -1;
  return Math.min(FINISH_CYCLE.length - 1, Math.floor(t / FINISH_MS));
}
/** The wall layer on screen `ms` into the inside clip. */
export function layerAt(ms: number) {
  const t = ms % INSIDE_PASS_MS;
  let end = 0;
  for (let i = 0; i < LAYER_DURATIONS_MS.length; i++) {
    end += LAYER_DURATIONS_MS[i];
    if (t < end) return i;
  }
  return LAYER_DURATIONS_MS.length - 1;
}

/**
 * Version in the clips' filenames. public/landing is cached for up to a week
 * (next.config.ts), so re-recorded clips need new names or visitors keep the
 * old ones: bump this and name the new files to match (docs/landing-video.md).
 */
export const CLIP_VERSION = "v9";

/** Pre-recorded clips of the 3D flat, rendered from RoomScene. */
export const videoUrl = (
  clip: "overview" | "inside",
  shape: "wide" | "tall",
  ext: "mp4" | "webp",
) => `/landing/${clip}-${shape}-${CLIP_VERSION}.${ext}`;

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

/**
 * Walls are drawn cut away at this height, like an architectural model, so
 * every room can be seen into. The real ceiling is still H (for scale).
 */
export const CUT = Math.round(H * 0.72);

/** A cot, for the nursery. */
const crib = (up: boolean) => ({ x: 20, y: 330, w: 60, d: 44, h: 30, up });
/** A single bed, once the nursery grows into a kid's room. */
const kidsBed = (up: boolean) => ({ x: 20, y: 262, w: 76, d: 124, h: 22, up });

/**
 * One arrangement per chapter. The changing room is at the front-left, the
 * corner the camera sees best. n2 runs east from the west wall; n1 runs south
 * from n2's line to the front of the flat; the gap between n2's end and n1 is
 * the room's doorway. Footprints are checked in collisions.ts.
 */
export const STAGES: Stage[] = [
  // Today: one open living space; the table sits where the nursery will go.
  {
    n1: { x: 130, y: 270, len: 130, vertical: true, up: false },
    n2: { x: 0, y: 270, len: 90, vertical: false, up: false },
    sofa: { x: 380, y: 330 },
    rug: { x: 370, y: 236 },
    dining: { x: 40, y: 300 },
    kid: crib(false),
    desk: false,
  },
  // A new arrival: a nursery by the west window.
  {
    n1: { x: 130, y: 270, len: 130, vertical: true, up: true },
    n2: { x: 0, y: 270, len: 90, vertical: false, up: true },
    sofa: { x: 380, y: 330 },
    rug: { x: 370, y: 236 },
    dining: { x: 240, y: 250 },
    kid: crib(true),
    desk: false,
  },
  // Growing up: the same walls move out to make a kid's room.
  {
    n1: { x: 190, y: 230, len: 170, vertical: true, up: true },
    n2: { x: 0, y: 230, len: 150, vertical: false, up: true },
    sofa: { x: 380, y: 330 },
    rug: { x: 370, y: 236 },
    dining: { x: 240, y: 250 },
    kid: kidsBed(true),
    desk: false,
  },
  // Working from home: a smaller, quiet study with a door.
  {
    n1: { x: 120, y: 290, len: 110, vertical: true, up: true },
    n2: { x: 0, y: 290, len: 80, vertical: false, up: true },
    sofa: { x: 380, y: 330 },
    rug: { x: 370, y: 236 },
    dining: { x: 240, y: 250 },
    kid: kidsBed(false),
    desk: true,
  },
];

/** The study's desk: against the front of the flat, its chair to the north. */
export const DESK = { x: 8, y: 352 };

/** The two beds, heads to the north wall, each under a window. */
export const BEDS = [
  { x: 170, y: 20 },
  { x: 350, y: 20 },
];

/** Doors are 2.1 m tall (cut off by the section where walls are drawn lower). */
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
}

/**
 * Walls that never move. A spine runs across the flat at y 180, with a door
 * into each bedroom behind it; a divider separates the two bedrooms.
 */
export const FIXED_WALLS: PlanWall[] = [
  { x: 0, y: 180, len: 40, vertical: false, up: true },
  { x: 90, y: 180, len: 210, vertical: false, up: true },
  { x: 300, y: 180, len: 220, vertical: false, up: true },
  { x: 570, y: 180, len: 30, vertical: false, up: true },
  { x: 300, y: 0, len: 180, vertical: true, up: true },
];
/** The wall "See inside a wall" opens up: the spine behind the living room. */
export const OPENED_WALL = FIXED_WALLS[2];

/** Catalogue ids (src/lib/materials.json) of the finish on each wall. */
export const WALL_FINISHES = {
  /** FIXED_WALLS, in order: the spine in soft off-white, the divider in stone. */
  fixed: ["HUE-1-1", "HUE-1-1", "HUE-1-1", "HUE-1-1", "STONE-SARDIN-YELLOW"],
  /** The two walls that move: light oak slats and a warm acoustic felt. */
  n1: "SLAT-03",
  n2: "ACOUSTIC-FELT-05",
};

/** The bedroom doors in the spine, both opening into the bedrooms. */
export const FIXED_DOORS: Doorway[] = [
  {
    x: 40,
    y: 180,
    w: 50,
    vertical: false,
    hinge: "start",
    swing: -1,
    up: true,
  },
  { x: 520, y: 180, w: 50, vertical: false, hinge: "end", swing: -1, up: true },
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
    swing: 1,
    up: stage.n1.up && stage.n2.up,
  };
}

/**
 * The wall's build-up across its thickness: offset and depth (in the same
 * units as T), which entry in LAYERS it belongs to, and what is drawn there:
 * finish panels stepping through FINISH_CYCLE, finish connectors with their
 * raised faces toward `connectors` (-1 or 1 across the wall), or the wall
 * core's panels.
 */
export const WALL_BUILD_UP: ({
  offset: number;
  depth: number;
  layer: number;
} & ({ finish: true } | { connectors: -1 | 1 } | { core: true }))[] = [
  { offset: 0, depth: 2, finish: true, layer: FINISH_LAYER },
  { offset: 2, depth: 3, connectors: -1, layer: 2 },
  { offset: 5, depth: 4, core: true, layer: 3 },
  { offset: 9, depth: 3, connectors: 1, layer: 2 },
  { offset: 12, depth: 2, finish: true, layer: FINISH_LAYER },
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
  west: [{ from: 320, to: 385 }],
};
export const SILL = 28;
export const HEAD = 108;

/** Where the plants and the floor lamp stand: corners no wall ever moves into. */
export const DECOR = {
  fig: { x: 585, y: 385 },
  olive: { x: 585, y: 215 },
  /** On the sill of the first north window. */
  sillPlant: { x: 98, y: -7 },
  lamp: { x: 550, y: 300 },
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
