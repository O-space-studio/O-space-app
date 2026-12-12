import {
  AXIS_EPS,
  DOOR_HEIGHT_M,
  WINDOW_SILL_M,
  DOOR_RETURN_MM,
  EPS,
  OPENING_PANEL_MM,
  PANEL_STEP_MM,
  dist,
  formatMmNumber,
  fromMetres,
  isAxisAligned,
  minWallLength,
  nodeMap,
  openingsOn,
  projectOnSegment,
  toMetres,
  wallEnds,
  wallLength,
  bodiesOverlap,
  wallsOverlap,
  type Vec,
} from "./geometry";
import {
  buildingOffset,
  computeFaces,
  exitOffset,
  computeSurfaces,
  direction,
  matchSurface,
  surfaceSnapshot,
  type SurfaceGeo,
} from "./faces";
import { GLASS_MIN_MM, GLASS_STEP_MM, glassRunMm } from "./glass";
import type { Role } from "@/lib/looks";
import type { Surface } from "@/lib/schema";
import { canFinish } from "./finishable";
import { starterSpan } from "./runPlan";
import type {
  Anchor,
  Doc,
  EditorOpening,
  EditorWall,
  OpeningType,
  Origin,
  Phase,
} from "./types";

/** Every operation returns a new document, or says why it refused. */
export type Op = { ok: true; doc: Doc } | { ok: false; error: string };

const ok = (doc: Doc): Op => ({ ok: true, doc });
const fail = (error: string): Op => ({ ok: false, error });

/**
 * Walls from the floor plan are fixed once it's confirmed, never before.
 * The exception is a wall the plan marks non-structural: it can still be
 * moved, resized or removed. A wall whose kind isn't known counts as
 * structural, so nothing load-bearing moves by mistake.
 */
export const isWallLocked = (
  phase: Phase,
  wall: Pick<EditorWall, "origin" | "kind">,
) =>
  phase === "edit" &&
  wall.origin === "imported" &&
  wall.kind !== "non-structural";

const LOCKED_WALL = "Structural walls from the floor plan can't be changed.";

export function nextId(prefix: string, ids: string[]) {
  const taken = new Set(ids);
  let i = taken.size + 1;
  while (taken.has(`${prefix}${i}`)) i++;
  return `${prefix}${i}`;
}

// ------------------------------------------------------------------- walls

type Placed = { doc: Doc; nodeId: string } | { error: string };

/**
 * Put a new node on a wall, splitting it in two. Openings move to whichever half
 * they sit on. A point right at an end reuses that end; one just short of it
 * would leave a stub of wall, so it is refused, as is a point inside a door or
 * window.
 */
function splitWall(doc: Doc, wallId: string, p: Vec): Placed {
  const wall = doc.walls.find((w) => w.id === wallId);
  const ends = wall && wallEnds(doc, wall);
  if (!wall || !ends) return { error: "That wall no longer exists." };
  const [a, b] = ends;
  const length = dist(a, b);
  const proj = projectOnSegment(p, a, b);
  const at = proj.t * length;
  const min = minWallLength(doc);

  if (at < AXIS_EPS) return { doc, nodeId: a.id };
  if (at > length - AXIS_EPS) return { doc, nodeId: b.id };
  if (at < min || at > length - min) {
    return {
      error:
        "That's a hair from the end of the wall. Use the corner point itself.",
    };
  }
  if (
    openingsOn(doc, wallId).some(
      (o) => at > o.offset + EPS && at < o.offset + o.width - EPS,
    )
  ) {
    return { error: "That's inside a door or window." };
  }

  const nodeId = nextId(
    "n",
    doc.nodes.map((n) => n.id),
  );
  const secondId = nextId(
    "w",
    doc.walls.map((w) => w.id),
  );
  // Finishes stay on the first half, where the face no longer matches, so
  // they get flagged for redoing. The new half starts bare.
  return {
    nodeId,
    doc: {
      ...doc,
      nodes: [...doc.nodes, { id: nodeId, x: proj.point.x, y: proj.point.y }],
      walls: [
        ...doc.walls.map((w) => (w.id === wallId ? { ...w, to: nodeId } : w)),
        { ...wall, id: secondId, from: nodeId },
      ],
      openings: doc.openings.map((o) =>
        o.wallId === wallId && o.offset >= at - EPS
          ? { ...o, wallId: secondId, offset: o.offset - at }
          : o,
      ),
    },
  };
}

/**
 * The node at an anchor: reuse one (any point within AXIS_EPS is the same
 * point, which keeps walls to it straight), split a wall under it, or create
 * one.
 */
function resolveAnchor(doc: Doc, anchor: Anchor): Placed {
  if (anchor.nodeId && doc.nodes.some((n) => n.id === anchor.nodeId)) {
    return { doc, nodeId: anchor.nodeId };
  }
  const near = doc.nodes
    .filter((n) => dist(n, anchor) <= AXIS_EPS)
    .sort((p, q) => dist(p, anchor) - dist(q, anchor))[0];
  if (near) return { doc, nodeId: near.id };

  const nodes = nodeMap(doc);
  for (const w of doc.walls) {
    const a = nodes.get(w.from);
    const b = nodes.get(w.to);
    if (a && b && projectOnSegment(anchor, a, b).distance < EPS) {
      return splitWall(doc, w.id, anchor);
    }
  }

  const nodeId = nextId(
    "n",
    doc.nodes.map((n) => n.id),
  );
  return {
    nodeId,
    doc: {
      ...doc,
      nodes: [...doc.nodes, { id: nodeId, x: anchor.x, y: anchor.y }],
    },
  };
}

