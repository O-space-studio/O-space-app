import {
  AXIS_EPS,
  EPS,
  dist,
  isAxisAligned,
  nodeMap,
  openingsOn,
  projectOnSegment,
  wallEnds,
  wallLength,
  wallsOverlap,
  type Vec,
} from "./geometry";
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

/** Imported items are frozen once the draft is confirmed, never before. */
export const isLocked = (phase: Phase, origin: Origin) =>
  phase === "edit" && origin === "imported";

/** Items added while reviewing belong to the imported plan; later ones are the user's. */
export const originFor = (phase: Phase): Origin =>
  phase === "review" ? "imported" : "user";

function nextId(prefix: string, ids: string[]) {
  const taken = new Set(ids);
  let i = taken.size + 1;
  while (taken.has(`${prefix}${i}`)) i++;
  return `${prefix}${i}`;
}

// ------------------------------------------------------------------- walls

/**
 * Put a new node on a wall, splitting it in two. Openings move to whichever half
 * they sit on. Returns null if the point is inside a door or window.
 */
function splitWall(doc: Doc, wallId: string, p: Vec) {
  const wall = doc.walls.find((w) => w.id === wallId);
  const ends = wall && wallEnds(doc, wall);
  if (!wall || !ends) return null;
  const [a, b] = ends;
  const length = dist(a, b);
  const proj = projectOnSegment(p, a, b);
  const at = proj.t * length;

  if (at < EPS) return { doc, nodeId: a.id };
  if (at > length - EPS) return { doc, nodeId: b.id };
  if (
    openingsOn(doc, wallId).some(
      (o) => at > o.offset + EPS && at < o.offset + o.width - EPS,
    )
  ) {
    return null;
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
        { ...wall, id: secondId, from: nodeId, sides: undefined },
      ],
      openings: doc.openings.map((o) =>
        o.wallId === wallId && o.offset >= at - EPS
          ? { ...o, wallId: secondId, offset: o.offset - at }
          : o,
      ),
    },
  };
}

/** The node at an anchor: reuse one, split a wall under it, or create one. */
function resolveAnchor(doc: Doc, anchor: Anchor) {
  if (anchor.nodeId && doc.nodes.some((n) => n.id === anchor.nodeId)) {
    return { doc, nodeId: anchor.nodeId };
  }
  const near = doc.nodes.find((n) => dist(n, anchor) < EPS);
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
  if (doc.nodes.some((n) => dist(n, point) < EPS)) {
    return fail("There is already a point there.");
  }
  const nodes = nodeMap(doc);
  for (const w of doc.walls) {
    const a = nodes.get(w.from);
    const b = nodes.get(w.to);
    if (a && b && projectOnSegment(point, a, b).distance < EPS) {
      const split = splitWall(doc, w.id, point);
      return split
        ? ok(split.doc)
        : fail("Points can't go inside a door or window.");
    }
  }
  return fail("Points can only go on a wall.");
}

export function addWall(
  doc: Doc,
  phase: Phase,
  input: { from: Anchor; to: Anchor; thickness: number; ortho: boolean },
): Op {
  const { from, to, thickness, ortho } = input;
  if (dist(from, to) < EPS) return fail("That wall is too short.");
  if (ortho && !isAxisAligned(from, to)) {
    return fail("Right angles are on: walls must be horizontal or vertical.");
  }

  const first = resolveAnchor(doc, from);
  const second = first && resolveAnchor(first.doc, to);
  if (!first || !second) {
    return fail("Walls can't start or end inside a door or window.");
  }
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
    origin: originFor(phase),
    ...(phase === "review" ? { confidence: 1 } : {}),
  };
  return ok({ ...next, walls: [...next.walls, wall] });
}

function prune(doc: Doc): Doc {
  const used = new Set(doc.walls.flatMap((w) => [w.from, w.to]));
  return { ...doc, nodes: doc.nodes.filter((n) => used.has(n.id)) };
}

export function deleteWall(doc: Doc, phase: Phase, id: string): Op {
  const wall = doc.walls.find((w) => w.id === id);
  if (!wall) return fail("That wall no longer exists.");
  if (isLocked(phase, wall.origin)) {
    return fail("Walls from the floor plan are frozen and can't be deleted.");
  }
  return ok(
    prune({
      ...doc,
      walls: doc.walls.filter((w) => w.id !== id),
      openings: doc.openings.filter((o) => o.wallId !== id),
    }),
  );
}

/**
 * Where a node may go. With right angles on, a wall that was horizontal or
 * vertical must stay so, which pins the matching coordinate to its other end.
 * (A corner joins both, so it can't move at all.)
 */
export function constrainNodeMove(
  doc: Doc,
  nodeId: string,
  p: Vec,
  ortho: boolean,
): Vec {
  if (!ortho) return p;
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

export function moveNode(
  doc: Doc,
  phase: Phase,
  id: string,
  p: Vec,
  ortho: boolean,
): Op {
  const touching = doc.walls.filter((w) => w.from === id || w.to === id);
  if (touching.some((w) => isLocked(phase, w.origin))) {
    return fail("Walls from the floor plan are frozen and can't be moved.");
  }
  const target = constrainNodeMove(doc, id, p, ortho);
  const moved: Doc = {
    ...doc,
    nodes: doc.nodes.map((n) => (n.id === id ? { ...n, ...target } : n)),
  };

  let openings = moved.openings;
  for (const w of touching) {
    const length = wallLength(moved, w);
    if (length < EPS) return fail("That would collapse a wall.");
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
  return ok({ ...moved, openings });
}

// ---------------------------------------------------------------- openings

/** Validate placing an opening of `width` centred `centre` units along a wall. */
export function placeOpening(
  doc: Doc,
  wallId: string,
  centre: number,
  width: number,
  ignoreId?: string,
): { ok: true; offset: number } | { ok: false; error: string } {
  const wall = doc.walls.find((w) => w.id === wallId);
  if (!wall) return { ok: false, error: "That wall no longer exists." };
  const length = wallLength(doc, wall);
  if (width > length) {
    return { ok: false, error: "That wall is too short for it." };
  }
  const offset = Math.max(0, Math.min(length - width, centre - width / 2));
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

export function addOpening(
  doc: Doc,
  phase: Phase,
  input: { wallId: string; type: OpeningType; centre: number; width: number },
): Op {
  const wall = doc.walls.find((w) => w.id === input.wallId);
  if (!wall) return fail("That wall no longer exists.");
  if (isLocked(phase, wall.origin)) {
    return fail(
      "Walls from the floor plan are frozen, so they can't take new openings.",
    );
  }
  const placed = placeOpening(doc, input.wallId, input.centre, input.width);
  if (!placed.ok) return fail(placed.error);
  const opening: EditorOpening = {
    id: nextId(
      "o",
      doc.openings.map((o) => o.id),
    ),
    wallId: input.wallId,
    type: input.type,
    offset: placed.offset,
    width: input.width,
    origin: originFor(phase),
    ...(phase === "review" ? { confidence: 1 } : {}),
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
  if (isLocked(phase, opening.origin)) {
    return fail("Doors and windows from the floor plan are frozen.");
  }
  const { centre, width } = change(opening);
  const placed = placeOpening(doc, opening.wallId, centre, width, id);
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

export function deleteOpening(doc: Doc, phase: Phase, id: string): Op {
  const opening = doc.openings.find((o) => o.id === id);
  if (!opening) return fail("That opening no longer exists.");
  if (isLocked(phase, opening.origin)) {
    return fail("Doors and windows from the floor plan are frozen.");
  }
  return ok({ ...doc, openings: doc.openings.filter((o) => o.id !== id) });
}
