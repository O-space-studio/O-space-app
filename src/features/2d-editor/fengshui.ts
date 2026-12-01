import { z } from "zod";
import { gridFor } from "./airflow";
import elementData from "./elements.json";
import { computeFaces, computeSurfaces, type SurfaceGeo } from "./faces";
import { CATALOGUE } from "./schema";
import starData from "./stars.json";
import type { Doc } from "./types";
import { canFinish } from "./finishable";
import { toFloor } from "./walls3d";

/**
 * The feng shui lens: the annual flying stars laid over the plan as a 3 × 3
 * grid, and what to do in each part of it.
 *
 * - The grid spans the house's extreme ends. Parts of it with (almost) no
 *   floor are missing corners.
 * - `northDeg` is the compass bearing of the top of the drawing. The North
 *   part is where an arrow from the middle, pointing north, leaves the grid;
 *   the other seven follow it clockwise round the edge.
 * - Each year's stars move at Li Chun, when the sun reaches 315° of
 *   ecliptic longitude, about 4 February.
 */

// ---------------------------------------------------------------- data

export const ELEMENTS = ["Wood", "Fire", "Earth", "Metal", "Water"] as const;
export type Element = (typeof ELEMENTS)[number];
const ElementName = z.enum(ELEMENTS);

export const ASPECTS = [
  "Academics",
  "Career",
  "Relationship",
  "Health",
  "Wealth",
] as const;
export type Aspect = (typeof ASPECTS)[number];

const Star = z.object({
  star: z.number().int().min(1).max(9),
  name: z.string(),
  element: ElementName,
  good: z.boolean(),
  theme: z.string(),
  aspects: z.array(z.enum(ASPECTS)),
});
export type Star = z.infer<typeof Star>;

const STAR_FILE = z
  .object({
    period: z.number(),
    periodYears: z.tuple([z.number(), z.number()]),
    stars: z.array(Star).length(9),
    aspects: z.record(z.enum(ASPECTS), z.string()),
  })
  .parse(starData);

const ELEMENT_FILE = z
  .object({
    cycle: z.array(ElementName).length(5),
    looks: z.record(ElementName, z.string()),
  })
  .parse(elementData);

export const PERIOD = {
  number: STAR_FILE.period,
  years: STAR_FILE.periodYears,
};
export const ASPECT_ROOMS = STAR_FILE.aspects;
export const ELEMENT_LOOKS = ELEMENT_FILE.looks;

/** A star's meaning, from `stars.json`. */
export function starInfo(n: number): Star {
  const star = STAR_FILE.stars.find((s) => s.star === n);
  if (!star) throw new Error(`No star ${n}`);
  return star;
}

const cycle = ELEMENT_FILE.cycle;
const step = (e: Element, by: number) => cycle[(cycle.indexOf(e) + by + 5) % 5];

/** The element that produces `e`: Water feeds Wood, so Water supports Wood. */
export const producerOf = (e: Element) => step(e, -1);
/** The element `e` produces, which draws its energy away: Wood drains Water. */
export const drainOf = (e: Element) => step(e, 1);
/** The element that overcomes `e` head on: Metal cuts Wood. Not suggested; draining is gentler. */
export const controllerOf = (e: Element) => step(e, 3);

/** What a star needs: support for a good star, a drain for a bad one. */
export function remedy(n: number): { elements: Element[]; reason: string } {
  const star = starInfo(n);
  const e = star.element;
  if (star.good) {
    const feed = producerOf(e);
    return {
      elements: [feed, e],
      reason: `${feed} and ${e} finishes feed star ${n} (${e}).`,
    };
  }
  const drain = drainOf(e);
  return {
    elements: [drain],
    reason: `${drain} finishes drain star ${n} (${e}), leading its energy away.`,
  };
}

/** For each element: the stars it supports, drains and overcomes. */
export function elementTable() {
  return ELEMENTS.map((element) => ({
    element,
    supports: STAR_FILE.stars
      .filter((s) => s.element === element || producerOf(s.element) === element)
      .map((s) => s.star),
    drains: STAR_FILE.stars
      .filter((s) => drainOf(s.element) === element)
      .map((s) => s.star),
    overcomes: STAR_FILE.stars
      .filter((s) => controllerOf(s.element) === element)
      .map((s) => s.star),
  }));
}

