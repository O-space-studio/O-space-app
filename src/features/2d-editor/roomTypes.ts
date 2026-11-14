import type { Grid } from "./airflow";
import type { Rooms } from "./analysis";
import type { Vec } from "./geometry";
import type { Doc } from "./types";
import { toFloor } from "./walls3d";

/**
 * What each room is for, and how visible the user wants it from the living
 * area. Rooms are found afresh from the walls every time, so their numbers
 * change; what the user says about a room is kept as a tag at a point on the
 * plan instead, and applies to whichever room that point falls in.
 */

export const ROOM_TYPES = [
  "living",
  "bedroom",
  "study",
  "kitchen",
  "bathroom",
  "storage",
  "corridor",
  "other",
] as const;
export type RoomType = (typeof ROOM_TYPES)[number];

export const ROOM_LABEL: Record<RoomType, string> = {
  living: "Living",
  bedroom: "Bedroom",
  study: "Study",
  kitchen: "Kitchen",
  bathroom: "Bathroom",
  storage: "Store",
  corridor: "Hallway",
  other: "Room",
};

/** How visible a room should be from the living area, hidden to in full view. */
export const VISIBILITY = {
  hidden: 0,
  private: 0.25,
  either: 0.5,
  open: 0.75,
  "in-full-view": 1,
} as const;
export type Visibility = keyof typeof VISIBILITY;
export const VISIBILITY_LEVELS = Object.keys(VISIBILITY) as Visibility[];

export const VISIBILITY_LABEL: Record<Visibility, string> = {
  hidden: "Fully private",
  private: "Mostly private",
  either: "Doesn’t matter",
  open: "Mostly open",
  "in-full-view": "Open to the living room",
};

export const DEFAULT_VISIBILITY: Record<RoomType, Visibility> = {
  living: "in-full-view",
  bedroom: "private",
  study: "either",
  kitchen: "open",
  bathroom: "hidden",
  storage: "hidden",
  corridor: "either",
  other: "either",
};

/**
 * How much each part of the score matters for each kind of room, 0–1:
 * matching its visibility target, seeing across the home, moving air, and
 * cool floor. A living room is about the view; a bedroom about not being seen.
 */
export const NEEDS: Record<
  RoomType,
  { visibility: number; reach: number; breeze: number; cool: number }
> = {
  living: { visibility: 0, reach: 1, breeze: 0.6, cool: 0.6 },
  bedroom: { visibility: 1, reach: 0.2, breeze: 0.6, cool: 1 },
  study: { visibility: 1, reach: 0.3, breeze: 0.5, cool: 0.6 },
  kitchen: { visibility: 0.5, reach: 0.4, breeze: 1, cool: 0.3 },
  bathroom: { visibility: 1, reach: 0, breeze: 0.8, cool: 0 },
  // A store or shelter isn't lived in; a hallway is for passing through.
  storage: { visibility: 0, reach: 0, breeze: 0, cool: 0 },
  corridor: { visibility: 0, reach: 0.2, breeze: 0.3, cool: 0 },
  other: { visibility: 0.5, reach: 0.5, breeze: 0.5, cool: 0.5 },
};

/** What the user said about the room under a point (drawing units). */
export interface RoomTag {
  x: number;
  y: number;
  type: RoomType;
  /** Absent: the type's default, nudged by the preset. */
  visibility?: Visibility;
}

/**
 * A line splitting a room for the analysis only, in drawing units: not a
 * wall, so sight and air pass, and it never counts as a panel.
 */
export interface RoomDivider {
  id: string;
  a: Vec;
  b: Vec;
}

/** How much each concern counts across the whole home, 0–1, and the preset they came from. */
export interface Priorities {
  preset: PresetId;
  visibility: number;
  breeze: number;
  cool: number;
}

export const PRESET_IDS = ["open", "balanced", "private", "breezy"] as const;
export type PresetId = (typeof PRESET_IDS)[number];

export const PRESETS: Record<
  PresetId,
  {
    label: string;
    /** What picking it does, in a sentence. */
    note: string;
    priorities: Priorities;
    shift: -1 | 0 | 1;
  }
> = {
  open: {
    label: "Love hosting",
    note: "Rooms you haven’t set are now a bit more open to the living room.",
    priorities: { preset: "open", visibility: 0.8, breeze: 0.5, cool: 0.3 },
    shift: 1,
  },
  balanced: {
    label: "Balanced",
    note: "Each room gets the usual amount of privacy for what it’s used for.",
    priorities: { preset: "balanced", visibility: 0.6, breeze: 0.5, cool: 0.4 },
    shift: 0,
  },
  private: {
    label: "Need quiet",
    note: "Rooms you haven’t set are now a bit more private.",
    priorities: { preset: "private", visibility: 0.8, breeze: 0.4, cool: 0.3 },
    shift: -1,
  },
  breezy: {
    label: "Keep it breezy",
    note: "Fresh air and staying cool now count for more.",
    priorities: { preset: "breezy", visibility: 0.4, breeze: 1, cool: 0.8 },
    shift: 0,
  },
};
export const DEFAULT_PRIORITIES = PRESETS.balanced.priorities;