/** Drop a point on a wall, splitting it in two. Points only live on walls. */
export function addNode(doc: Doc, point: Vec): Op {
  if (doc.nodes.some((n) => dist(n, point) < minWallLength(doc))) {
    return fail("There is already a point there.");
  }
  const nodes = nodeMap(doc);
  for (const w of doc.walls) {
    const a = nodes.get(w.from);
    const b = nodes.get(w.to);
    if (a && b && projectOnSegment(point, a, b).distance < EPS) {
      const split = splitWall(doc, w.id, point);
      return "error" in split ? fail(split.error) : ok(split.doc);
    }
  }
  return fail("Points can only go on a wall.");
}

const CLASH =
  "That wall would run into another wall. End it on the wall's surface instead.";

/** Whether two walls' bodies overlap in `doc`. Walls sharing a corner meet there. */
function overlapIn(doc: Doc, wallId: string, otherId: string) {
  const nodes = nodeMap(doc);
  const w = doc.walls.find((x) => x.id === wallId);
  const other = doc.walls.find((x) => x.id === otherId);
  if (!w || !other) return false;
  const ends = [other.from, other.to];
  if (ends.includes(w.from) || ends.includes(w.to)) return false;
  const a = nodes.get(w.from);
  const b = nodes.get(w.to);
  const c = nodes.get(other.from);
  const d = nodes.get(other.to);
  return (
    !!a &&
    !!b &&
    !!c &&
    !!d &&
    bodiesOverlap(a, b, w.thickness, c, d, other.thickness)
  );
}

/**
 * Whether any of `walls`, in `after`, would run into another wall's body:
 * through it, or alongside it inside its thickness. Only an overlap the
 * change makes counts: one already there in `before` (a plan read from an
 * image can overlap a little where its walls join) is left alone, so such a
 * wall can still be moved to correct it. A new wall has no `before`.
 */
function clashes(before: Doc | null, after: Doc, walls: EditorWall[]) {
  const ids = new Set(walls.map((w) => w.id));
  return walls.some((w) =>
    after.walls.some(
      (other) =>
        !ids.has(other.id) &&
        overlapIn(after, w.id, other.id) &&
        !(before && overlapIn(before, w.id, other.id)),
    ),
  );
}

export function addWall(
  doc: Doc,
  origin: Origin,
  input: { from: Anchor; to: Anchor; thickness: number },
): Op {
  const { from, to, thickness } = input;
  if (dist(from, to) < minWallLength(doc)) {
    return fail("That wall is too short.");
  }
  if (!isAxisAligned(from, to)) {
    return fail("Walls run north–south or east–west only.");
  }

  const first = resolveAnchor(doc, from);
  if ("error" in first) return fail(first.error);
  const second = resolveAnchor(first.doc, to);
  if ("error" in second) return fail(second.error);
  if (first.nodeId === second.nodeId) return fail("That wall is too short.");

  const next = second.doc;
  const exists = next.walls.some(
    (w) =>
      (w.from === first.nodeId && w.to === second.nodeId) ||
      (w.from === second.nodeId && w.to === first.nodeId),
  );
  if (exists) return fail("There is already a wall there.");

  const nodes = nodeMap(next);
  const a = nodes.get(first.nodeId)!;
  const b = nodes.get(second.nodeId)!;
  if (dist(a, b) < minWallLength(next)) return fail("That wall is too short.");
  if (!isAxisAligned(a, b)) {
    return fail("Walls run north–south or east–west only.");
  }
  for (const w of next.walls) {
    const c = nodes.get(w.from);
    const d = nodes.get(w.to);
    if (c && d && wallsOverlap(a, b, c, d)) {
      return fail("That wall would overlap an existing wall.");
    }
  }

  const wall: EditorWall = {
    id: nextId(
      "w",
      next.walls.map((w) => w.id),
    ),
    from: first.nodeId,
    to: second.nodeId,
    thickness,
    origin,
    // A wall of the flat's own is taken as structural until said otherwise;
    // that's the safe guess.
    ...(origin === "imported"
      ? { confidence: 1, kind: "structural" as const }
      : {}),
  };
  const added = { ...next, walls: [...next.walls, wall] };
  if (clashes(null, added, [wall])) return fail(CLASH);
  return ok(added);
}

function prune(doc: Doc): Doc {
  const used = new Set(doc.walls.flatMap((w) => [w.from, w.to]));
  return { ...doc, nodes: doc.nodes.filter((n) => used.has(n.id)) };
}

/** What kind of point a node is, from the walls that meet there. */
export function nodeRole(
  doc: Doc,
  id: string,
): "loose" | "end" | "split" | "corner" | "junction" {
  const nodes = nodeMap(doc);
  const node = nodes.get(id);
  const touching = doc.walls.filter((w) => w.from === id || w.to === id);
  if (!node || touching.length === 0) return "loose";
  if (touching.length === 1) return "end";
  if (touching.length > 2) return "junction";
  const [p, q] = touching.map((w) => nodes.get(w.from === id ? w.to : w.from));
  if (!p || !q) return "corner";
  // Walls run north–south or east–west, so classify each by the axis it
  // mostly runs along rather than by its exact angle.
  const axisOf = (o: Vec) =>
    Math.abs(o.x - node.x) >= Math.abs(o.y - node.y) ? "x" : "y";
  const axis = axisOf(p);
  const straight =
    axis === axisOf(q) &&
    Math.sign(p[axis] - node[axis]) * Math.sign(q[axis] - node[axis]) < 0;
  return straight ? "split" : "corner";
}

/**
 * An ö.Wall end cap: a joint with only one run, saved as a wall of its own
 * as long as it is thick, carrying straight on from the end of its run.
 */