// ---------------------------------------------------------------- calendar

const DEG = Math.PI / 180;
const UNIX_EPOCH_JD = 2440587.5;
const DAY_MS = 86_400_000;

const wrap180 = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const mod360 = (d: number) => ((d % 360) + 360) % 360;

/**
 * Earth's heliocentric ecliptic longitude: the larger terms of VSOP87D, as
 * abridged in Meeus, Astronomical Algorithms, appendix III. Each row is
 * amplitude (1e-8 rad), phase (rad) and frequency (rad per millennium).
 */
const VSOP_L: [number, number, number][][] = [
  [
    [175347046, 0, 0],
    [3341656, 4.6692568, 6283.07585],
    [34894, 4.6261, 12566.1517],
    [3497, 2.7441, 5753.3849],
    [3418, 2.8289, 3.5231],
    [3136, 3.6277, 77713.7715],
    [2676, 4.4181, 7860.4194],
    [2343, 6.1352, 3930.2097],
    [1324, 0.7425, 11506.7698],
    [1273, 2.0371, 529.691],
    [1199, 1.1096, 1577.3435],
    [990, 5.233, 5884.927],
    [902, 2.045, 26.298],
    [857, 3.508, 398.149],
    [780, 1.179, 5223.694],
    [753, 2.533, 5507.553],
    [505, 4.583, 18849.228],
    [492, 4.205, 775.523],
    [357, 2.92, 0.067],
    [317, 5.849, 11790.629],
    [284, 1.899, 796.298],
    [271, 0.315, 10977.079],
    [243, 0.345, 5486.778],
    [206, 4.806, 2544.314],
    [205, 1.869, 5573.143],
    [202, 2.458, 6069.777],
    [156, 0.833, 213.299],
    [132, 3.411, 2942.463],
    [126, 1.083, 20.775],
    [115, 0.645, 0.98],
    [103, 0.636, 4694.003],
    [102, 0.976, 15720.839],
    [102, 4.267, 7.114],
    [99, 6.21, 2146.17],
    [98, 0.68, 155.42],
    [86, 5.98, 161000.69],
    [85, 1.3, 6275.96],
    [85, 3.67, 71430.7],
    [80, 1.81, 17260.15],
    [79, 3.04, 12036.46],
    [75, 1.76, 5088.63],
    [74, 3.5, 3154.69],
    [74, 4.68, 801.82],
    [70, 0.83, 9437.76],
    [62, 3.98, 8827.39],
    [61, 1.82, 7084.9],
    [57, 2.78, 6286.6],
    [56, 4.39, 14143.5],
    [56, 3.47, 6279.55],
    [52, 0.19, 12139.55],
    [52, 1.33, 1748.02],
    [51, 0.28, 5856.48],
    [49, 0.49, 1194.45],
    [41, 5.37, 8429.24],
    [41, 2.4, 19651.05],
    [39, 6.17, 10447.39],
    [37, 6.04, 10213.29],
    [37, 2.57, 1059.38],
    [36, 1.71, 2352.87],
    [36, 1.78, 6812.77],
    [33, 0.59, 17789.85],
    [30, 0.44, 83996.85],
    [30, 2.74, 1349.87],
    [25, 3.16, 4690.48],
  ],
  [
    [628331966747, 0, 0],
    [206059, 2.678235, 6283.07585],
    [4303, 2.6351, 12566.1517],
    [425, 1.59, 3.523],
    [119, 5.796, 26.298],
    [109, 2.966, 1577.344],
    [93, 2.59, 18849.23],
    [72, 1.14, 529.69],
    [68, 1.87, 398.15],
    [67, 4.41, 5507.55],
    [59, 2.89, 5223.69],
    [56, 2.17, 155.42],
    [45, 0.4, 796.3],
    [36, 0.47, 775.52],
    [29, 2.65, 7.11],
    [21, 5.34, 0.98],
    [19, 1.85, 5486.78],
    [19, 4.97, 213.3],
    [17, 2.99, 6275.96],
    [16, 0.03, 2544.31],
    [16, 1.43, 2146.17],
    [15, 1.21, 10977.08],
    [12, 2.83, 1748.02],
    [12, 3.26, 5088.63],
    [12, 5.27, 1194.45],
    [12, 2.08, 4694.0],
    [11, 0.77, 553.57],
    [10, 1.3, 6286.6],
    [10, 4.24, 1349.87],
    [9, 2.7, 242.73],
    [9, 5.64, 951.72],
    [8, 5.3, 2352.87],
    [6, 2.65, 9437.76],
    [6, 4.67, 4690.48],
  ],
  [
    [52919, 0, 0],
    [8720, 1.0721, 6283.0758],
    [309, 0.867, 12566.152],
    [27, 0.05, 3.52],
    [16, 5.19, 26.3],
    [16, 3.68, 155.42],
    [10, 0.76, 18849.23],
    [9, 2.06, 77713.77],
    [7, 0.83, 775.52],
    [5, 4.66, 1577.34],
    [4, 1.03, 7.11],
    [4, 3.44, 5573.14],
    [3, 5.14, 796.3],
    [3, 6.05, 5507.55],
    [3, 1.19, 242.73],
    [3, 6.12, 529.69],
    [3, 0.31, 398.15],
    [3, 2.28, 553.57],
    [2, 4.38, 5223.69],
    [2, 3.75, 0.98],
  ],
  [
    [289, 5.844, 6283.076],
    [35, 0, 0],
    [17, 5.49, 12566.15],
    [3, 5.2, 155.42],
    [1, 4.72, 3.52],
    [1, 5.3, 18849.23],
    [1, 5.97, 242.73],
  ],
  [
    [114, 3.142, 0],
    [8, 4.13, 6283.08],
    [1, 3.84, 12566.15],
  ],
  [[1, 3.14, 0]],
];

