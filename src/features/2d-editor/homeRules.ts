import type { Grid } from "./airflow";
import {
  dividerCells,
  doorZones,
  reachableRooms,
  walkway,
  windowRooms,
  type Rooms,
} from "./analysis";
import { EPS, dist, nodeMap, projectOnSegment, solidSpans } from "./geometry";
import type { GoalPreset, Move } from "./goalPresets";
import {
  anchors,
  frontDoorCells,
  roomBoxes,
  type RoomDivider,
  type RoomTag,
  type RoomType,
} from "./roomTypes";
import type { Doc, EditorWall } from "./types";
import { fromFloor, toFloor } from "./walls3d";

/**
 * The rules every layout change must keep, so the home still works: shared
 * by the layout ideas, and by anything else that proposes walls. Each rule
 * that fails says why in plain words.
 */

/** A new room takes at most this share of the room it comes from. */
export const MAX_SHARE = 0.6;
/** And at most this share of it may be walkway. */
const MAX_WALKWAY = 0.1;
/** Never squeeze any room narrower than this, unless it already was. */
const MIN_PASSAGE_M = 1.2;
/** A new wall ends at least this far from a door or window, past its own half thickness: room for the frame, m. */
const OPENING_CLEAR_M = 0.05;

/** Rooms that are never divided or opened up: wet rooms, the store or shelter, and hallways. */
const LOCKED: RoomType[] = ["bathroom", "kitchen", "storage", "corridor"];
export const isLocked = (type: RoomType) => LOCKED.includes(type);

/**
 * Whether a wall may be taken out: the user's own panels, and the flat's
 * walls the plan marks non-structural (hackable). Structural walls, gable
 * ends and walls of unknown kind stay.
 */
export const canHack = (wall: EditorWall) =>
  wall.origin === "user" || wall.kind === "non-structural";

/** A proposed change to the plan, as the rules see it. */
export interface Proposal {
  doc: Doc;
  kind: Move;
  /** Whether it builds anything; marking a room with boundaries doesn't. */
  builds: boolean;
  /** The room it works on in the current plan; -1 for the whole plan. */
  room: number;
  /** For a room made along a boundary: where the room's tag goes. */
  tag: RoomTag | null;
  /** Set when checked: the new room's tag, cells, area and whether it has a window. */
  roomCells?: Uint8Array;
  roomArea?: number;
  roomLit?: boolean;
}

/** What the rules compare a proposal against: the current plan. */
export interface RuleContext {
  goal: GoalPreset;
  base: Doc;
  g0: Grid;
  r0: Rooms;
  narrowest: number;
  unreachable: number;
  /** Which of the current plan's rooms have a window. */
  lit: boolean[];
  /** Walkways and door swing zones in the current plan. */
  walk: Uint8Array;
  zones: Uint8Array;
  baseWalls: Set<string>;
  baseOpenings: Set<string>;
  m: (metres: number) => number;
}

export function ruleContext(
  base: Doc,
  g0: Grid,
  r0: Rooms,
  dividers: RoomDivider[],
  goal: GoalPreset,
  m: (metres: number) => number,
): RuleContext {
  const reach0 = reachableRooms(g0, base, r0);
  const zones = new Uint8Array(g0.n);
  for (const cells of doorZones(g0, base).values()) {
    for (const k of cells) zones[k] = 1;
  }
  return {
    goal,
    base,
    g0,
    r0,
    narrowest: Math.min(...roomBoxes(g0, r0).map((b) => b.shortM), Infinity),
    unreachable: r0.areaM2.reduce((sum, a, i) => sum + (reach0[i] ? 0 : a), 0),
    lit: windowRooms(g0, base, r0),
    walk: walkway(g0, r0, dividerCells(g0, base, dividers)),
    zones,
    baseWalls: new Set(base.walls.map((w) => w.id)),
    baseOpenings: new Set(base.openings.map((o) => o.id)),
    m,
  };
}