export function isCapWall(doc: Doc, wall: EditorWall): boolean {
  if (wall.origin !== "user") return false;
  const ends = wallEnds(doc, wall);
  if (!ends || Math.abs(dist(ends[0], ends[1]) - wall.thickness) > EPS) {
    return false;
  }
  const partitions = {
    ...doc,
    walls: doc.walls.filter((w) => w.origin === "user"),
  };
  const roles = [
    nodeRole(partitions, wall.from),
    nodeRole(partitions, wall.to),
  ];
  return roles.includes("end") && roles.includes("split");
}

/**
 * Remove a point. Only a point partway along a straight wall can go: the two
 * pieces either side join back into one wall, keeping its doors and windows
 * where they are, so nothing visible changes. Anything else would change the
 * walls' shape, so it's refused with what to do instead.
 */
export function deleteNode(doc: Doc, phase: Phase, id: string): Op {
  const role = nodeRole(doc, id);
  if (role === "loose") {
    return ok({ ...doc, nodes: doc.nodes.filter((n) => n.id !== id) });
  }
  if (role === "end") {
    return fail("This is the end of a wall. Delete the wall instead.");
  }
  if (role === "junction") {
    return fail(
      "Several walls meet here. Delete the walls attached here first, until only a straight wall passes through.",
    );
  }
  if (role === "corner") {
    return fail(
      "Walls turn a corner here, so removing the point would change their shape.",
    );
  }

  const [a, b] = doc.walls.filter((w) => w.from === id || w.to === id);
  if (Math.abs(a.thickness - b.thickness) > EPS) {
    return fail(
      "The walls either side are different thicknesses, so they can't join into one.",
    );
  }
  if (a.kind !== b.kind) {
    return fail(
      "The walls either side are different types, so they can't join into one.",
    );
  }
  if (a.origin !== b.origin) {
    return fail(
      "One side is from the floor plan and the other is yours, so they can't join into one.",
    );
  }
  // Joining two locked halves gives back the same wall, so it is allowed.

  const nodes = nodeMap(doc);
  const start = nodes.get(a.from === id ? a.to : a.from)!;
  const end = nodes.get(b.from === id ? b.to : b.from)!;
  if (!isAxisAligned(start, end)) {
    return fail(
      "The two pieces don't quite line up, so they can't join into one.",
    );
  }
  const length = dist(start, end);
  const u = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
  const along = (p: Vec) => (p.x - start.x) * u.x + (p.y - start.y) * u.y;

  // Re-measure each opening from the joined wall's start, from where it is now.
  const reoffset = (o: EditorOpening): EditorOpening => {
    const w = o.wallId === a.id ? a : b;
    const from = nodes.get(w.from)!;
    const to = nodes.get(w.to)!;
    const len = dist(from, to);
    const dir = { x: (to.x - from.x) / len, y: (to.y - from.y) / len };
    const at = (t: number) => ({
      x: from.x + dir.x * t,
      y: from.y + dir.y * t,
    });
    const p = along(at(o.offset));
    const q = along(at(o.offset + o.width));
    return { ...o, wallId: a.id, offset: Math.min(p, q) };
  };

  const confidence =
    a.confidence === undefined && b.confidence === undefined
      ? undefined
      : Math.min(a.confidence ?? 1, b.confidence ?? 1);
  const joined: EditorWall = {
    ...a,
    from: start.id,
    to: end.id,
    ...(confidence === undefined ? {} : { confidence }),
  };
  return ok({
    ...doc,
    nodes: doc.nodes.filter((n) => n.id !== id),
    walls: doc.walls
      .filter((w) => w.id !== b.id)
      .map((w) => (w.id === a.id ? joined : w)),
    openings: doc.openings.map((o) =>
      o.wallId === a.id || o.wallId === b.id ? reoffset(o) : o,
    ),
  });
}

export function deleteWall(doc: Doc, phase: Phase, id: string): Op {
  const wall = doc.walls.find((w) => w.id === id);
  if (!wall) return fail("That wall no longer exists.");
  if (isWallLocked(phase, wall)) {
    return fail("Structural walls from the floor plan can't be deleted.");
  }
  let next = prune({
    ...doc,
    walls: doc.walls.filter((w) => w.id !== id),
    openings: doc.openings.filter((o) => o.wallId !== id),
  });
  // Where the wall was attached partway along another wall, that wall was
  // split for it. Join it back up, when that can be done cleanly.
  for (const nodeId of [wall.from, wall.to]) {
    if (nodeRole(next, nodeId) !== "split") continue;
    const joined = deleteNode(next, phase, nodeId);
    if (joined.ok) next = joined.doc;
  }
  return ok(next);
}

/**
 * Where a node may go. Its walls must stay north–south or east–west, which
 * pins the matching coordinate to each wall's other end. (A corner joins
 * both, so it can't move at all.)
 */
export function constrainNodeMove(doc: Doc, nodeId: string, p: Vec): Vec {
  const nodes = nodeMap(doc);
  const out = { ...p };
  for (const w of doc.walls) {
    if (w.from !== nodeId && w.to !== nodeId) continue;
    const self = nodes.get(nodeId)!;
    const other = nodes.get(w.from === nodeId ? w.to : w.from);
    if (!other) continue;
    if (Math.abs(self.y - other.y) <= AXIS_EPS) out.y = other.y;
    else if (Math.abs(self.x - other.x) <= AXIS_EPS) out.x = other.x;
  }
  return out;
}

/** Which way a wall slides: across itself. A north–south wall moves along x. */
export function slideAxis(doc: Doc, wall: EditorWall): "x" | "y" | null {
  const ends = wallEnds(doc, wall);
  if (!ends) return null;
  return Math.abs(ends[0].x - ends[1].x) <= AXIS_EPS ? "x" : "y";
}