/** Earth–sun distance in AU, from the main terms of VSOP87D. Only needed for aberration. */
const VSOP_R: [number, number, number][][] = [
  [
    [100013989, 0, 0],
    [1670700, 3.0984635, 6283.07585],
    [13956, 3.05525, 12566.1517],
  ],
  [[103019, 1.10749, 6283.07585]],
];

const series = (rows: [number, number, number][][], tau: number) =>
  rows.reduce(
    (sum, row, power) =>
      sum +
      row.reduce((s, [a, b, c]) => s + a * Math.cos(b + c * tau), 0) *
        tau ** power,
    0,
  ) / 1e8;

/**
 * The sun's apparent ecliptic longitude in degrees at Julian Ephemeris Day
 * `jde` (Meeus ch. 25, higher accuracy), good to about 1″: VSOP87 for the
 * Earth, turned round, with the FK5 correction, nutation and aberration.
 */
export function sunLongitude(jde: number) {
  const tau = (jde - 2451545) / 365250;
  const t = tau * 10;
  const geometric = series(VSOP_L, tau) / DEG + 180 - 0.09033 / 3600;
  const omega = (125.04452 - 1934.136261 * t) * DEG;
  const l = (280.4665 + 36000.7698 * t) * DEG;
  const lm = (218.3165 + 481267.8813 * t) * DEG;
  const nutation =
    -17.2 * Math.sin(omega) -
    1.32 * Math.sin(2 * l) -
    0.23 * Math.sin(2 * lm) +
    0.21 * Math.sin(2 * omega);
  const aberration = -20.4898 / series(VSOP_R, tau);
  return mod360(geometric + (nutation + aberration) / 3600);
}

/** Terrestrial minus universal time, seconds (Espenak and Meeus, 2005–2050). */
function deltaT(year: number) {
  const t = year - 2000;
  return 62.92 + 0.32217 * t + 0.005589 * t * t;
}

/** The moment of Li Chun in `year`: the sun at 315°, about 4 February. */
export function liChun(year: number): Date {
  let jd = Date.UTC(year, 1, 4) / DAY_MS + UNIX_EPOCH_JD;
  const dt = deltaT(year) / 86_400;
  for (let i = 0; i < 20; i++) {
    // The sun moves about 0.9856° a day.
    const off = wrap180(315 - sunLongitude(jd + dt));
    jd += off / 0.9856;
    if (Math.abs(off) < 1e-7) break;
  }
  return new Date(Math.round((jd - UNIX_EPOCH_JD) * DAY_MS));
}

