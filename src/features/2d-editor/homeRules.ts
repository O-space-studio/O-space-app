import type { Grid } from "./airflow";
import {
  doorZones,
  windowApproaches,
  windowRooms,
  type Rooms,
} from "./analysis";
import {
  circulation,
  keepClear,
  walkDistance,
  type Circulation,
} from "./circulation";
import {
  EPS,
  dist,
  nodeMap,
  projectOnSegment,
  solidSpans,
  type Vec,
} from "./geometry";
import type { GoalPreset, Move } from "./goalPresets";
import {
  anchors,
  frontDoorCells,
  roomBoxes,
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
/** Never squeeze any room narrower than this, unless it already was. */
const MIN_PASSAGE_M = 1.2;
/** A new wall keeps at least this far from a door, past its own half thickness: room for the frame and to reach the handle, m. */
const OPENING_CLEAR_M = 0.3;
/** And this far from a window's glass: a partition can butt up to a window frame, m. */
const WINDOW_CLEAR_M = 0.05;
/** Two windows this close end to end on one wall have a mullion between them, where a partition can meet the wall, m. */
const MULLION_GAP_M = 0.2;
/** A change may make the walk from the front door to any door or room at most this much longer, m. */
const MAX_DETOUR_M = 2;
/** What's left of a room after a sized space is taken from it is at least this big, m². */
const MIN_LEFT_M2 = 4;
/** A new room fills at least this share of the box around it: no odd shapes. */
const MIN_FILL = 0.75;
/** A new room's floor may differ from what its walls were meant to enclose by this share. */
const AREA_SLACK = 0.25;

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
  /** The new walls or room boundaries, drawing units. */
  lines?: [Vec, Vec][];
  /** The floor the new walls are meant to enclose, m². */
  expectArea?: number;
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
  /** Which of the current plan's rooms have a window. */
  lit: boolean[];
  /** How people walk through the current plan. */
  circ: Circulation;
  /** The floor to keep clear while changing each room, worked out once per room. */
  clear: Map<number, { routes: Uint8Array; doors: Uint8Array }>;
  /**
   * The floor right in front of every window, where no new wall may run
   * alongside the glass: windows on east–west walls (`x`) and on
   * north–south walls (`y`). A wall meeting the window wall square on may
   * cross it.
   */
  windows: { x: Uint8Array; y: Uint8Array };
  baseWalls: Set<string>;
  baseOpenings: Set<string>;
  m: (metres: number) => number;
}

export function ruleContext(
  base: Doc,
  g0: Grid,
  r0: Rooms,
  goal: GoalPreset,
  m: (metres: number) => number,
): RuleContext {
  return {
    goal,
    base,
    g0,
    r0,
    narrowest: Math.min(...roomBoxes(g0, r0).map((b) => b.shortM), Infinity),
    lit: windowRooms(g0, base, r0),
    circ: circulation(g0, base, r0),
    clear: new Map(),
    windows: (() => {
      const x = new Uint8Array(g0.n);
      const y = new Uint8Array(g0.n);
      const nodes = nodeMap(base);
      for (const [id, cells] of windowApproaches(g0, base)) {
        const o = base.openings.find((op) => op.id === id);
        const w = o && base.walls.find((wall) => wall.id === o.wallId);
        const a = w && nodes.get(w.from);
        const b = w && nodes.get(w.to);
        if (!a || !b) continue;
        const mask = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? x : y;
        for (const k of cells) mask[k] = 1;
      }
      return { x, y };
    })(),
    baseWalls: new Set(base.walls.map((w) => w.id)),
    baseOpenings: new Set(base.openings.map((o) => o.id)),
    m,
  };
}

/** The floor to keep clear while changing `room`, worked out once per room. */
export function clearFor(ctx: RuleContext, room: number) {
  let hit = ctx.clear.get(room);
  if (!hit) {
    const routes = keepClear(ctx.g0, ctx.circ, room >= 0 ? room : null);
    const doors = new Uint8Array(ctx.g0.n);
    for (const cells of ctx.circ.approaches.values()) {
      for (const k of cells) doors[k] = 1;
    }
    hit = { routes, doors };
    ctx.clear.set(room, hit);
  }
  return hit;
}

/** Why a new wall, door or gap along a to b can't go there, if it can't. */
function crosses(
  ctx: RuleContext,
  a: Vec,
  b: Vec,
  keep: { routes: Uint8Array; doors: Uint8Array },
) {
  const len = dist(a, b);
  const step = ctx.m(ctx.g0.cell / 2);
  const glass = alongside(ctx, a, b);
  for (let t = 0; t <= len; t += step) {
    const p = toFloor(ctx.base, {
      x: a.x + ((b.x - a.x) * t) / len,
      y: a.y + ((b.y - a.y) * t) / len,
    });
    const k = p ? ctx.g0.at(p.x, p.y) : -1;
    if (k < 0) continue;
    if (keep.doors[k]) return "would stand in front of a door";
    if (keep.routes[k]) return "would block the way through";
    if (glass[k]) return "would run along a window";
  }
  return null;
}