/**
 * The straight run a wall belongs to: it and every wall continuing it in line,
 * through points where walls were split. They slide together.
 */
export function straightRun(doc: Doc, wall: EditorWall): EditorWall[] {
  const axis = slideAxis(doc, wall);
  if (!axis) return [wall];
  const nodes = nodeMap(doc);
  const inLine = (w: EditorWall) => {
    const a = nodes.get(w.from);
    const b = nodes.get(w.to);
    const ref = nodes.get(wall.from);
    return (
      !!a &&
      !!b &&
      !!ref &&
      Math.abs(a[axis] - ref[axis]) <= AXIS_EPS &&
      Math.abs(b[axis] - ref[axis]) <= AXIS_EPS
    );
  };
  const run = new Map([[wall.id, wall]]);
  const queue = [wall];
  while (queue.length) {
    const w = queue.pop()!;
    for (const other of doc.walls) {
      if (run.has(other.id) || !inLine(other)) continue;
      const touches = [other.from, other.to].some(
        (n) => n === w.from || n === w.to,
      );
      if (touches) {
        run.set(other.id, other);
        queue.push(other);
      }
    }
  }
  return [...run.values()];
}

/**
 * Slide a wall sideways by `shift` drawing units, keeping it straight. The
 * whole straight run it belongs to moves together. Every other wall attached
 * to it slides its end along and gets longer or shorter; doors and windows on
 * those stay where they are.
 *
 * Locked walls from the floor plan never change shape: the run can't include
 * one, and an attached point may slide along one only partway along a
 * straight locked run (locked halves either side), which just moves where
 * it's split.
 */
export function slideWall(
  doc: Doc,
  phase: Phase,
  id: string,
  shift: number,
): Op {
  const wall = doc.walls.find((w) => w.id === id);
  if (!wall) return fail("That wall no longer exists.");
  const axis = slideAxis(doc, wall);
  if (!axis) return fail("That wall no longer exists.");
  const run = straightRun(doc, wall);
  if (isWallLocked(phase, wall)) {
    return fail("Structural walls from the floor plan can't be moved.");
  }
  if (run.some((w) => isWallLocked(phase, w))) {
    return fail(
      "This wall lines up with a structural wall from the floor plan, so it can't slide.",
    );
  }
  if (Math.abs(shift) < EPS) return ok(doc);
  const nodes = nodeMap(doc);
  const inRun = new Set(run.map((w) => w.id));

  const moved = new Map<string, Vec>();
  for (const w of run) {
    for (const nodeId of [w.from, w.to]) {
      const n = nodes.get(nodeId);
      if (n && !moved.has(nodeId)) {
        moved.set(nodeId, { ...n, [axis]: n[axis] + shift });
      }
    }
  }
  for (const nodeId of moved.keys()) {
    const p = nodes.get(nodeId)!;
    const sides = doc.walls
      .filter(
        (w) =>
          !inRun.has(w.id) &&
          (w.from === nodeId || w.to === nodeId) &&
          isWallLocked(phase, w),
      )
      .map((w) => {
        const other = nodes.get(w.from === nodeId ? w.to : w.from)!;
        return Math.sign(other[axis] - p[axis]);
      });
    const midRun = sides.length === 2 && sides[0] !== sides[1];
    if (sides.length > 0 && !midRun) {
      return fail(
        "That would change the length of a structural wall from the floor plan.",
      );
    }
  }

  const next: Doc = {
    ...doc,
    nodes: doc.nodes.map((n) =>
      moved.has(n.id) ? { ...n, ...moved.get(n.id)! } : n,
    ),
  };
  const after = nodeMap(next);
  let openings = next.openings;
  for (const w of next.walls) {
    if (inRun.has(w.id) || (!moved.has(w.from) && !moved.has(w.to))) continue;
    const length = wallLength(next, w);
    if (length < minWallLength(next)) {
      return fail("That would make a wall too short.");
    }
    // Opening offsets run from the `from` end; if it moved, shift them back
    // so doors and windows stay put.
    const from = after.get(w.from);
    const to = after.get(w.to);
    if (moved.has(w.from) && from && to) {
      const was = nodes.get(w.from)!;
      const u = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
      const s = (from.x - was.x) * u.x + (from.y - was.y) * u.y;
      openings = openings.map((o) =>
        o.wallId === w.id ? { ...o, offset: o.offset - s } : o,
      );
    }
    const off = openings.some(
      (o) =>
        o.wallId === w.id &&
        (o.offset < -EPS || o.offset + o.width > length + EPS),
    );
    if (off) return fail("A door or window would end up off its wall.");
  }

  for (const w of run) {
    const a = after.get(w.from);
    const b = after.get(w.to);
    if (!a || !b) continue;
    for (const other of next.walls) {
      if (inRun.has(other.id)) continue;
      const c = after.get(other.from);
      const d = after.get(other.to);
      if (c && d && wallsOverlap(a, b, c, d)) {
        return fail("That would run into another wall.");
      }
    }
  }
  if (clashes(doc, next, run)) return fail(CLASH);
  return ok({ ...next, openings });
}