/** The feng shui year a moment falls in: until Li Chun it's still the year before. */
export function fengShuiYear(when: Date) {
  // Li Chun is early February, so the time zone of the calendar year never matters.
  const year = when.getUTCFullYear();
  return when < liChun(year) ? year - 1 : year;
}

// ---------------------------------------------------------------- stars

export const DIRECTIONS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
export type Direction = (typeof DIRECTIONS)[number];
export type Palace = Direction | "C";

export const DIRECTION_NAMES: Record<Palace, string> = {
  N: "North",
  NE: "North-east",
  E: "East",
  SE: "South-east",
  S: "South",
  SW: "South-west",
  W: "West",
  NW: "North-west",
  C: "Centre",
};

/** Where each star lives in the Lo Shu square, with 5 in the middle. */
const LO_SHU: Record<Palace, number> = {
  N: 1,
  SW: 2,
  E: 3,
  SE: 4,
  C: 5,
  NW: 6,
  W: 7,
  NE: 8,
  S: 9,
};

/** The star in the middle in `year`: 9 in 2000, then one less each year. */
export function centreStar(year: number) {
  return 9 - ((((year - 2000) % 9) + 9) % 9);
}

/**
 * Every part's star when `centre` is in the middle. The stars fly along the
 * Lo Shu path (centre, NW, W, NE, S, N, SW, E, SE) counting up, so each part
 * is its Lo Shu number shifted by the same amount.
 */
export function flyStars(centre: number): Record<Palace, number> {
  const out = {} as Record<Palace, number>;
  for (const [p, home] of Object.entries(LO_SHU) as [Palace, number][]) {
    out[p] = ((((centre - 1 + home - 5) % 9) + 9) % 9) + 1;
  }
  return out;
}

export const annualStars = (year: number) => flyStars(centreStar(year));

// ---------------------------------------------------------------- grid

/** A rectangle on the 3D floor, in metres: x east, z south (as the drawing). */
export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/**
 * The outer ring of the 3 × 3 grid, clockwise from the top middle, as slots
 * numbered row by row from the top left (0) to the bottom right (8).
 */
const RING = [1, 2, 5, 8, 7, 6, 3, 0];

/** Clockwise from the top of the drawing, in degrees, of a step (dx, dz). */
const bearingOf = (dx: number, dz: number) => mod360(Math.atan2(dx, -dz) / DEG);

/**
 * Which part of the grid each direction falls in. The North arrow, at
 * `-northDeg` from the top of the drawing, leaves the box through one ring
 * slot: that's North, and the others follow clockwise. `margin` is how far,
 * in degrees, the arrow is from the line between two slots; `shift` is the
 * change to `northDeg` that would just carry it over that line.
 */
export function directionsIn(box: Rect, northDeg: number) {
  const w = box.x1 - box.x0;
  const h = box.z1 - box.z0;
  // Where the ring slots meet on the edge, clockwise from the top left one.
  const lines = [
    [-w / 6, -h / 2],
    [w / 6, -h / 2],
    [w / 2, -h / 6],
    [w / 2, h / 6],
    [w / 6, h / 2],
    [-w / 6, h / 2],
    [-w / 2, h / 6],
    [-w / 2, -h / 6],
  ].map(([dx, dz]) => bearingOf(dx, dz));
  const north = mod360(-northDeg);
  // Ring slot i lies between lines i and i + 1.
  const first = lines.findIndex((from, i) => {
    const span = mod360(lines[(i + 1) % 8] - from);
    return mod360(north - from) < span;
  });
  const slots: Record<Palace, number> = { C: 4 } as Record<Palace, number>;
  DIRECTIONS.forEach((d, k) => (slots[d] = RING[(first + k) % 8]));
  const nearest = lines
    .map((line) => wrap180(north - line))
    .sort((p, q) => Math.abs(p) - Math.abs(q))[0];
  // Raising northDeg turns the arrow anticlockwise.
  const shift = nearest + Math.sign(nearest || 1) * 1;
  return { slots, margin: Math.abs(nearest), shift };
}

/** A reading closer than this to the line between two parts gets a warning. */
export const WARN_DEG = 2;

/** Room for changes: a clear square of floor this big, in metres. */
export const CLEAR_M = 0.9;