/** The window strips a wall from a to b would run alongside (not meet square on). */
function alongside(ctx: RuleContext, a: Vec, b: Vec) {
  return Math.abs(b.x - a.x) >= Math.abs(b.y - a.y)
    ? ctx.windows.x
    : ctx.windows.y;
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
 * The door or window a new wall comes too close to: any part of it within
 * 0.3 m of a door, or 5 cm of a window's glass (past its own half
 * thickness), except where it meets the wall at a mullion between two
 * windows.
 * That catches a wall ending beside a door or window, one running across in
 * front of it, and one ending on a wall's face rather than its middle.
 * Worked out on the current plan, since adding the wall may split the wall
 * it meets; the pieces of a wall it split aren't new.
 */
export function nearOpening(
  base: Doc,
  doc: Doc,
  m: (metres: number) => number,
) {
  const before = new Set(base.walls.map((w) => w.id));
  const baseNodes = nodeMap(base);
  const nodes = nodeMap(doc);
  const baseLines = base.walls.flatMap((w) => {
    const a = baseNodes.get(w.from);
    const b = baseNodes.get(w.to);
    return a && b ? [{ a, b }] : [];
  });
  // Each opening as a stretch of its wall's middle line.
  const openings = base.openings.flatMap((o) => {
    const w = base.walls.find((x) => x.id === o.wallId);
    const a = w && baseNodes.get(w.from);
    const b = w && baseNodes.get(w.to);
    if (!a || !b) return [];
    const len = dist(a, b);
    if (len < EPS) return [];
    const at = (s: number): Vec => ({
      x: a.x + ((b.x - a.x) * s) / len,
      y: a.y + ((b.y - a.y) * s) / len,
    });
    return [{ o, p: at(o.offset), q: at(o.offset + o.width) }];
  });
  // Where two windows meet end to end on one wall: the mullion between them.
  const mullions = openings.flatMap((x) =>
    x.o.type !== "window"
      ? []
      : openings
          .filter(
            (y) =>
              y !== x &&
              y.o.type === "window" &&
              y.o.wallId === x.o.wallId &&
              Math.abs(y.o.offset - (x.o.offset + x.o.width)) <=
                m(MULLION_GAP_M),
          )
          .map((y) => ({
            at: { x: (x.q.x + y.p.x) / 2, y: (x.q.y + y.p.y) / 2 },
            panes: [x.o, y.o],
          })),
  );
  for (const wall of doc.walls) {
    if (before.has(wall.id)) continue;
    const p = nodes.get(wall.from);
    const q = nodes.get(wall.to);
    if (!p || !q) continue;
    // A piece of a wall the new one split runs along that wall.
    const piece = baseLines.some(
      (l) =>
        projectOnSegment(p, l.a, l.b).distance < EPS &&
        projectOnSegment(q, l.a, l.b).distance < EPS,
    );
    if (piece) continue;
    // A wall ending on a mullion may touch the two windows either side.
    const atMullion = new Set(
      mullions
        .filter((mu) =>
          [p, q].some((e) => dist(e, mu.at) <= wall.thickness / 2 + m(0.1)),
        )
        .flatMap((mu) => mu.panes),
    );
    for (const op of openings) {
      if (atMullion.has(op.o)) continue;
      const clear =
        wall.thickness / 2 +
        m(op.o.type === "window" ? WINDOW_CLEAR_M : OPENING_CLEAR_M);
      if (segmentDistance(p, q, op.p, op.q) < clear) return op.o;
    }
  }
  return null;
}