/** The cells under a wall's solid parts (not its doors and windows). */
export function wallCells(g: Grid, doc: Doc, wallId: string) {
  const wall = doc.walls.find((w) => w.id === wallId);
  const nodes = nodeMap(doc);
  const a = wall && nodes.get(wall.from);
  const b = wall && nodes.get(wall.to);
  const cells = new Set<number>();
  if (!wall || !a || !b || !doc.scale) return cells;
  const len = dist(a, b);
  const step = g.cell / 2 / doc.scale.metresPerUnit;
  for (const [s0, s1] of solidSpans(doc, wall, len)) {
    for (let t = s0; t <= s1; t += step) {
      const p = toFloor(doc, {
        x: a.x + ((b.x - a.x) * t) / len,
        y: a.y + ((b.y - a.y) * t) / len,
      });
      const k = p ? g.at(p.x, p.y) : -1;
      if (k >= 0) cells.add(k);
    }
  }
  return cells;
}

/**
 * The door or window a new wall would butt into: an end of the wall that
 * meets one of the current plan's walls within a door or window's width
 * (plus a little, so the frame is clear). Worked out on the current plan,
 * since adding the wall may split the wall it meets.
 */
export function landsOnOpening(
  base: Doc,
  doc: Doc,
  m: (metres: number) => number,
) {
  const before = new Set(base.walls.map((w) => w.id));
  const baseNodes = nodeMap(base);
  const nodes = nodeMap(doc);
  const hosts = base.walls.flatMap((w) => {
    const a = baseNodes.get(w.from);
    const b = baseNodes.get(w.to);
    const ops = base.openings.filter((o) => o.wallId === w.id);
    return a && b && ops.length ? [{ w, a, b, ops, len: dist(a, b) }] : [];
  });
  for (const wall of doc.walls) {
    if (before.has(wall.id)) continue;
    const clear = wall.thickness / 2 + m(OPENING_CLEAR_M);
    for (const id of [wall.from, wall.to]) {
      const p = nodes.get(id);
      if (!p) continue;
      for (const h of hosts) {
        const { t, distance } = projectOnSegment(p, h.a, h.b);
        if (distance > h.w.thickness / 2 + EPS) continue;
        const along = t * h.len;
        const hit = h.ops.find(
          (o) => along > o.offset - clear && along < o.offset + o.width + clear,
        );
        if (hit) return hit;
      }
    }
  }
  return null;
}

/**
 * Whether a proposal keeps the home working and the goal's rules; null when
 * it does, otherwise why not:
 * - no new wall butts into a door or window
 * - every room that could be walked to from the front door still can be,
 *   along a path wide enough to walk, and no room is squeezed narrow
 * - new walls keep out of walkways and the space doors need to open, and a
 *   new door has room to open
 * - no room that had a window loses it; a nursery or guest room gets one
 * - a new room comes out of its room in one piece, big and wide enough,
 *   away from the front door, no more than 60 % of the room, and mostly
 *   not walkway
 * It sets the new room's tag and floor on the proposal.
 */