/** Below this share of floor, a part of the grid counts as missing. */
const MISSING_SHARE = 0.25;

export interface Sector {
  /** 0 to 8, row by row from the top left of the drawing. */
  slot: number;
  palace: Palace;
  star: number;
  rect: Rect;
  /** Floor inside the house, m². */
  floorM2: number;
  missing: boolean;
  /** A clear 900 × 900 mm square of floor fits. */
  roomy: boolean;
  /** Wall faces here that can take a finish, and how much of each lies here, m. */
  walls: { surface: SurfaceGeo; lengthM: number }[];
}

export interface Chart {
  year: number;
  box: Rect;
  sectors: Sector[];
  margin: number;
  shift: number;
}

/**
 * The house's extreme ends on the 3D floor, and for each slot of the 3 × 3
 * grid its floor area and whether a clear square fits. Null without walls
 * or a scale.
 */
function survey(doc: Doc) {
  const g = gridFor(doc);
  if (!g) return null;
  let [i0, j0, i1, j1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let k = 0; k < g.n; k++) {
    if (g.out[k] >= 0) continue;
    const i = k % g.nx;
    const j = (k - i) / g.nx;
    i0 = Math.min(i0, i);
    i1 = Math.max(i1, i);
    j0 = Math.min(j0, j);
    j1 = Math.max(j1, j);
  }
  if (i0 > i1) return null;
  const box: Rect = {
    x0: g.minX + i0 * g.cell,
    z0: g.minZ + j0 * g.cell,
    x1: g.minX + (i1 + 1) * g.cell,
    z1: g.minZ + (j1 + 1) * g.cell,
  };
  const ni = i1 - i0 + 1;
  const nj = j1 - j0 + 1;
  // Floor: inside, not wall, not a doorway. One row and column of padding
  // for the running sums.
  const sums = Array.from(
    { length: 9 },
    () => new Int32Array((ni + 1) * (nj + 1)),
  );
  const slotOf = (i: number, j: number) =>
    Math.min(2, Math.floor((3 * j) / nj)) * 3 +
    Math.min(2, Math.floor((3 * i) / ni));
  const floor = new Array<number>(9).fill(0);
  for (let j = 0; j < nj; j++) {
    for (let i = 0; i < ni; i++) {
      const k = (j0 + j) * g.nx + i0 + i;
      const open = g.out[k] < 0 && !g.solid[k] && g.gate[k] < 0;
      const s = slotOf(i, j);
      if (open) floor[s]++;
      for (let t = 0; t < 9; t++) {
        const sum = sums[t];
        const at = (j + 1) * (ni + 1) + i + 1;
        sum[at] =
          (open && t === s ? 1 : 0) +
          sum[at - 1] +
          sum[at - ni - 1] -
          sum[at - ni - 2];
      }
    }
  }
  const need = Math.ceil(CLEAR_M / g.cell - 1e-6);
  const fits = (t: number) => {
    const sum = sums[t];
    const at = (i: number, j: number) => sum[j * (ni + 1) + i];
    for (let j = need; j <= nj; j++) {
      for (let i = need; i <= ni; i++) {
        const inside =
          at(i, j) - at(i - need, j) - at(i, j - need) + at(i - need, j - need);
        if (inside === need * need) return true;
      }
    }
    return false;
  };
  const cellM2 = g.cell * g.cell;
  const slots = Array.from({ length: 9 }, (_, t) => {
    const r = Math.floor(t / 3);
    const c = t % 3;
    const rect: Rect = {
      x0: box.x0 + ((box.x1 - box.x0) * c) / 3,
      x1: box.x0 + ((box.x1 - box.x0) * (c + 1)) / 3,
      z0: box.z0 + ((box.z1 - box.z0) * r) / 3,
      z1: box.z0 + ((box.z1 - box.z0) * (r + 1)) / 3,
    };
    const area = (rect.x1 - rect.x0) * (rect.z1 - rect.z0);
    const floorM2 = floor[t] * cellM2;
    return {
      rect,
      floorM2,
      missing: floorM2 < MISSING_SHARE * area,
      roomy: fits(t),
    };
  });
  return { box, slots };
}