export function moveNode(doc: Doc, phase: Phase, id: string, p: Vec): Op {
  const touching = doc.walls.filter((w) => w.from === id || w.to === id);
  if (touching.some((w) => isWallLocked(phase, w))) {
    return fail(LOCKED_WALL);
  }
  const target = constrainNodeMove(doc, id, p);
  const moved: Doc = {
    ...doc,
    nodes: doc.nodes.map((n) => (n.id === id ? { ...n, ...target } : n)),
  };

  let openings = moved.openings;
  for (const w of touching) {
    const length = wallLength(moved, w);
    if (length < minWallLength(moved)) {
      return fail("That would make a wall too short.");
    }
    const cuts = openingsOn(moved, w.id);
    if (cuts.reduce((sum, o) => sum + o.width, 0) > length) {
      return fail("A door or window would no longer fit on that wall.");
    }
    // Keep every opening on its wall, in order, without overlap.
    let edge = 0;
    const placed = new Map<string, number>();
    for (const o of cuts) {
      const offset = Math.max(o.offset, edge);
      placed.set(o.id, offset);
      edge = offset + o.width;
    }
    let limit = length;
    for (const o of [...cuts].reverse()) {
      const offset = Math.min(placed.get(o.id)!, limit - o.width);
      placed.set(o.id, offset);
      limit = offset;
    }
    openings = openings.map((o) =>
      placed.has(o.id) ? { ...o, offset: placed.get(o.id)! } : o,
    );
  }
  if (clashes(doc, moved, touching)) return fail(CLASH);
  return ok({ ...moved, openings });
}

/**
 * The part of a wall that gets built from panels, in drawing units along it
 * from its `from` end. ö.Walls go together like building blocks: straight
 * runs of panels, and joints (a square the wall's thickness) where they
 * turn or meet. A run's panels start outside any building wall it starts
 * on, and outside any joint: walls meet at the joint's centre, so half a
 * thickness of each end there is joint, not panel. Any other wall is all
 * of it.
 */
export function builtSpan(doc: Doc, wall: EditorWall) {
  const ends = wallEnds(doc, wall);
  if (!ends) return { start: 0, end: 0 };
  const [a, b] = ends;
  const length = dist(a, b);
  if (wall.origin !== "user") return { start: 0, end: length };
  const partitions = {
    ...doc,
    walls: doc.walls.filter((w) => w.origin === "user"),
  };
  const outside = (p: Vec, d: Vec) =>
    buildingOffset(doc, p, d) + exitOffset(partitions, p, d);
  return {
    start: outside(a, direction(a, b)),
    end: length - outside(b, direction(b, a)),
  };
}

/**
 * Make a wall `length` drawing units long, along its centreline, by moving
 * its free end: the end no other wall joins (the `to` end when both are
 * free). Its doors and windows stay where they are.
 */
export function setWallLength(
  doc: Doc,
  phase: Phase,
  id: string,
  length: number,
): Op {
  const wall = doc.walls.find((w) => w.id === id);
  const ends = wall && wallEnds(doc, wall);
  if (!wall || !ends) return fail("That wall no longer exists.");
  if (isWallLocked(phase, wall)) return fail(LOCKED_WALL);
  if (length < minWallLength(doc)) return fail("That wall would be too short.");
  const [a, b] = ends;
  const free =
    nodeRole(doc, b.id) === "end"
      ? b
      : nodeRole(doc, a.id) === "end"
        ? a
        : null;
  if (!free) {
    return fail(
      "Both ends of this wall join other walls. Drag the walls it joins to change its length.",
    );
  }
  const fixed = free === b ? a : b;
  const d = direction(fixed, free);
  const target = { x: fixed.x + d.x * length, y: fixed.y + d.y * length };
  const grow = length - dist(a, b);
  const next: Doc = {
    ...doc,
    nodes: doc.nodes.map((n) => (n.id === free.id ? { ...n, ...target } : n)),
    // Offsets run from the `from` end, so when that end moves they shift by
    // as much as the wall grows, keeping doors and windows put.
    openings:
      free === a
        ? doc.openings.map((o) =>
            o.wallId === id ? { ...o, offset: o.offset + grow } : o,
          )
        : doc.openings,
  };
  const off = next.openings.some(
    (o) =>
      o.wallId === id && (o.offset < -EPS || o.offset + o.width > length + EPS),
  );
  if (off)
    return fail("A door or window would end up off the wall. Move it first.");
  const nodes = nodeMap(next);
  const p = nodes.get(wall.from)!;
  const q = nodes.get(wall.to)!;
  for (const other of next.walls) {
    if (other.id === id) continue;
    const c = nodes.get(other.from);
    const e = nodes.get(other.to);
    if (c && e && wallsOverlap(p, q, c, e)) {
      return fail("That would run into another wall.");
    }
  }
  if (clashes(doc, next, [wall])) return fail(CLASH);
  return ok(next);
}

// ---------------------------------------------------------------- openings

/**
 * Openings on walls the user draws are built from ö.Wall modules: a door is
 * exactly one 900 mm door, glass is a run of 600, 900 and 1200 mm glass
 * panels, so any whole 300 mm step from 600 mm. Plan walls keep any width.
 */
function panelWidth(
  doc: Doc,
  wall: EditorWall,
  type: OpeningType,
  width: number,
) {
  if (wall.origin !== "user" || !doc.scale) return width;
  const mm =
    type === "door"
      ? OPENING_PANEL_MM
      : glassRunMm(toMetres(doc.scale, width) * 1000);
  return fromMetres(doc.scale, mm / 1000);
}

/**
 * New glass on a wall the user drew: as wide as asked if the wall takes it,
 * else the widest run that fits, so a short partition still gets glass.
 */
function glassThatFits(doc: Doc, wall: EditorWall, width: number) {
  if (!doc.scale) return width;
  const { start, end } = builtSpan(doc, wall);
  // Glass goes between any starters, as panels do.
  const starters = starterSpan(doc, wall, start, end);
  const free = end - start - starters.from - starters.to;
  const room = Math.round(toMetres(doc.scale, free) * 1000);
  const wanted = Math.round(toMetres(doc.scale, width) * 1000);
  const widest = Math.floor(room / GLASS_STEP_MM) * GLASS_STEP_MM;
  if (wanted <= room || widest < GLASS_MIN_MM) return width;
  return fromMetres(doc.scale, widest / 1000);
}