export function checkLayout(
  c: Proposal,
  g: Grid,
  r: Rooms,
  ctx: RuleContext,
): string | null {
  const { goal, g0, r0 } = ctx;
  if (g.nx !== g0.nx || g.nz !== g0.nz) return "changes the plan’s size";

  if (c.builds) {
    const hit = landsOnOpening(ctx.base, c.doc, ctx.m);
    if (hit) return `would block a ${hit.type}`;
    const reach = reachableRooms(g, c.doc, r);
    const unreachable = r.areaM2.reduce(
      (sum, a, i) => sum + (reach[i] ? 0 : a),
      0,
    );
    if (unreachable > ctx.unreachable + 0.5) return "would cut a room off";
    const floor = Math.min(MIN_PASSAGE_M, ctx.narrowest);
    if (roomBoxes(g, r).some((b) => b.shortM < floor - 0.05)) {
      return "would leave a room too narrow";
    }
    for (const w of c.doc.walls) {
      if (w.origin !== "user" || ctx.baseWalls.has(w.id)) continue;
      for (const k of wallCells(g, c.doc, w.id)) {
        if (ctx.walk[k]) return "would block a walkway";
        if (ctx.zones[k]) return "would stop a door opening";
      }
    }
    const newDoors = c.doc.openings.filter(
      (o) => o.type === "door" && !ctx.baseOpenings.has(o.id),
    );
    if (newDoors.length) {
      const zones = doorZones(g, c.doc);
      for (const o of newDoors) {
        for (const k of zones.get(o.id) ?? []) {
          if (g.solid[k]) return "has no room for its door to open";
        }
      }
    }
  }

  // The new room.
  let pick = -1;
  if (c.kind === "split") {
    const cellM2 = g.cell * g.cell;
    const share = new Map<number, number>();
    for (let k = 0; k < g0.n; k++) {
      if (r0.id[k] !== c.room) continue;
      const id = r.id[k];
      if (id >= 0) share.set(id, (share.get(id) ?? 0) + cellM2);
    }
    const parts = [...share].filter(([, a]) => a >= 0.5).map(([id]) => id);
    if (parts.length !== 2) return "doesn’t make a room";
    if (parts.some((id) => r.areaM2[id] < goal.minNewRoomArea)) {
      return "would make a room too small";
    }
    const entrance = new Set(frontDoorCells(g, c.doc, r).map((k) => r.id[k]));
    const away = parts.filter((id) => !entrance.has(id));
    pick = (away.length ? away : parts).sort(
      (a, b) => r.areaM2[a] - r.areaM2[b],
    )[0];
    if (r.areaM2[pick] > MAX_SHARE * r0.areaM2[c.room]) {
      return "would take most of the room";
    }
    const at = anchors(g, r)[pick];
    const p = fromFloor(c.doc, { x: at.x, y: at.z });
    if (!p) return "doesn’t make a room";
    c.tag = {
      x: p.x,
      y: p.y,
      type: goal.newRoomType,
      visibility: goal.newRoomVisibility,
      name: goal.newRoomLabel,
    };
  } else if (c.kind === "close" && c.tag) {
    const p = toFloor(c.doc, c.tag);
    const k = p ? g.at(p.x, p.y) : -1;
    pick = k >= 0 ? r.id[k] : -1;
    if (pick < 0) return "doesn’t make a room";
  }

  if (pick >= 0) {
    const boxes = roomBoxes(g, r);
    if (boxes[pick].shortM < goal.minShortM) {
      return "would make a room too narrow";
    }
    let cells = 0;
    let walkway = 0;
    const mine = new Uint8Array(g.n);
    for (let k = 0; k < g.n; k++) {
      if (r.id[k] !== pick) continue;
      mine[k] = 1;
      cells++;
      if (ctx.walk[k]) walkway++;
    }
    if (c.kind === "split" && walkway > MAX_WALKWAY * cells) {
      return "would wall in a walkway";
    }
    c.roomCells = mine;
    c.roomArea = r.areaM2[pick];
  }

  // Daylight: rooms that had a window keep one; the new room needs one if
  // the goal says so.
  const lit = windowRooms(g, c.doc, r);
  if (goal.needsWindow && pick >= 0 && !lit[pick]) {
    return "would have no window";
  }
  if (pick >= 0) c.roomLit = lit[pick];
  const centres = anchors(g, r);
  for (let i = 0; i < r.count; i++) {
    if (i === pick || r.areaM2[i] < 3 || lit[i]) continue;
    const k = g0.at(centres[i].x, centres[i].z);
    const was = k >= 0 ? r0.id[k] : -1;
    if (was >= 0 && ctx.lit[was]) return "would leave a room without daylight";
  }
  return null;
}