/** A visibility level moved `by` steps, kept in range. */
function nudge(v: Visibility, by: number): Visibility {
  const i = VISIBILITY_LEVELS.indexOf(v) + by;
  return VISIBILITY_LEVELS[
    Math.min(VISIBILITY_LEVELS.length - 1, Math.max(0, i))
  ];
}

/** A room as the analysis sees it: what it's for, and what's wanted of it. */
export interface RoomInfo {
  room: number;
  type: RoomType;
  /** "Bedroom 2"; numbered only when there's more than one of a type. */
  name: string;
  visibility: Visibility;
  /** Whether the user set the type or visibility, rather than it being guessed. */
  tagged: boolean;
  /** A cell in the room near its middle, as a 3D floor point. */
  anchor: { x: number; z: number };
}

/** The centre of cell `k`, as a 3D floor point. */
export const cellCentre = (g: Grid, k: number) => {
  const i = k % g.nx;
  const j = (k - i) / g.nx;
  return { x: g.minX + (i + 0.5) * g.cell, z: g.minZ + (j + 0.5) * g.cell };
};

/** For each room, the cell nearest its centroid, so it's inside even when the room is L-shaped. */
export function anchors(g: Grid, r: Rooms) {
  const sum = Array.from({ length: r.count }, () => ({ x: 0, z: 0, n: 0 }));
  for (let k = 0; k < g.n; k++) {
    const room = r.id[k];
    if (room < 0) continue;
    const c = cellCentre(g, k);
    sum[room].x += c.x;
    sum[room].z += c.z;
    sum[room].n++;
  }
  const best = sum.map(() => ({ k: -1, d: Infinity }));
  for (let k = 0; k < g.n; k++) {
    const room = r.id[k];
    if (room < 0) continue;
    const c = cellCentre(g, k);
    const s = sum[room];
    const d = (c.x - s.x / s.n) ** 2 + (c.z - s.z / s.n) ** 2;
    if (d < best[room].d) best[room] = { k, d };
  }
  return best.map((b) => cellCentre(g, b.k));
}

/**
 * The front door: a door whose gap opens onto the outdoors. Returns the
 * indoor cells just inside it (one per front door), or none.
 */
export function frontDoorCells(g: Grid, doc: Doc, r: Rooms) {
  const doors = new Set(
    doc.openings.filter((o) => o.type === "door").map((o) => o.id),
  );
  const outside = new Set<number>();
  const inside = new Map<number, number>();
  for (let k = 0; k < g.n; k++) {
    const gate = g.gate[k];
    if (gate < 0 || !doors.has(g.gates[gate])) continue;
    for (let e = k * 4; e < k * 4 + 4; e++) {
      const m = g.nb[e];
      if (m < 0) continue;
      if (g.out[m] >= 0) outside.add(gate);
      else if (r.id[m] >= 0 && !inside.has(gate)) inside.set(gate, m);
    }
  }
  return [...outside].flatMap((gate) =>
    inside.has(gate) ? [inside.get(gate)!] : [],
  );
}

/** How many doors and windows each room touches. */
function openingsPerRoom(g: Grid, doc: Doc, r: Rooms) {
  const type = new Map(doc.openings.map((o) => [o.id, o.type]));
  const seen = Array.from({ length: r.count }, () => ({
    doors: new Set<number>(),
    windows: new Set<number>(),
  }));
  for (let k = 0; k < g.n; k++) {
    const gate = g.gate[k];
    if (gate < 0) continue;
    for (let e = k * 4; e < k * 4 + 4; e++) {
      const room = g.nb[e] >= 0 ? r.id[g.nb[e]] : -1;
      if (room < 0) continue;
      const kind = type.get(g.gates[gate]);
      (kind === "door" ? seen[room].doors : seen[room].windows).add(gate);
    }
  }
  return seen.map((s) => ({ doors: s.doors.size, windows: s.windows.size }));
}

/** Each room's bounding box in metres: its short side and how long it is for its width. */
export function roomBoxes(g: Grid, r: Rooms) {
  const box = Array.from({ length: r.count }, () => ({
    i0: Infinity,
    i1: -Infinity,
    j0: Infinity,
    j1: -Infinity,
  }));
  for (let k = 0; k < g.n; k++) {
    const room = r.id[k];
    if (room < 0) continue;
    const i = k % g.nx;
    const j = (k - i) / g.nx;
    const b = box[room];
    b.i0 = Math.min(b.i0, i);
    b.i1 = Math.max(b.i1, i);
    b.j0 = Math.min(b.j0, j);
    b.j1 = Math.max(b.j1, j);
  }
  return box.map((b) => {
    const w = (b.i1 - b.i0 + 1) * g.cell;
    const h = (b.j1 - b.j0 + 1) * g.cell;
    return {
      shortM: Math.min(w, h),
      aspect: Math.max(w, h) / Math.max(g.cell, Math.min(w, h)),
    };
  });
}