/** The finishable wall faces crossing `rect`, and how long each one is inside it. */
function wallsIn(doc: Doc, surfaces: SurfaceGeo[], rect: Rect) {
  const m = doc.scale?.metresPerUnit ?? 0;
  const grid = gridFor(doc);
  return surfaces.flatMap((surface) => {
    if (!canFinish(doc, surface, grid)) return [];
    const eastWest = surface.runs === "east-west";
    const a = toFloor(
      doc,
      eastWest
        ? { x: surface.from, y: surface.at }
        : { x: surface.at, y: surface.from },
    );
    if (!a) return [];
    const across = eastWest ? a.y : a.x;
    const [lo, hi] = eastWest ? [rect.z0, rect.z1] : [rect.x0, rect.x1];
    if (across < lo || across > hi) return [];
    const start = eastWest ? a.x : a.y;
    const end = start + (surface.to - surface.from) * m;
    const [from, to] = eastWest ? [rect.x0, rect.x1] : [rect.z0, rect.z1];
    const lengthM = Math.min(end, to) - Math.max(start, from);
    return lengthM > 0.1 ? [{ surface, lengthM }] : [];
  });
}

/**
 * The year's stars over the plan. Null until the plan has a scale, a
 * ceiling height and walls.
 */
export function chartFor(doc: Doc, northDeg: number, year: number) {
  const found = survey(doc);
  if (!found) return null;
  const { slots, margin, shift } = directionsIn(found.box, northDeg);
  const stars = annualStars(year);
  const surfaces = computeSurfaces(doc, computeFaces(doc));
  const sectors = (Object.entries(slots) as [Palace, number][])
    .map(([palace, slot]): Sector => ({
      slot,
      palace,
      star: stars[palace],
      ...found.slots[slot],
      walls: wallsIn(doc, surfaces, found.slots[slot].rect),
    }))
    .sort((p, q) => p.slot - q.slot);
  return { year, box: found.box, sectors, margin, shift } satisfies Chart;
}

/**
 * Bearing of the top of the drawing, from a compass reading taken looking
 * out of a wall face: `facing` is the way the face looks on the drawing.
 */
export function northFromReading(
  facing: "north" | "east" | "south" | "west",
  readingDeg: number,
) {
  const out = { north: 0, east: 90, south: 180, west: 270 }[facing];
  return mod360(readingDeg - out);
}

/** The parts of the drawing, for naming a slot without compass words. */
export const SLOT_NAMES = [
  "top-left",
  "top",
  "top-right",
  "left",
  "middle",
  "right",
  "bottom-left",
  "bottom",
  "bottom-right",
];

// ---------------------------------------------------------------- finishes

/** Series that read as one element whatever their colour. */
const SERIES_ELEMENT: Record<string, Element> = {
  classic: "Wood",
  real: "Wood",
  "acoustic-slat": "Wood",
  stone: "Earth",
  "hue-metallic": "Metal",
  glossy: "Water",
};

/** The element a colour reads as. */
export function colourElement(hex: string): Element {
  const [r, g, b] = [1, 3, 5].map(
    (i) => parseInt(hex.slice(i, i + 2), 16) / 255,
  );
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const chroma = max - min;
  const light = (max + min) / 2;
  if (light < 0.18) return "Water"; // black
  if (chroma < 0.06) return light < 0.35 ? "Water" : "Metal"; // greys and whites
  const sat = chroma / (1 - Math.abs(2 * light - 1));
  const hue =
    max === r
      ? mod360(((g - b) / chroma) * 60)
      : max === g
        ? ((b - r) / chroma + 2) * 60
        : ((r - g) / chroma + 4) * 60;
  if (hue >= 260) return "Fire"; // purple, pink, red
  if (hue < 15) return sat >= 0.45 ? "Fire" : "Earth"; // red, or reddish brown
  if (hue < 65) return "Earth"; // brown, beige, yellow
  if (hue < 190) return "Wood"; // green and teal
  return "Water"; // blue
}

/** The element a catalogue finish reads as: its material first, then its colour. */
export function finishElement(id: string): Element {
  const m = CATALOGUE.materials.find((x) => x.id === id);
  if (!m) throw new Error(`Unknown finish "${id}"`);
  return SERIES_ELEMENT[m.series] ?? colourElement(m.color);
}