/**
 * Validate placing an opening of `width` centred `centre` units along a wall.
 * On a wall the user drew, the panels start outside any building wall and
 * run in 150 mm steps, so the opening lands on that grid and the panels
 * either side fit; a door also keeps a 150 mm return of wall either side.
 */
export function placeOpening(
  doc: Doc,
  wallId: string,
  type: OpeningType,
  centre: number,
  width: number,
  ignoreId?: string,
): { ok: true; offset: number } | { ok: false; error: string } {
  const wall = doc.walls.find((w) => w.id === wallId);
  if (!wall) return { ok: false, error: "That wall no longer exists." };
  let start = 0;
  let end = wallLength(doc, wall);
  let step = 0;
  if (wall.origin === "user" && doc.scale) {
    ({ start, end } = builtSpan(doc, wall));
    // Panels, and so doors and windows, start after any starter.
    const starters = starterSpan(doc, wall, start, end);
    start += starters.from;
    end -= starters.to;
    step = fromMetres(doc.scale, PANEL_STEP_MM / 1000);
    if (type === "door") {
      const ret = fromMetres(doc.scale, DOOR_RETURN_MM / 1000);
      start += ret;
      end -= ret;
    }
  }
  if (width > end - start + EPS) {
    return {
      ok: false,
      error:
        type === "door" && step
          ? `That wall is too short for a door. It needs at least ${formatMmNumber(OPENING_PANEL_MM + 2 * DOOR_RETURN_MM)} mm.`
          : step
            ? `That wall is too short for glass. It needs at least ${formatMmNumber(GLASS_MIN_MM)} mm.`
            : "That wall is too short for it.",
    };
  }
  let offset = centre - width / 2;
  // On the grid, the last place it fits is the last whole step that fits.
  const last = step
    ? start + Math.floor((end - width - start) / step + EPS) * step
    : end - width;
  if (step) offset = start + Math.round((offset - start) / step) * step;
  offset = Math.max(start, Math.min(last, offset));
  const clash = doc.openings.some(
    (o) =>
      o.wallId === wallId &&
      o.id !== ignoreId &&
      offset < o.offset + o.width - EPS &&
      o.offset < offset + width - EPS,
  );
  return clash
    ? { ok: false, error: "That would overlap another door or window." }
    : { ok: true, offset };
}

/**
 * Where a door panel fits on a wall the user drew, as offsets along it:
 * whole panels side by side, centred on the wall's free stretch, leaving out
 * any that would overlap a door or window already there.
 */
export function doorSlots(doc: Doc, wall: EditorWall): number[] {
  if (wall.origin !== "user" || !doc.scale) return [];
  const units = (mm: number) => fromMetres(doc.scale!, mm / 1000);
  const step = units(PANEL_STEP_MM);
  const door = units(OPENING_PANEL_MM);
  const span = builtSpan(doc, wall);
  // Panels start after any starter, so door positions do too.
  const starters = starterSpan(doc, wall, span.start, span.end);
  const start = span.start + starters.from + units(DOOR_RETURN_MM);
  const room = span.end - starters.to - units(DOOR_RETURN_MM) - start;
  const count = Math.floor((room + EPS) / door);
  if (count < 1) return [];
  const first =
    start + Math.floor((room - count * door) / 2 / step + EPS) * step;
  const taken = openingsOn(doc, wall.id);
  return Array.from({ length: count }, (_, i) => first + i * door).filter(
    (o) =>
      !taken.some(
        (t) => o < t.offset + t.width - EPS && t.offset < o + door - EPS,
      ),
  );
}

export function addOpening(
  doc: Doc,
  phase: Phase,
  input: { wallId: string; type: OpeningType; centre: number; width: number },
): Op {
  const wall = doc.walls.find((w) => w.id === input.wallId);
  if (!wall) return fail("That wall no longer exists.");
  if (isWallLocked(phase, wall)) {
    return fail(
      "Structural walls from the floor plan can't take new doors or windows.",
    );
  }
  const asked =
    input.type === "window" && wall.origin === "user"
      ? glassThatFits(doc, wall, input.width)
      : input.width;
  const width = panelWidth(doc, wall, input.type, asked);
  const placed = placeOpening(
    doc,
    input.wallId,
    input.type,
    input.centre,
    width,
  );
  if (!placed.ok) return fail(placed.error);
  const origin: Origin = phase === "review" ? wall.origin : "user";
  const opening: EditorOpening = {
    id: nextId(
      "o",
      doc.openings.map((o) => o.id),
    ),
    wallId: input.wallId,
    type: input.type,
    offset: placed.offset,
    width,
    // While the walls are checked, a door or window belongs with its wall:
    // the flat's own, or an ö.Wall's. Once confirmed, anything added is new.
    origin,
    ...(origin === "imported" ? { confidence: 1 } : {}),
  };
  return ok({ ...doc, openings: [...doc.openings, opening] });
}