/** Narrower than this, or longer than `HALLWAY_ASPECT` times its width, with two ways in: a hallway. */
const HALLWAY_WIDTH_M = 1.5;
const HALLWAY_ASPECT = 3;

/**
 * A first guess at each room's type from its size, shape and openings:
 * - the room with the front door (or else the largest) is the living room
 * - a narrow or long room with two or more doors is a hallway
 * - a small room with no door or window is a store (like a household shelter)
 * - a small room with a door or window is a bathroom
 * - a mid-sized room with one door and a window is a bedroom
 * Kitchens and studies can't be told from a plan; the user tags them.
 */
export function guessTypes(g: Grid, doc: Doc, r: Rooms): RoomType[] {
  const types: RoomType[] = r.areaM2.map(() => "other");
  if (!r.count) return types;
  const front = frontDoorCells(g, doc, r).map((k) => r.id[k]);
  const byArea = (a: number, b: number) => r.areaM2[b] - r.areaM2[a];
  const living = (front.length ? front : r.areaM2.map((_, i) => i)).sort(
    byArea,
  )[0];
  types[living] = "living";
  const counts = openingsPerRoom(g, doc, r);
  const boxes = roomBoxes(g, r);
  for (let i = 0; i < r.count; i++) {
    if (i === living) continue;
    const { doors, windows } = counts[i];
    const area = r.areaM2[i];
    const { shortM, aspect } = boxes[i];
    if (doors >= 2 && (shortM < HALLWAY_WIDTH_M || aspect > HALLWAY_ASPECT)) {
      types[i] = "corridor";
    } else if (area < 4.5) {
      types[i] = doors === 0 && windows === 0 ? "storage" : "bathroom";
    } else if (area >= 7 && area <= 16 && doors <= 1 && windows >= 1) {
      types[i] = "bedroom";
    }
  }
  return types;
}

/** Which room each tag falls in, or -1. */
export function tagRooms(g: Grid, doc: Doc, r: Rooms, tags: RoomTag[]) {
  return tags.map((t) => {
    const p = toFloor(doc, t);
    const k = p ? g.at(p.x, p.y) : -1;
    return k >= 0 ? r.id[k] : -1;
  });
}

/**
 * Every room's type, name and visibility target: from the user's tag when
 * one falls in the room (the first, if walls were removed and two now do),
 * otherwise guessed. The preset nudges the default visibility of rooms the
 * user hasn't set, never ones they have.
 */
export function describeRooms(
  g: Grid,
  doc: Doc,
  r: Rooms,
  tags: RoomTag[],
  preset: PresetId = "balanced",
): RoomInfo[] {
  const guessed = guessTypes(g, doc, r);
  const where = tagRooms(g, doc, r, tags);
  const centres = anchors(g, r);
  const shift = PRESETS[preset].shift;
  const infos = guessed.map((guess, room) => {
    const tag = tags[where.indexOf(room)] as RoomTag | undefined;
    const type = tag?.type ?? guess;
    const visibility =
      tag?.visibility ??
      (type === "living"
        ? DEFAULT_VISIBILITY.living
        : nudge(DEFAULT_VISIBILITY[type], shift));
    return {
      room,
      type,
      name: ROOM_LABEL[type],
      visibility,
      tagged: !!tag,
      anchor: centres[room],
    };
  });
  // There's always somewhere people gather: if the user tagged the room by
  // the front door as something else, the largest room they haven't tagged
  // (and that isn't a bathroom, store or hallway) is the living room.
  if (!infos.some((i) => i.type === "living")) {
    const spare = infos
      .filter(
        (i) =>
          !i.tagged && !["bathroom", "storage", "corridor"].includes(i.type),
      )
      .sort((a, b) => r.areaM2[b.room] - r.areaM2[a.room])[0];
    if (spare) {
      spare.type = "living";
      spare.name = ROOM_LABEL.living;
      spare.visibility = DEFAULT_VISIBILITY.living;
    }
  }
  // Number rooms that share a type, largest first.
  for (const type of ROOM_TYPES) {
    const same = infos
      .filter((i) => i.type === type)
      .sort((a, b) => r.areaM2[b.room] - r.areaM2[a.room]);
    if (same.length > 1) same.forEach((i, n) => (i.name += ` ${n + 1}`));
  }
  return infos;
}

/** Set a room's type or visibility, adding a tag at `at` (drawing units) if none falls in it yet. */
export function retag(
  g: Grid,
  doc: Doc,
  r: Rooms,
  tags: RoomTag[],
  room: number,
  at: Vec,
  change: Partial<Pick<RoomTag, "type" | "visibility">>,
  current: RoomInfo,
): RoomTag[] {
  const i = tagRooms(g, doc, r, tags).indexOf(room);
  if (i >= 0) {
    return tags.map((t, n) => (n === i ? { ...t, ...change } : t));
  }
  return [...tags, { x: at.x, y: at.y, type: current.type, ...change }];
}
