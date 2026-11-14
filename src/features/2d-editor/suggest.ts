import { gridFor, type AirField, type Grid, type Wind } from "./airflow";
import {
  dividerCells,
  exposureField,
  layoutScore,
  publicPoints,
  reachableRooms,
  roomScores,
  rooms,
  type RoomScore,
  type Rooms,
} from "./analysis";
import { AirSim } from "./fluid";
import { AXIS_EPS, EPS, dist, fromMetres, nodeMap, type Vec } from "./geometry";
import { GOALS, type GoalId, type GoalPreset, type Move } from "./goalPresets";
import { visibilityField, type VisField } from "./isovist";
import {
  addOpening,
  addWall,
  deleteWall,
  setOpeningWidth,
  slideWall,
} from "./ops";
import { countPanels } from "./panels";
import {
  anchors,
  describeRooms,
  frontDoorCells,
  roomBoxes,
  type Priorities,
  type RoomDivider,
  type RoomTag,
} from "./roomTypes";
import type { Doc } from "./types";
import { fromFloor, toFloor } from "./walls3d";

/**
 * Layout suggestions: for a goal (a nursery, a WFH nook, opening up), try
 * changes to the user's panel walls, keep the ones the goal's rules allow,
 * and rank them by the layout score. Imported walls are never touched. It is
 * the same every time for the same plan: no randomness and no AI.
 *
 * `suggest` is a generator that yields its progress (0–1), so the worker can
 * run it a slice at a time and drop it when a newer request comes in.
 */

export interface SuggestRequest {
  doc: Doc;
  wind: Wind;
  goalId: GoalId;
  /** A point in the room to work on, drawing units; null for whole-plan goals. */
  target: Vec | null;
  tags: RoomTag[];
  dividers: RoomDivider[];
  priorities: Priorities;
  /** Thickness for new walls, drawing units. */
  thickness: number;
  /** The current plan's settled air, when the page already has it; saves simulating it again. */
  baseAir?: AirField | null;
}

export interface Suggestion {
  id: string;
  doc: Doc;
  goalId: GoalId;
  kind: Move;
  label: string;
  /** Change in the goal's score, and in its sight and air parts. */
  delta: number;
  parts: { sight: number; air: number };
  why: string;
  /** New user walls, and user walls taken away, for the preview. */
  newWallIds: string[];
  removedWallIds: string[];
  panelsDelta: number;
  /** The new room's tag, and the divider closing an open-ended wall, to keep on Apply. */
  tag: RoomTag | null;
  divider: RoomDivider | null;
  /** A room boundary the user drew that this idea builds a real wall along, to drop on Apply. */
  replacesDivider: string | null;
}

export interface SuggestResult {
  suggestions: Suggestion[];
  /** Why there are none, when there are none. */
  message: string | null;
}

/** Candidates kept for the slower airflow check, and suggestions shown. */
const AIR_CHECKS = 4;
const SHOWN = 3;
const MAX_CANDIDATES = 150;
/**
 * Airflow steps for the current plan, and for each candidate starting from
 * the current plan's air: a moved wall only changes the flow near it.
 */
const BASE_AIR_STEPS = 400;
const AIR_STEPS = 150;
/** The search's sight check is coarser than the heatmap's: 32 rays from every third cell. */
const SEARCH_RAYS = 32;
const SEARCH_STRIDE = 3;
/** A suggestion must beat the current plan by at least this much. */
const MIN_GAIN = 0.02;
/** Split lines are tried this far apart, m. */
const SPLIT_STEP_M = 0.3;
const DOOR_M = 0.9;
/** A door's centre sits this far from the end of its wall, m. */
const DOOR_END_M = 0.6;
const SLIDES_M = [-0.9, -0.6, -0.3, 0.3, 0.6, 0.9];

interface Candidate {
  doc: Doc;
  kind: Move;
  label: string;
  /** The room it works on in the current plan, and that room's name; -1 for the whole plan. */
  room: number;
  roomName: string;
  tag: RoomTag | null;
  divider: RoomDivider | null;
  replacesDivider?: string;
}

interface Evaluated {
  g: Grid;
  r: Rooms;
  scores: RoomScore[];
  air: AirField | null;
  /** Index of the goal's new room, or -1. */
  newRoom: number;
}

const total = (doc: Doc) => {
  const c = countPanels(doc);
  return c ? Object.values(c.panels).reduce((a, b) => a + b, 0) : 0;
};