function editOpening(
  doc: Doc,
  phase: Phase,
  id: string,
  change: (o: EditorOpening) => { centre: number; width: number },
): Op {
  const opening = doc.openings.find((o) => o.id === id);
  if (!opening) return fail("That opening no longer exists.");
  // Doors and windows from the plan move and resize even on a structural
  // wall: the user decides what's real.
  const wall = doc.walls.find((w) => w.id === opening.wallId);
  if (!wall) return fail("That wall no longer exists.");
  const wanted = change(opening);
  const { centre } = wanted;
  const width = panelWidth(doc, wall, opening.type, wanted.width);
  const placed = placeOpening(
    doc,
    opening.wallId,
    opening.type,
    centre,
    width,
    id,
  );
  if (!placed.ok) return fail(placed.error);
  return ok({
    ...doc,
    openings: doc.openings.map((o) =>
      o.id === id ? { ...o, offset: placed.offset, width } : o,
    ),
  });
}

export const moveOpening = (
  doc: Doc,
  phase: Phase,
  id: string,
  centre: number,
) => editOpening(doc, phase, id, (o) => ({ centre, width: o.width }));

export const setOpeningWidth = (
  doc: Doc,
  phase: Phase,
  id: string,
  width: number,
) =>
  editOpening(doc, phase, id, (o) => ({
    centre: o.offset + o.width / 2,
    width,
  }));

/** Stretch an opening between two points along its wall, in either order. */
export const resizeOpening = (
  doc: Doc,
  phase: Phase,
  id: string,
  from: number,
  to: number,
) =>
  editOpening(doc, phase, id, () => ({
    centre: (from + to) / 2,
    width: Math.abs(to - from),
  }));

export function deleteOpening(doc: Doc, phase: Phase, id: string): Op {
  const opening = doc.openings.find((o) => o.id === id);
  if (!opening) return fail("That opening no longer exists.");
  return ok({ ...doc, openings: doc.openings.filter((o) => o.id !== id) });
}

// ------------------------------------------------------------------ repair

/**
 * Collapse one too-short wall by merging its two points: keep one, move the
 * other's walls onto it, keeping their doors and windows where they are.
 * Null if every way of doing it would leave a wall crooked or too short.
 */
function collapseWall(doc: Doc, stub: EditorWall): Doc | null {
  const min = minWallLength(doc);
  const degree = (id: string) =>
    doc.walls.filter((w) => w.from === id || w.to === id).length;
  const first =
    degree(stub.from) >= degree(stub.to)
      ? [stub.from, stub.to]
      : [stub.to, stub.from];
  const nodes = nodeMap(doc);

  for (const [keep, drop] of [first, [first[1], first[0]]]) {
    const kept = nodes.get(keep);
    const gone = nodes.get(drop);
    if (!kept || !gone) return null;
    const walls = doc.walls
      .filter((w) => w.id !== stub.id)
      .map((w) => ({
        ...w,
        from: w.from === drop ? keep : w.from,
        to: w.to === drop ? keep : w.to,
      }));
    const next: Doc = {
      ...doc,
      nodes: doc.nodes.filter((n) => n.id !== drop),
      walls,
      openings: doc.openings.filter((o) => o.wallId !== stub.id),
    };
    const after = nodeMap(next);
    let openings = next.openings;
    let fits = true;
    for (const w of walls) {
      const was = doc.walls.find((x) => x.id === w.id)!;
      if (was.from !== drop && was.to !== drop) continue;
      const a = after.get(w.from);
      const b = after.get(w.to);
      if (!a || !b || dist(a, b) < min || !isAxisAligned(a, b)) {
        fits = false;
        break;
      }
      const length = dist(a, b);
      if (was.from === drop) {
        const u = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
        const s = (kept.x - gone.x) * u.x + (kept.y - gone.y) * u.y;
        openings = openings.map((o) =>
          o.wallId === w.id ? { ...o, offset: o.offset - s } : o,
        );
      }
      if (
        openings.some(
          (o) =>
            o.wallId === w.id &&
            (o.offset < -EPS || o.offset + o.width > length + EPS),
        )
      ) {
        fits = false;
        break;
      }
    }
    const pairs = walls.map((w) => [w.from, w.to].sort().join("|"));
    if (fits && new Set(pairs).size === pairs.length) {
      return { ...next, openings };
    }
  }
  return null;
}

/**
 * Remove walls shorter than the minimum, left by older versions of the editor
 * or by a reader, by merging their points. Ones that can't be merged cleanly
 * are left for the user. Returns the tidied document and how many went.
 */
export function removeStubs(doc: Doc): { doc: Doc; removed: number } {
  const min = minWallLength(doc);
  const tried = new Set<string>();
  let current = doc;
  let removed = 0;
  for (;;) {
    const stub = current.walls.find(
      (w) => !tried.has(w.id) && wallLength(current, w) < min,
    );
    if (!stub) break;
    const merged = collapseWall(current, stub);
    if (merged) {
      current = merged;
      removed++;
    } else {
      tried.add(stub.id);
    }
  }
  return { doc: current, removed };
}

// ---------------------------------------------------------------- finishes

/** Thickness recorded for a finish. The catalogue doesn't give one. */
// ponytail: one thickness for every material; read it from the catalogue once it has one.
export const FINISH_MM = 9;

type Place = Pick<Surface, "runs" | "facing" | "at" | "from" | "to">;

/**
 * Cover a whole wall face with one material, floor to ceiling, around its
 * openings (above doors, and above and below the plan's windows). `null` takes
 * the finish off. Faces of walls
 * the user drew can be finished, and the plan's own walls (structural ones
 * too) on the side facing into the home: see `canFinish`.
 */
