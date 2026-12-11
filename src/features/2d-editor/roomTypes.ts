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

export const VISIBILITY_LABEL: Record<Visibility, string> = {
  hidden: "Out of sight",
  private: "Out of sight",
  either: "Doesn’t matter",
  open: "In view of the living room",
  "in-full-view": "In view of the living room",
};

/**
 * The three choices people see: out of sight, doesn't matter, in view.
 * Plans saved with the in-between levels show as the nearest of these.
 */
export const VISIBILITY_CHOICES = ["hidden", "either", "in-full-view"] as const;
export const visibilityChoice = (v: Visibility) =>
  v === "hidden" || v === "private"
    ? "hidden"
    : v === "either"
      ? "either"
      : "in-full-view";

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
  /** Absent: the type's default. */
  visibility?: Visibility;
  /** What the user calls it, like "Nursery"; absent: by its type. */
  name?: string;
  /** Whether daylight and fresh air matter here; absent: the type's default. */
  wants?: Wants;
}

/** The room goals a user can switch on or off for a room. */
export interface Wants {
  daylight?: boolean;
  air?: boolean;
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

/** A divider runs straight across or down, like a wall: the cursor's longer axis wins. */
export const dividerEnd = (from: Vec, to: Vec): Vec =>
  Math.abs(to.x - from.x) >= Math.abs(to.y - from.y)
    ? { x: to.x, y: from.y }
    : { x: from.x, y: to.y };

type Axis = "x" | "y";
const other = (axis: Axis): Axis => (axis === "x" ? "y" : "x");
/** A divider's line: its two ends. */
type Line = { a: Vec; b: Vec };
/** The way a divider runs. */
export const runsAlong = (d: Line): Axis =>
  Math.abs(d.a.y - d.b.y) <= Math.abs(d.a.x - d.b.x) ? "x" : "y";
const same = (p: Vec, q: Vec) =>
  Math.abs(p.x - q.x) < 1e-6 && Math.abs(p.y - q.y) < 1e-6;

/**
 * Slide divider `i` sideways by `by`. Dividers crossing it at one of its
 * ends take that end along, so they stretch and stay straight.
 */
export function moveDivider<D extends Line>(
  list: D[],
  i: number,
  by: number,
): D[] {
  const d = list[i];
  const cross = other(runsAlong(d));
  const shift = (p: Vec): Vec => ({ ...p, [cross]: p[cross] + by });
  return list.map((e, j) => {
    if (j === i) return { ...e, a: shift(e.a), b: shift(e.b) };
    if (runsAlong(e) !== cross) return e;
    const on = (p: Vec) => same(p, d.a) || same(p, d.b);
    return {
      ...e,
      a: on(e.a) ? shift(e.a) : e.a,
      b: on(e.b) ? shift(e.b) : e.b,
    };
  });
}

/**
 * Move one end of divider `i` along its own line, as far as `to`. An end
 * shared with a crossing divider is a corner: that divider slides instead,
 * so the corner stays square.
 */
export function stretchDivider<D extends Line>(
  list: D[],
  i: number,
  end: "a" | "b",
  to: Vec,
): D[] {
  const d = list[i];
  const axis = runsAlong(d);
  const corner = list.findIndex(
    (e, j) =>
      j !== i &&
      runsAlong(e) !== axis &&
      (same(e.a, d[end]) || same(e.b, d[end])),
  );
  if (corner >= 0) return moveDivider(list, corner, to[axis] - d[end][axis]);
  return list.map((e, j) =>
    j === i ? { ...e, [end]: { ...d[end], [axis]: to[axis] } } : e,
  );
}

/**
 * A line from `from` meeting a divider's end `dot` a little off straight:
 * the dividers adjusted so it runs straight from one to the other. The
 * divider ending at `from` stretches to line up with `dot`; failing that,
 * the one ending at `dot` does. Null when neither can.
 */
export function closeGap<D extends Line>(
  list: D[],
  from: Vec,
  dot: Vec,
): { dividers: D[]; from: Vec; to: Vec } | null {
  const axis: Axis =
    Math.abs(dot.x - from.x) >= Math.abs(dot.y - from.y) ? "x" : "y";
  const cross = other(axis);
  /** The divider ending at `p` that runs across the new line, and which end. */
  const endingAt = (p: Vec) => {
    const i = list.findIndex(
      (e) => runsAlong(e) === cross && (same(e.a, p) || same(e.b, p)),
    );
    if (i < 0) return null;
    const end: "a" | "b" = same(list[i].a, p) ? "a" : "b";
    return { i, end };
  };
  const prev = endingAt(from);
  if (prev) {
    const start = { ...from, [cross]: dot[cross] };
    return {
      dividers: stretchDivider(list, prev.i, prev.end, start),
      from: start,
      to: dot,
    };
  }
  const met = endingAt(dot);
  if (met) {
    const end = { ...dot, [cross]: from[cross] };
    return {
      dividers: stretchDivider(list, met.i, met.end, end),
      from,
      to: end,
    };
  }
  return null;
}

/** A room as the analysis sees it: what it's for, and what's wanted of it. */
export interface RoomInfo {
  room: number;
  type: RoomType;
  /** "Bedroom 2"; numbered only when there's more than one of a type. */
  name: string;
  visibility: Visibility;
  /** What the user switched on or off for this room. */
  wants: Wants;
  /** Other rooms the plan prints inside this one, like a kitchen in an open living room. */
  alsoMarked?: string[];
  /** Whether the plan prints several rooms here: walls or doors are probably missing. */
  planMerged: boolean;
  /** Whether the user set the type or visibility, rather than it being guessed. */
  tagged: boolean;
  /** Whether its type and name come from a label printed on the plan. */
  fromPlan: boolean;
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
 * otherwise guessed.
 */
/**
 * What a word printed on the plan says a room is, and what to call it:
 * "MASTER BEDROOM" is the master bedroom, "BEDROOM 3" bedroom 3, "BATH / WC"
 * a bathroom. A note like "SUGGESTED STUDY" isn't a room of its own.
 */
export function labelRoom(
  text: string,
): { type: RoomType; name: string } | null {
  const t = text.toUpperCase();
  if (/SUGGEST|PROPOSED|OPTION/.test(t)) return null;
  if (/BED/.test(t)) {
    if (/MASTER|MAIN/.test(t))
      return { type: "bedroom", name: "Master bedroom" };
    const n = /(\d+)/.exec(t)?.[1];
    return { type: "bedroom", name: n ? `Bedroom ${n}` : "Bedroom" };
  }
  if (/STUDY/.test(t)) return { type: "study", name: "Study" };
  if (/LIVING|DINING/.test(t))
    return { type: "living", name: "Living / dining" };
  if (/KITCHEN/.test(t)) return { type: "kitchen", name: "Kitchen" };
  if (/BATH|\bWC\b|TOILET/.test(t)) return { type: "bathroom", name: "Bath" };
  if (/SHELTER/.test(t)) return { type: "storage", name: "Household shelter" };
  if (/STORE/.test(t)) return { type: "storage", name: "Store" };
  if (/YARD/.test(t)) return { type: "storage", name: "Service yard" };
  if (/LEDGE/.test(t)) return { type: "storage", name: "Air-con ledge" };
  if (/BALCONY/.test(t)) return { type: "storage", name: "Balcony" };
  if (/FOYER/.test(t)) return { type: "corridor", name: "Foyer" };
  return null;
}

/**
 * What the plan's printed labels say about each room. One kind of room
 * names it. An open living room with a kitchen label in it is the living
 * room, noting the kitchen. Three or more kinds in one space mean walls or
 * doors the reader missed: it isn't named, and the labels are noted. A
 * label sitting on a wall or a line counts for the nearest open floor
 * within half a metre.
 */
function labelledRooms(g: Grid, doc: Doc, r: Rooms) {
  const found = new Map<number, { type: RoomType; name: string }[]>();
  const reach = Math.round(0.5 / g.cell);
  for (const label of doc.labels ?? []) {
    const room = labelRoom(label.text);
    if (!room) continue;
    const p = toFloor(doc, label);
    const k0 = p ? g.at(p.x, p.y) : -1;
    if (k0 < 0) continue;
    const i0 = k0 % g.nx;
    const j0 = (k0 - i0) / g.nx;
    let at = -1;
    for (let d = 0; d <= reach && at < 0; d++) {
      for (let dj = -d; dj <= d && at < 0; dj++) {
        for (let di = -d; di <= d && at < 0; di++) {
          const i = i0 + di;
          const j = j0 + dj;
          if (i < 0 || j < 0 || i >= g.nx || j >= g.nz) continue;
          const id = r.id[j * g.nx + i];
          if (id >= 0) at = id;
        }
      }
    }
    if (at < 0) continue;
    const list = found.get(at) ?? [];
    if (!list.some((x) => x.name === room.name)) list.push(room);
    found.set(at, list);
  }
  const named = new Map<
    number,
    { type: RoomType; name: string; also: string[]; merged: boolean }
  >();
  for (const [room, list] of found) {
    const kinds = new Set(list.map((x) => x.type));
    const living = list.find((x) => x.type === "living");
    if (kinds.size === 1) {
      named.set(room, { ...list[0], also: [], merged: false });
    } else if (kinds.size === 2 && living) {
      const also = list.filter((x) => x.type !== "living").map((x) => x.name);
      named.set(room, { ...living, also, merged: false });
    } else {
      named.set(room, {
        ...list[0],
        also: list.map((x) => x.name),
        merged: true,
      });
    }
  }
  return named;
}

export function describeRooms(
  g: Grid,
  doc: Doc,
  r: Rooms,
  tags: RoomTag[],
): RoomInfo[] {
  const guessed = guessTypes(g, doc, r);
  const where = tagRooms(g, doc, r, tags);
  const printed = labelledRooms(g, doc, r);
  const centres = anchors(g, r);
  const infos = guessed.map((guess, room) => {
    const tag = tags[where.indexOf(room)] as RoomTag | undefined;
    const printedHere = printed.get(room);
    const label = printedHere && !printedHere.merged ? printedHere : undefined;
    // The user's say first, then what the plan prints, then our guess.
    const type = tag?.type ?? label?.type ?? guess;
    return {
      room,
      type,
      // A room is called by its type, which is what the analysis goes by; only
      // an "other" room is the user's to name.
      name:
        type !== "other"
          ? ROOM_LABEL[type]
          : (tag?.name ??
            (label?.type === type ? label.name : ROOM_LABEL[type])),
      visibility: tag?.visibility ?? DEFAULT_VISIBILITY[type],
      wants: tag?.wants ?? {},
      tagged: !!tag,
      fromPlan: !tag && !!label,
      alsoMarked: printedHere?.also.length ? printedHere.also : undefined,
      planMerged: !!printedHere?.merged,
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
          !i.tagged &&
          !i.fromPlan &&
          !["bathroom", "storage", "corridor"].includes(i.type),
      )
      .sort((a, b) => r.areaM2[b.room] - r.areaM2[a.room])[0];
    if (spare) {
      spare.type = "living";
      spare.name = ROOM_LABEL.living;
      spare.visibility = DEFAULT_VISIBILITY.living;
    }
  }
  // Number rooms that share a name, largest first.
  for (const name of new Set(infos.map((i) => i.name))) {
    const same = infos
      .filter((i) => i.name === name)
      .sort((a, b) => r.areaM2[b.room] - r.areaM2[a.room]);
    if (same.length > 1) same.forEach((i, n) => (i.name += ` ${n + 1}`));
  }
  return infos;
}

export type RoomChange = Partial<
  Pick<RoomTag, "type" | "visibility" | "wants" | "name">
>;

/**
 * Set a room's type, visibility, wishes or name, adding a tag at `at`
 * (drawing units) if none falls in it yet. Only an "other" room has a name
 * of its own: any other type is called by it, so a room once called
 * "Nursery" made a study is called Study. An empty name goes back to the
 * type's.
 */
export function retag(
  g: Grid,
  doc: Doc,
  r: Rooms,
  tags: RoomTag[],
  room: number,
  at: Vec,
  change: RoomChange,
  current: RoomInfo,
): RoomTag[] {
  const i = tagRooms(g, doc, r, tags).indexOf(room);
  const next: RoomTag =
    i >= 0
      ? { ...tags[i], ...change }
      : { x: at.x, y: at.y, type: current.type, ...change };
  if ("name" in change) {
    const name = change.name?.trim().slice(0, 40);
    if (name && name !== ROOM_LABEL[next.type]) next.name = name;
    else delete next.name;
  } else if (change.type) delete next.name;
  // Only an "other" room keeps a name of its own.
  if (next.type !== "other") delete next.name;
  return i >= 0 ? tags.map((t, n) => (n === i ? next : t)) : [...tags, next];
}

/** Forget what the user said about a room: back to what we guessed. */
export function untag(
  g: Grid,
  doc: Doc,
  r: Rooms,
  tags: RoomTag[],
  room: number,
): RoomTag[] {
  const where = tagRooms(g, doc, r, tags);
  return tags.filter((_, n) => where[n] !== room);
}