const signed = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(2)}`;

/** The goal's weights, averaged with what the user asked for overall. */
function blend(goal: GoalPreset, p: Priorities) {
  return {
    visibility: (goal.weights.visibility + p.visibility) / 2,
    breeze: (goal.weights.breeze + p.breeze) / 2,
    cool: (goal.weights.cool + p.cool) / 2,
  };
}

export function* suggest(
  req: SuggestRequest,
): Generator<number, SuggestResult, void> {
  const goal = GOALS[req.goalId];
  const { doc } = req;
  const scale = doc.scale;
  const g0 = gridFor(doc);
  if (!scale || !g0) {
    return { suggestions: [], message: "Set the scale first." };
  }
  const m = (metres: number) => fromMetres(scale, metres);
  const weights = blend(goal, req.priorities);

  // The current plan is judged many times against different wishes; its
  // views don't change, so they're worked out once.
  const views = new Map<Doc, VisField>();
  const evaluate = (
    d: Doc,
    tags: RoomTag[],
    dividers: RoomDivider[],
    air: AirField | null,
    newTag: RoomTag | null,
  ): Evaluated | null => {
    const g = gridFor(d);
    if (!g) return null;
    const r = rooms(g, dividerCells(g, d, dividers));
    const infos = describeRooms(g, d, r, tags, req.priorities.preset);
    if (goal.id === "open") {
      for (const i of infos) {
        if (i.type !== "living") i.visibility = goal.newRoomVisibility;
      }
    }
    const seen = exposureField(g, publicPoints(g, d, r, infos));
    let vis = views.get(d);
    if (!vis) {
      vis = visibilityField(g, SEARCH_RAYS, SEARCH_STRIDE);
      views.set(d, vis);
    }
    const scores = roomScores(g, r, vis, air, infos, seen);
    let newRoom = -1;
    if (newTag) {
      const p = toFloor(d, newTag);
      const k = p ? g.at(p.x, p.y) : -1;
      newRoom = k >= 0 ? r.id[k] : -1;
    }
    return { g, r, scores, air, newRoom };
  };

  /** The goal's score: the layout score for its weights, plus its own rules. */
  const scoreOf = (e: Evaluated, baseAch: number | null) => {
    let s = layoutScore(e.scores, { ...weights });
    const room = e.newRoom >= 0 ? e.scores[e.newRoom] : null;
    if (room && room.stillShare !== null) {
      s -= 0.15 * goal.weights.stillPenalty * room.stillShare;
    }
    if (room && goal.weights.windowSight && hasWindow(e, req.doc, e.newRoom)) {
      s += 0.1 * goal.weights.windowSight;
    }
    if (goal.weights.keepAir && e.air && baseAch) {
      if (e.air.ach < 0.85 * baseAch) s -= 0.1 * goal.weights.keepAir;
    }
    return s;
  };
  const sight = (e: Evaluated) =>
    layoutScore(e.scores, {
      visibility: weights.visibility,
      breeze: 0,
      cool: 0,
    });
  const airPart = (e: Evaluated) =>
    layoutScore(e.scores, {
      visibility: 0,
      breeze: weights.breeze,
      cool: weights.cool,
    });

  const simulate = (d: Doc, from?: AirField) => {
    const sim = new AirSim(d, req.wind);
    if (from) sim.warmFrom(from);
    return sim.settle(from ? AIR_STEPS : BASE_AIR_STEPS);
  };
  /**
   * The plan as it is, judged as if it already had to hold the goal's room
   * where the candidate puts it: a nursery wished for in an open living
   * room is fully seen today. Comparing against this, not the plan with no
   * wish, is what lets a split score as an improvement.
   */
  const baseWith = (tag: RoomTag | null, air: AirField | null) =>
    evaluate(doc, tag ? [tag, ...req.tags] : req.tags, req.dividers, air, tag)!;

  // The rooms to work on: the one the user clicked, or every room big
  // enough for the goal. Bathrooms, stores, hallways and kitchens are left
  // alone, except that hiding the kitchen works on kitchens and living rooms.
  const base0 = evaluate(doc, req.tags, req.dividers, null, null)!;
  const label = goal.newRoomLabel.toLowerCase();
  let targets: number[] = [];
  if (goal.targetRoomOnly) {
    if (req.target) {
      const p = toFloor(doc, req.target);
      const k = p ? g0.at(p.x, p.y) : -1;
      const room = k >= 0 ? base0.r.id[k] : -1;
      if (room < 0) {
        return {
          suggestions: [],
          message: "Click inside a room to put it there.",
        };
      }
      if (base0.r.areaM2[room] < 2 * goal.minNewRoomArea) {
        return {
          suggestions: [],
          message: `${base0.scores[room].name} is too small for a ${label}: it needs about ${2 * goal.minNewRoomArea} m\u00b2 to split. Try a bigger room, or leave the choice to us.`,
        };
      }
      targets = [room];
    } else {
      const allowed =
        goal.id === "screen"
          ? ["living", "kitchen", "other"]
          : ["living", "bedroom", "study", "other"];
      targets = base0.scores
        .filter(
          (s) =>
            allowed.includes(s.type) && s.areaM2 >= 2 * goal.minNewRoomArea,
        )
        .map((s) => s.room);
      if (!targets.length) {
        return {
          suggestions: [],
          message: `No room is big enough for a ${label}: it needs about ${2 * goal.minNewRoomArea} m\u00b2 to split.${goal.id === "wfh" ? "" : " Try \u201cAdd a home office\u201d, which fits smaller spaces."}`,
        };
      }
    }
  }
  const baseRooms = roomBoxes(g0, base0.r);
  const narrowest = Math.min(...baseRooms.map((b) => b.shortM), Infinity);
  const reach0 = reachableRooms(g0, doc, base0.r);
  const unreachable0 = base0.r.areaM2.reduce(
    (sum, a, i) => sum + (reach0[i] ? 0 : a),
    0,
  );
  // Fewer split positions when there are several rooms to try.
  const stepM = targets.length > 1 ? 0.45 : SPLIT_STEP_M;
  yield 0.05;

  // ---------------------------------------------------------- candidates
  const candidates: Candidate[] = [];
  const add = (c: Candidate) => {
    if (candidates.length < MAX_CANDIDATES) candidates.push(c);
  };

  if (goal.moves.includes("close")) {
    for (const c of closes(doc, g0, base0, goal, req, m)) {
      if (!req.target || targets.includes(c.room)) add(c);
    }
  }
  for (const room of goal.moves.includes("split") ? targets : []) {
    const roomName = base0.scores[room].name;
    for (const c of splits(
      doc,
      g0,
      base0.r,
      room,
      roomName,
      goal,
      req,
      m,
      stepM,
    )) {
      add(c);
    }
  }
  for (const room of goal.moves.includes("slide") ? targets : []) {
    const roomName = base0.scores[room].name;
    for (const w of doc.walls) {
      if (w.origin !== "user" || !touches(doc, g0, base0.r, room, w.id)) {
        continue;
      }
      for (const shift of SLIDES_M) {
        const op = slideWall(doc, "edit", w.id, m(shift));
        if (op.ok) {
          add({
            doc: op.doc,
            kind: "slide",
            label: `Move a wall in ${roomName} by ${Math.abs(shift)} m`,
            room,
            roomName,
            tag: null,
            divider: null,
          });
        }
      }
    }
  }
  if (goal.moves.includes("delete")) {
    for (const w of doc.walls) {
      if (w.origin !== "user") continue;
      const op = deleteWall(doc, "edit", w.id);
      if (op.ok) {
        add({
          doc: op.doc,
          kind: "delete",
          label: "Take out a panel wall",
          room: -1,
          roomName: "your home",
          tag: null,
          divider: null,
        });
      }
    }
  }
  if (goal.moves.includes("widen")) {
    for (const o of doc.openings) {
      if (o.origin !== "user" || o.type !== "window") continue;
      for (const extra of [DOOR_M, 2 * DOOR_M]) {
        const op = setOpeningWidth(doc, "edit", o.id, o.width + m(extra));
        if (op.ok && op.doc !== doc) {
          add({
            doc: op.doc,
            kind: "widen",
            label: `Widen a window by ${extra.toFixed(1)} m`,
            room: -1,
            roomName: "your home",
            tag: null,
            divider: null,
          });
        }
      }
    }
  }
  if (!candidates.length) {
    return {
      suggestions: [],
      message:
        goal.id === "open"
          ? "There are no panel walls or windows of yours to open up."
          : `We couldn\u2019t fit a ${label} with a straight panel wall here. Try another room, or draw a boundary if a room is missing.`,
    };
  }

  // ------------------------------------------------------ stage 1: sight
  const ranked: { c: Candidate; e: Evaluated; s: number }[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const dividers = c.divider ? [...req.dividers, c.divider] : req.dividers;
    const g = gridFor(c.doc);
    // Check the goal's rules on the rooms alone, then score with the new
    // room tagged as the goal wants it.
    if (
      g &&
      valid(
        c,
        g,
        rooms(g, dividerCells(g, c.doc, dividers)),
        goal,
        g0,
        base0.r,
        {
          narrowest,
          unreachable: unreachable0,
        },
      )
    ) {
      const tags = c.tag ? [c.tag, ...req.tags] : req.tags;
      const e = evaluate(c.doc, tags, dividers, null, c.tag);
      if (e) {
        const gain = scoreOf(e, null) - scoreOf(baseWith(c.tag, null), null);
        ranked.push({ c, e, s: gain });
      }
    }
    yield 0.05 + 0.6 * ((i + 1) / candidates.length);
  }
  if (!ranked.length) {
    return {
      suggestions: [],
      message: `Every way of fitting a ${label} would leave a part too small or narrow, or cut a room off from the front door. Try another room.`,
    };
  }
  ranked.sort((a, b) => b.s - a.s);
  // The best of each kind of idea (way across, where the door goes), so the
  // three shown are different ideas, not one idea nudged along.
  const seenLabels = new Set<string>();
  // A goal that makes a room was asked for, so its best ways are shown even
  // when the score dips (a smaller living room); other goals must improve.
  const makesRoom = (c: Candidate) => c.kind === "split" || c.kind === "close";
  const shortlist = ranked
    .filter((x) => makesRoom(x.c) || x.s > -0.05)
    .filter((x) => !seenLabels.has(x.c.label) && !!seenLabels.add(x.c.label))
    .slice(0, AIR_CHECKS);
  if (!shortlist.length) {
    return {
      suggestions: [],
      message:
        "Your plan already does this well: no change we tried scored better.",
    };
  }

  // ------------------------------------------------------- stage 2: air
  const given = req.baseAir;
  const baseField =
    given && given.nx === g0.nx && given.nz === g0.nz ? given : simulate(doc);
  const baseAch = baseField.ach;
  yield 0.7;
  const finals: Suggestion[] = [];
  for (let i = 0; i < shortlist.length; i++) {
    const { c } = shortlist[i];
    const tags = c.tag ? [c.tag, ...req.tags] : req.tags;
    const dividers = c.divider ? [...req.dividers, c.divider] : req.dividers;
    const e = evaluate(
      c.doc,
      tags,
      dividers,
      simulate(c.doc, baseField),
      c.tag,
    )!;
    const baseAir = baseWith(c.tag, baseField);
    const delta = scoreOf(e, baseAch) - scoreOf(baseAir, baseAch);
    const parts = {
      sight: sight(e) - sight(baseAir),
      air: airPart(e) - airPart(baseAir),
    };
    const before = new Set(doc.walls.map((w) => w.id));
    const after = new Set(c.doc.walls.map((w) => w.id));
    finals.push({
      id: `s${i}`,
      doc: c.doc,
      goalId: goal.id,
      kind: c.kind,
      label: c.label,
      delta,
      parts,
      why: explain(goal, c.kind, c.roomName, parts),
      newWallIds: c.doc.walls
        .filter((w) => w.origin === "user" && !before.has(w.id))
        .map((w) => w.id),
      removedWallIds: doc.walls
        .filter((w) => w.origin === "user" && !after.has(w.id))
        .map((w) => w.id),
      panelsDelta: total(c.doc) - total(doc),
      tag: c.tag,
      divider: c.divider,
      replacesDivider: c.replacesDivider ?? null,
    });
    yield 0.7 + 0.3 * ((i + 1) / shortlist.length);
  }
  const suggestions = finals
    .filter(
      (s) => s.kind === "split" || s.kind === "close" || s.delta >= MIN_GAIN,
    )
    .sort((a, b) => b.delta - a.delta)
    .slice(0, SHOWN);
  return {
    suggestions,
    message: suggestions.length
      ? null
      : "Your plan already does this well: no change we tried scored better.",
  };
}

/** Run a search to the end, for tests. */
export function suggestAll(req: SuggestRequest): SuggestResult {
  const run = suggest(req);
  for (;;) {
    const step = run.next();
    if (step.done) return step.value;
  }
}

/** Whether the room touches a window. */
function hasWindow(e: Evaluated, doc: Doc, room: number) {
  const windows = new Set(
    doc.openings.filter((o) => o.type === "window").map((o) => o.id),
  );
  const { g, r } = e;
  for (let k = 0; k < g.n; k++) {
    if (g.gate[k] < 0 || !windows.has(g.gates[g.gate[k]])) continue;
    for (let n = k * 4; n < k * 4 + 4; n++) {
      if (g.nb[n] >= 0 && r.id[g.nb[n]] === room) return true;
    }
  }
  return false;
}

/** Whether a wall runs along the room: a cell just off either face is in it. */
function touches(doc: Doc, g: Grid, r: Rooms, room: number, wallId: string) {
  const wall = doc.walls.find((w) => w.id === wallId);
  const nodes = nodeMap(doc);
  const a = wall && nodes.get(wall.from);
  const b = wall && nodes.get(wall.to);
  if (!wall || !a || !b || !doc.scale) return false;
  const pa = toFloor(doc, a);
  const pb = toFloor(doc, b);
  if (!pa || !pb) return false;
  const off = (wall.thickness * doc.scale.metresPerUnit) / 2 + g.cell;
  const vertical = Math.abs(pa.x - pb.x) < Math.abs(pa.y - pb.y);
  for (let t = 0.1; t < 0.95; t += 0.1) {
    const x = pa.x + (pb.x - pa.x) * t;
    const z = pa.y + (pb.y - pa.y) * t;
    for (const s of [-1, 1]) {
      const k = vertical ? g.at(x + s * off, z) : g.at(x, z + s * off);
      if (k >= 0 && r.id[k] === room) return true;
    }
  }
  return false;
}

/** The wall running between two points, if there is one. */
function wallBetween(d: Doc, p: Vec, q: Vec) {
  const ns = nodeMap(d);
  return d.walls.find((w) => {
    const a = ns.get(w.from);
    const b = ns.get(w.to);
    return (
      a &&
      b &&
      ((dist(a, p) < AXIS_EPS && dist(b, q) < AXIS_EPS) ||
        (dist(a, q) < AXIS_EPS && dist(b, p) < AXIS_EPS))
    );
  });
}

/** A new panel wall from p to q, with a door near p's end or q's end, or none. */
function panelWall(
  doc: Doc,
  p: Vec,
  q: Vec,
  thickness: number,
  door: "p" | "q" | null,
  m: (metres: number) => number,
) {
  const op = addWall(doc, "edit", { from: p, to: q, thickness });
  if (!op.ok) return null;
  const wall = wallBetween(op.doc, p, q);
  if (!wall) return null;
  if (!door) return op.doc;
  const ns = nodeMap(op.doc);
  const from = ns.get(wall.from)!;
  const len = dist(from, ns.get(wall.to)!);
  const fromIsP = dist(from, p) < AXIS_EPS;
  const near = m(DOOR_END_M);
  const centre = (door === "p") === fromIsP ? near : len - near;
  const withDoor = addOpening(op.doc, "edit", {
    wallId: wall.id,
    type: "door",
    centre,
    width: m(DOOR_M),
  });
  return withDoor.ok ? withDoor.doc : null;
}

/** The point `by` along from p towards q. */
const toward = (p: Vec, q: Vec, by: number): Vec => {
  const l = dist(p, q);
  return { x: p.x + ((q.x - p.x) * by) / l, y: p.y + ((q.y - p.y) * by) / l };
};

/**
 * Real walls where the user drew a room boundary: the boundary already says
 * where one room ends, so a panel wall there (with a door, or stopping short
 * to leave a way through) closes that room off. The room on the far side
 * from the front door becomes the goal's room.
 */
function* closes(
  doc: Doc,
  g: Grid,
  base: Evaluated,
  goal: GoalPreset,
  req: SuggestRequest,
  m: (metres: number) => number,
): Generator<Candidate> {
  const { r, scores } = base;
  const entrance = new Set(frontDoorCells(g, doc, r).map((k) => r.id[k]));
  const fits = (room: number) =>
    room >= 0 &&
    !entrance.has(room) &&
    r.areaM2[room] >= goal.minNewRoomArea &&
    (goal.id === "screen"
      ? ["kitchen", "other"].includes(scores[room].type)
      : !["living", "kitchen", "bathroom", "storage", "corridor"].includes(
          scores[room].type,
        ));
  const centres = anchors(g, r);
  const roomAt = (p: Vec) => {
    const f = toFloor(doc, p);
    const k = f ? g.at(f.x, f.y) : -1;
    return k >= 0 ? r.id[k] : -1;
  };
  for (const d of req.dividers) {
    const len = dist(d.a, d.b);
    if (len < m(1.2)) continue;
    const mid = { x: (d.a.x + d.b.x) / 2, y: (d.a.y + d.b.y) / 2 };
    const off = m(3 * g.cell);
    const n = { x: -(d.b.y - d.a.y) / len, y: (d.b.x - d.a.x) / len };
    const sides = [1, -1].map((s) =>
      roomAt({ x: mid.x + n.x * off * s, y: mid.y + n.y * off * s }),
    );
    const vertical = Math.abs(d.a.x - d.b.x) < Math.abs(d.a.y - d.b.y);
    const [endA, endB] = vertical
      ? d.a.y < d.b.y
        ? ["north", "south"]
        : ["south", "north"]
      : d.a.x < d.b.x
        ? ["west", "east"]
        : ["east", "west"];
    for (const room of sides.filter(fits)) {
      const roomName = scores[room].name;
      const at = fromFloor(doc, { x: centres[room].x, y: centres[room].z });
      if (!at) continue;
      const tag: RoomTag = {
        x: at.x,
        y: at.y,
        type: goal.newRoomType,
        visibility: goal.newRoomVisibility,
      };
      const base = {
        kind: "close" as const,
        room,
        roomName,
        tag,
        divider: null,
        replacesDivider: d.id,
      };
      const what =
        goal.id === "screen"
          ? `Screen wall between ${roomName} and the living room`
          : `Wall closing off ${roomName}`;
      for (const [door, end] of [
        ["p", endA],
        ["q", endB],
      ] as const) {
        const built = panelWall(doc, d.a, d.b, req.thickness, door, m);
        if (built) {
          yield {
            ...base,
            doc: built,
            label: `${what}, door at the ${end} end`,
          };
        }
      }
      if (goal.requireDoor === "any" && len > m(DOOR_M + 1)) {
        const gap = m(DOOR_M) + req.thickness;
        for (const [shortAtA, end] of [
          [true, endA],
          [false, endB],
        ] as const) {
          const built = shortAtA
            ? panelWall(doc, toward(d.a, d.b, gap), d.b, req.thickness, null, m)
            : panelWall(
                doc,
                d.a,
                toward(d.b, d.a, gap),
                req.thickness,
                null,
                m,
              );
          if (built) {
            yield {
              ...base,
              doc: built,
              label: `${what}, open at the ${end} end`,
            };
          }
        }
      }
    }
  }
}

/**
 * Straight partitions across the room, both ways, every 0.3 m from a fifth
 * to four fifths of the way: each from the wall on one side to the wall on
 * the other, with a door at either end, or, where the goal allows, solid or
 * stopping a door's width short of one side (closed with a divider for the
 * analysis, so the nook still counts as a room).
 */
function* splits(
  doc: Doc,
  g: Grid,
  r: Rooms,
  room: number,
  roomName: string,
  goal: GoalPreset,
  req: SuggestRequest,
  m: (metres: number) => number,
  stepM: number,
): Generator<Candidate> {
  const { thickness } = req;
  let i0 = g.nx;
  let i1 = -1;
  let j0 = g.nz;
  let j1 = -1;
  for (let k = 0; k < g.n; k++) {
    if (r.id[k] !== room) continue;
    const i = k % g.nx;
    const j = (k - i) / g.nx;
    i0 = Math.min(i0, i);
    i1 = Math.max(i1, i);
    j0 = Math.min(j0, j);
    j1 = Math.max(j1, j);
  }
  const step = Math.max(1, Math.round(stepM / g.cell));
  const nodes = nodeMap(doc);
  const walls = doc.walls.flatMap((w) => {
    const a = nodes.get(w.from);
    const b = nodes.get(w.to);
    return a && b ? [{ w, a, b }] : [];
  });

  for (const vertical of [true, false]) {
    const lo = vertical ? i0 : j0;
    const hi = vertical ? i1 : j1;
    const span = hi - lo;
    for (
      let c = lo + Math.ceil(span / 5);
      c <= lo + Math.floor((4 * span) / 5);
      c += step
    ) {
      // The middle of the room's cells along this line.
      const cells: number[] = [];
      for (let q = vertical ? j0 : i0; q <= (vertical ? j1 : i1); q++) {
        const k = vertical ? q * g.nx + c : c * g.nx + q;
        if (r.id[k] === room) cells.push(k);
      }
      if (cells.length < 2) continue;
      const mid = cells[cells.length >> 1];
      const mi = mid % g.nx;
      const mj = (mid - mi) / g.nx;
      const at = fromFloor(doc, {
        x: g.minX + (mi + 0.5) * g.cell,
        y: g.minZ + (mj + 0.5) * g.cell,
      });
      if (!at) continue;
      // The nearest wall on each side that the line meets square on, or
      // the user's room boundary: a wall meeting one stops there, so it
      // never runs on into the room the boundary marks off.
      let before: { pos: number; id: string | null } | null = null;
      let after: { pos: number; id: string | null } | null = null;
      for (const d of req.dividers) {
        const across = vertical
          ? Math.abs(d.a.y - d.b.y) <= AXIS_EPS
          : Math.abs(d.a.x - d.b.x) <= AXIS_EPS;
        if (!across) continue;
        const along = vertical ? at.x : at.y;
        const [s0, s1] = vertical
          ? [Math.min(d.a.x, d.b.x), Math.max(d.a.x, d.b.x)]
          : [Math.min(d.a.y, d.b.y), Math.max(d.a.y, d.b.y)];
        if (along < s0 + EPS || along > s1 - EPS) continue;
        const pos = vertical ? d.a.y : d.a.x;
        const here = vertical ? at.y : at.x;
        if (pos < here && (!before || pos > before.pos))
          before = { pos, id: null };
        if (pos > here && (!after || pos < after.pos))
          after = { pos, id: null };
      }
      for (const { w, a, b } of walls) {
        const across = vertical
          ? Math.abs(a.y - b.y) <= AXIS_EPS
          : Math.abs(a.x - b.x) <= AXIS_EPS;
        if (!across) continue;
        const along = vertical ? at.x : at.y;
        const [s0, s1] = vertical
          ? [Math.min(a.x, b.x), Math.max(a.x, b.x)]
          : [Math.min(a.y, b.y), Math.max(a.y, b.y)];
        if (along < s0 + EPS || along > s1 - EPS) continue;
        const pos = vertical ? a.y : a.x;
        const here = vertical ? at.y : at.x;
        if (pos < here && (!before || pos > before.pos))
          before = { pos, id: w.id };
        if (pos > here && (!after || pos < after.pos))
          after = { pos, id: w.id };
      }
      if (!before || !after) continue;
      // Not into a door or window on either wall.
      const crossesOpening = [before, after].some(({ id }) => {
        if (id === null) return false;
        const host = walls.find((x) => x.w.id === id)!;
        const start = vertical
          ? Math.min(host.a.x, host.b.x)
          : Math.min(host.a.y, host.b.y);
        const fromIsStart = vertical
          ? host.a.x <= host.b.x
          : host.a.y <= host.b.y;
        const len = dist(host.a, host.b);
        const along = (vertical ? at.x : at.y) - start;
        return doc.openings.some((o) => {
          if (o.wallId !== id) return false;
          const s = fromIsStart ? o.offset : len - o.offset - o.width;
          return along > s - thickness && along < s + o.width + thickness;
        });
      });
      if (crossesOpening) continue;

      const point = (pos: number): Vec =>
        vertical ? { x: at.x, y: pos } : { x: pos, y: at.y };
      const A = point(before.pos);
      const B = point(after.pos);
      const ends = vertical ? ["north", "south"] : ["west", "east"];

      const wallBetween = (d: Doc, p: Vec, q: Vec) => {
        const ns = nodeMap(d);
        return d.walls.find((w) => {
          const a = ns.get(w.from);
          const b = ns.get(w.to);
          return (
            a &&
            b &&
            ((dist(a, p) < AXIS_EPS && dist(b, q) < AXIS_EPS) ||
              (dist(a, q) < AXIS_EPS && dist(b, p) < AXIS_EPS))
          );
        });
      };
      const build = (p: Vec, q: Vec) => {
        const op = addWall(doc, "edit", { from: p, to: q, thickness });
        if (!op.ok) return null;
        const wall = wallBetween(op.doc, p, q);
        return wall ? { doc: op.doc, wall } : null;
      };
      const withDoor = (atStart: boolean) => {
        const built = build(A, B);
        if (!built) return null;
        const ns = nodeMap(built.doc);
        const from = ns.get(built.wall.from)!;
        const len = dist(from, ns.get(built.wall.to)!);
        const fromIsA = dist(from, A) < AXIS_EPS;
        const nearA = m(DOOR_END_M);
        const centre = atStart === fromIsA ? nearA : len - nearA;
        const op = addOpening(built.doc, "edit", {
          wallId: built.wall.id,
          type: "door",
          centre,
          width: m(DOOR_M),
        });
        return op.ok ? op.doc : null;
      };

      for (const atStart of [true, false]) {
        const d = withDoor(atStart);
        if (d) {
          yield {
            doc: d,
            kind: "split",
            label: `Wall across ${roomName}, door at the ${ends[atStart ? 0 : 1]} end`,
            room,
            roomName,
            tag: null,
            divider: null,
          };
        }
      }
      if (goal.requireDoor === "any") {
        const solid = build(A, B);
        if (solid) {
          yield {
            doc: solid.doc,
            kind: "split",
            label: `Solid wall across ${roomName}`,
            room,
            roomName,
            tag: null,
            divider: null,
          };
        }
        // Stopping short of one side leaves a way in with no door.
        const gap = m(DOOR_M) + thickness;
        if (dist(A, B) > gap + m(1)) {
          for (const shortAtA of [true, false]) {
            const toward = (p: Vec, q: Vec, by: number): Vec => {
              const l = dist(p, q);
              return {
                x: p.x + ((q.x - p.x) * by) / l,
                y: p.y + ((q.y - p.y) * by) / l,
              };
            };
            const free = shortAtA ? toward(A, B, gap) : toward(B, A, gap);
            const host = shortAtA ? A : B;
            const built = shortAtA ? build(free, B) : build(A, free);
            if (!built) continue;
            yield {
              doc: built.doc,
              kind: "split",
              label: `Short wall in ${roomName}, open at the ${ends[shortAtA ? 0 : 1]} end`,
              room,
              roomName,
              tag: null,
              divider: { id: "suggested", a: free, b: host },
            };
          }
        }
      }
    }
  }
}

/** Parts of a split narrower than this would be a passage, not a room. */
const MIN_PART_SHORT_M = 1.8;
/** Never squeeze any room narrower than this, unless it already was. */
const MIN_PASSAGE_M = 1.2;

/**
 * Whether a candidate keeps to the goal's rules and the home still works:
 * - nothing that could be walked to from the front door is cut off
 * - no room gets squeezed narrower than a passage
 * - a split leaves its room in exactly two parts, each big enough and at
 *   least 1.8 m across, so a hallway arm is never boxed off as a room
 * The new room is the part away from the front door (else the smaller),
 * tagged with what the goal wants of it.
 */
function valid(
  c: Candidate,
  g: Grid,
  r: Rooms,
  goal: GoalPreset,
  g0: Grid,
  r0: Rooms,
  base: { narrowest: number; unreachable: number },
) {
  if (g.nx !== g0.nx || g.nz !== g0.nz) return false;
  const reach = reachableRooms(g, c.doc, r);
  const unreachable = r.areaM2.reduce(
    (sum, a, i) => sum + (reach[i] ? 0 : a),
    0,
  );
  if (unreachable > base.unreachable + 0.5) return false;
  const boxes = roomBoxes(g, r);
  const floor = Math.min(MIN_PASSAGE_M, base.narrowest);
  if (boxes.some((b) => b.shortM < floor - 0.05)) return false;
  if (c.kind !== "split") return true;

  const cellM2 = g.cell * g.cell;
  const share = new Map<number, number>();
  for (let k = 0; k < g0.n; k++) {
    if (r0.id[k] !== c.room) continue;
    const id = r.id[k];
    if (id >= 0) share.set(id, (share.get(id) ?? 0) + cellM2);
  }
  const parts = [...share].filter(([, a]) => a >= 0.5).map(([id]) => id);
  if (parts.length !== 2) return false;
  if (parts.some((id) => r.areaM2[id] < goal.minNewRoomArea)) return false;
  if (parts.some((id) => boxes[id].shortM < MIN_PART_SHORT_M)) return false;
  // The new room is the part away from the front door, and no bigger than
  // what's left: a nursery shouldn't take most of the living room and leave
  // an entrance hall.
  const entrance = new Set(frontDoorCells(g, c.doc, r).map((k) => r.id[k]));
  const away = parts.filter((id) => !entrance.has(id));
  const pick = (away.length ? away : parts).sort(
    (a, b) => r.areaM2[a] - r.areaM2[b],
  )[0];
  const rest = parts.find((id) => id !== pick)!;
  if (r.areaM2[pick] > r.areaM2[rest] + 0.5) return false;
  const at = anchors(g, r)[pick];
  const p = fromFloor(c.doc, { x: at.x, y: at.z });
  if (!p) return false;
  c.tag = {
    x: p.x,
    y: p.y,
    type: goal.newRoomType,
    visibility: goal.newRoomVisibility,
  };
  return true;
}

/** One plain sentence on what a suggestion gives, and what it costs. */
function explain(
  goal: GoalPreset,
  kind: Move,
  room: string,
  parts: { sight: number; air: number },
) {
  const air =
    parts.air >= -0.01
      ? "and keeps the breeze flowing"
      : "though it gets a little less breeze";
  const smaller =
    parts.sight < -0.02 ? " The living area will feel a little smaller." : "";
  const label = goal.newRoomLabel.toLowerCase();
  switch (kind) {
    case "close":
      return goal.id === "screen"
        ? `Hides the kitchen from the living room, ${air}.${smaller}`
        : `Closes off ${room} as a private ${label} with its own way in, ${air}.${smaller}`;
    case "split": {
      const kindOf =
        goal.newRoomVisibility === "hidden" ||
        goal.newRoomVisibility === "private"
          ? "private "
          : "";
      return goal.id === "screen"
        ? `Screens a kitchen corner off from ${room}, ${air}.${smaller}`
        : `Makes a ${kindOf}${label} out of part of ${room}, ${air}.${smaller}`;
    }
    case "slide":
      return parts.sight >= 0
        ? `Better privacy where you want it in ${room}, ${air}.`
        : `More space in ${room}, ${air}.`;
    case "delete":
      return `Opens up your home so it feels bigger and brighter, ${air}.`;
    case "widen":
      return `A wider window brings in more light and view, ${air}.`;
  }
}