export function paintSurface(
  doc: Doc,
  place: Place,
  material: string | null,
): Op {
  const surface = matchSurface(place, computeSurfaces(doc, computeFaces(doc)));
  if (!surface) return fail("That wall face has changed. Pick it again.");
  if (!canFinish(doc, surface)) {
    return fail("That side of the wall faces outside your home.");
  }
  const snapshot = surfaceSnapshot(doc, surface);
  if (!snapshot) return fail("Set the scale and ceiling height first.");
  const rest = doc.surfaces.filter((s) => !matchSurface(s, [surface]));
  if (!material) return ok({ ...doc, surfaces: rest });

  const { lengthM, heightM } = snapshot;
  const rects: [number, number, number, number][] = [];
  let cursor = 0;
  for (const o of snapshot.openings) {
    if (o.from > cursor + 0.001) rects.push([cursor, o.from, 0, heightM]);
    const opening = doc.openings.find((d) => d.id === o.id);
    // The user's glass panels are full height: no wall above or below them.
    const window = opening?.type === "window" && opening.origin !== "user";
    if (window) {
      rects.push([o.from, o.to, 0, Math.min(WINDOW_SILL_M, heightM)]);
    }
    if (
      (window || opening?.type === "door") &&
      heightM > DOOR_HEIGHT_M + 0.001
    ) {
      rects.push([o.from, o.to, DOOR_HEIGHT_M, heightM]);
    }
    cursor = Math.max(cursor, o.to);
  }
  if (lengthM > cursor + 0.001) rects.push([cursor, lengthM, 0, heightM]);

  const id = nextId(
    "s",
    rest.map((s) => s.id),
  );
  return ok({
    ...doc,
    surfaces: [
      ...rest,
      {
        id,
        runs: surface.runs,
        at: surface.at,
        from: surface.from,
        to: surface.to,
        facing: surface.facing,
        finishedAgainst: snapshot,
        needsRedo: false,
        finishes: rects.map(([from, to, bottom, top], i) => ({
          id: `${id}-f${i + 1}`,
          material,
          thicknessMm: FINISH_MM,
          from,
          to,
          bottom,
          top,
        })),
      },
    ],
  });
}

/** Whether a face belongs to walls the user drew (a look goes on those). */
const ownFace = (s: SurfaceGeo) =>
  s.parts.every((p) => p.wall.origin === "user");

/**
 * How many of the user's wall faces have a finish now: what a look would
 * replace.
 */
export function finishedLookFaces(doc: Doc): number {
  const own = computeSurfaces(doc, computeFaces(doc)).filter(ownFace);
  return doc.surfaces.filter(
    (s) => s.finishes.length > 0 && matchSurface(s, own),
  ).length;
}

/** The finishes on the walls, as a string: equal while nothing is repainted. */
export const surfaceSig = (doc: Doc) =>
  JSON.stringify(
    doc.surfaces
      .map((s) => [
        s.at,
        s.from,
        s.to,
        s.facing,
        s.finishes.map((f) => f.material),
      ])
      .map((s) => JSON.stringify(s))
      .sort(),
  );

/** A face's part in a look, from roles given by place; undefined when not given. */
export const roleFromPlaces =
  (faceRoles: readonly (Place & { role: Role })[]) =>
  (face: SurfaceGeo): Role | undefined =>
    faceRoles.find((f) => matchSurface(f, [face]))?.role;

/** The finishes of a starting look, by the part of the room they go on. */
type LookFinishes = Record<Role, string>;

/** The shortest face that can take the accent, in metres. */
const ACCENT_MIN_M = 1;

/** The two sides of one wall: opposite faces sharing a wall. */
const otherSide = (a: SurfaceGeo, b: SurfaceGeo) =>
  a.runs === b.runs &&
  a.facing !== b.facing &&
  a.parts.some((p) => b.parts.some((q) => q.wall.id === p.wall.id));

/**
 * Put a starting look on every wall face the user drew: the main finish
 * everywhere, the highlight on the longest wall and the accent on the
 * shortest wall of at least a metre, both sides alike. `roleOf` overrides a
 * face's part (e.g. by the room it faces); a face it doesn't know takes its
 * other side's. Replaces any finishes already there.
 */
export function applyLook(
  doc: Doc,
  look: LookFinishes,
  roleOf: (face: SurfaceGeo) => Role | undefined = () => undefined,
): Op {
  if (!doc.scale || doc.ceilingHeightM === null) {
    return fail("Set the scale and ceiling height first.");
  }
  const metresPerUnit = doc.scale.metresPerUnit;
  const faces = computeSurfaces(doc, computeFaces(doc))
    .filter(ownFace)
    .sort((a, b) => b.to - b.from - (a.to - a.from));
  if (faces.length === 0) {
    return fail(
      "Draw your O.space walls first; the look goes on the walls you add.",
    );
  }
  const highlight = faces[0];
  const accent = faces
    .slice(1)
    .findLast(
      (s) =>
        (s.to - s.from) * metresPerUnit >= ACCENT_MIN_M &&
        !otherSide(s, highlight),
    );
  const byLength = (face: SurfaceGeo): Role =>
    face === highlight || otherSide(face, highlight)
      ? "highlight"
      : accent && (face === accent || otherSide(face, accent))
        ? "accent"
        : "main";
  const role = (face: SurfaceGeo): Role => {
    const own = roleOf(face);
    if (own) return own;
    const back = faces.find((f) => otherSide(f, face));
    return (back && roleOf(back)) ?? byLength(face);
  };

  let next = doc;
  for (const face of faces) {
    const op = paintSurface(next, face, look[role(face)]);
    if (!op.ok) return op;
    next = op.doc;
  }
  // Doors in the O.space walls match the main walls; the flat's own doors stay as they are.
  const oSpace = new Set(
    doc.walls.filter((w) => w.origin === "user").map((w) => w.id),
  );
  return ok({
    ...next,
    openings: next.openings.map((o) =>
      o.type === "door" && oSpace.has(o.wallId)
        ? { ...o, finish: look.main }
        : o,
    ),
  });
}