/** The shortest distance between segments a–b and c–d: 0 when they cross. */
function segmentDistance(a: Vec, b: Vec, c: Vec, d: Vec) {
  const cross = (o: Vec, p: Vec, q: Vec) =>
    (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  if (d1 * d2 < 0 && d3 * d4 < 0) return 0;
  return Math.min(
    projectOnSegment(a, c, d).distance,
    projectOnSegment(b, c, d).distance,
    projectOnSegment(c, a, b).distance,
    projectOnSegment(d, a, b).distance,
  );
}

/**
 * Whether a proposal keeps the home working and the goal's rules; null when
 * it does, otherwise why not:
 * - no new wall comes within 0.3 m of a door or window, or stands in front
 *   of a window
 * - no new wall, door or gap stands on a walking route or in front of a
 *   door; every door and room is still reached, without a walk more than
 *   2 m longer; no room is squeezed narrow; a new door has room to open
 * - no room that had a window loses it; a nursery or guest room gets one
 * - new walls stay inside the room they divide
 * - a new room comes out of its room in one piece, big and wide enough,
 *   a plain shape that fills most of the box around it, the size its walls
 *   were meant to enclose, away from the front door, no more than 60 % of
 *   the room, and nobody walks through it to reach somewhere else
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
  const keep = clearFor(ctx, c.room);

  if (c.builds) {
    const hit = nearOpening(ctx.base, c.doc, ctx.m);
    if (hit) return `would be too close to a ${hit.type}`;
    // No new wall, door or gap where people walk or step up to a door.
    for (const [a, b] of c.lines ?? []) {
      const why = crosses(ctx, a, b, keep);
      if (why) return why;
    }
    const nodes = nodeMap(c.doc);
    for (const w of c.doc.walls) {
      if (w.origin !== "user" || ctx.baseWalls.has(w.id)) continue;
      const a = nodes.get(w.from);
      const b = nodes.get(w.to);
      const glass = a && b ? alongside(ctx, a, b) : null;
      for (const k of wallCells(g, c.doc, w.id)) {
        if (keep.doors[k]) return "would stand in front of a door";
        if (keep.routes[k]) return "would block the way through";
        if (glass?.[k]) return "would run along a window";
      }
    }
    // Every door and room is still reached, without a long way round.
    const { dist: after } = walkDistance(g, c.doc, r);
    const before = ctx.circ.dist;
    for (const k of ctx.circ.goals) {
      if (!Number.isFinite(after[k])) return "would cut a room off";
      if (after[k] > before[k] + MAX_DETOUR_M) {
        return "would make a long way round";
      }
    }
    const floor = Math.min(MIN_PASSAGE_M, ctx.narrowest);
    if (roomBoxes(g, r).some((b) => b.shortM < floor - 0.05)) {
      return "would leave a room too narrow";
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

  // New walls stay inside the room they divide, never running on through a
  // doorway into the next room.
  if (c.kind === "split" && c.lines) {
    const skip = ctx.m(0.25);
    const step = ctx.m(g0.cell / 2);
    for (const [a, b] of c.lines) {
      const len = dist(a, b);
      for (let t = skip; t <= len - skip; t += step) {
        const p = toFloor(ctx.base, {
          x: a.x + ((b.x - a.x) * t) / len,
          y: a.y + ((b.y - a.y) * t) / len,
        });
        const k = p ? g0.at(p.x, p.y) : -1;
        if (k >= 0 && r0.id[k] >= 0 && r0.id[k] !== c.room) {
          return "would run through another room";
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
    // What's left of the room only has to be usable for a space the user
    // sized; for other goals both parts must be big enough for it.
    const least = goal.space
      ? Math.min(goal.minNewRoomArea, MIN_LEFT_M2)
      : goal.minNewRoomArea;
    if (parts.some((id) => r.areaM2[id] < least)) {
      return "would make a room too small";
    }
    const entrance = new Set(frontDoorCells(g, c.doc, r).map((k) => r.id[k]));
    // The new room: away from the front door; for a sized space, the part
    // that is that size; otherwise the smaller part.
    const sized = goal.space
      ? parts.filter(
          (id) =>
            r.areaM2[id] >= 0.9 * goal.minNewRoomArea &&
            r.areaM2[id] <= 1.15 * (goal.maxNewRoomArea ?? Infinity),
        )
      : parts;
    if (!sized.length) return `would not be a size ${goal.space?.size}`;
    const away = sized.filter((id) => !entrance.has(id));
    pick = (away.length ? away : sized).sort(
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
    // A space the user sized: S, M or L, with a little give either way.
    const { space, minNewRoomArea: lo, maxNewRoomArea: hi } = goal;
    if (space && r.areaM2[pick] < 0.9 * lo) {
      return `would be smaller than a size ${space.size}`;
    }
    if (space && hi && r.areaM2[pick] > 1.15 * hi) {
      return `would be bigger than a size ${space.size}`;
    }
    const boxes = roomBoxes(g, r);
    if (boxes[pick].shortM < goal.minShortM) {
      return "would make a room too narrow";
    }
    let cells = 0;
    let through = 0;
    let atDoor = 0;
    let [i0, i1, j0, j1] = [g.nx, -1, g.nz, -1];
    const mine = new Uint8Array(g.n);
    for (let k = 0; k < g.n; k++) {
      if (r.id[k] !== pick) continue;
      mine[k] = 1;
      cells++;
      if (keep.routes[k]) through++;
      if (keep.doors[k]) atDoor++;
      const i = k % g.nx;
      const j = (k - i) / g.nx;
      [i0, i1, j0, j1] = [
        Math.min(i0, i),
        Math.max(i1, i),
        Math.min(j0, j),
        Math.max(j1, j),
      ];
    }
    // People don't walk through the new room to get somewhere else, or
    // step into it to reach another room's door. A few cells at its edge
    // are the width of a boundary line.
    const edge = Math.max(3, 0.02 * cells);
    if (through > edge) return "would put the way through inside the room";
    if (atDoor > edge) return "would take in the space in front of a door";
    if (c.kind === "split") {
      if (cells < MIN_FILL * (i1 - i0 + 1) * (j1 - j0 + 1)) {
        return "would make an odd-shaped room";
      }
      if (
        c.expectArea &&
        Math.abs(r.areaM2[pick] - c.expectArea) > AREA_SLACK * c.expectArea
      ) {
        return "would leak into the space around it";
      }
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
