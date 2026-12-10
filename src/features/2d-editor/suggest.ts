import { gridFor, type AirField, type Grid } from "./airflow";
import {
  dividerCells,
  doorsShut,
  exposureField,
  layoutScore,
  roomScores,
  rooms,
  windowRooms,
  type RoomScore,
  type Rooms,
} from "./analysis";
import {
  circulation,
  keepClear,
  routeDistance,
  type Circulation,
} from "./circulation";
import { combineWinds, settleWinds } from "./fluid";
import { AXIS_EPS, EPS, dist, fromMetres, nodeMap, type Vec } from "./geometry";
import { GOALS, type GoalId, type GoalPreset } from "./goalPresets";
import {
  MAX_SHARE,
  checkLayout,
  clearFor,
  isLocked,
  ruleContext,
  type Proposal,
} from "./homeRules";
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
  cellCentre,
  describeRooms,
  frontDoorCells,
  type RoomDivider,
  type RoomInfo,
  type RoomTag,
} from "./roomTypes";
import { roomGoals, type RoomGoal } from "./roomGoals";
import { dayMaps, spaceFacts } from "./dayMaps";
import { fit, PIECES, type Placed } from "./furniture";
import { furnitureFor, goalForSpace, type Space } from "./spaces";
import { guestEyes, sightChecks } from "./sightChecks";
import type { Doc } from "./types";
import { fromFloor, toFloor } from "./walls3d";

/**
 * Layout ideas: for a goal (a nursery, a home office, opening up), propose
 * rooms made with the user's panel walls, keep the ones the rules allow, and
 * rank them by the layout score. Each idea is a room, offered in every wall
 * style: a wall with a door, an open screen, or just marked as a room.
 * Imported walls are never moved or removed. The same plan always gives the
 * same ideas: no randomness and no AI.
 *
 * The rules keep the home working: no room loses its window, no hallway is
 * walled across, every door can still open, and every room can still be
 * walked to from the front door along a proper path.
 *
 * `suggest` is a generator that yields its progress (0–1), so the worker can
 * run it a slice at a time and drop it when a newer request comes in.
 */

export interface SuggestRequest {
  doc: Doc;
  goalId: GoalId;
  /** A point in the room to work on, drawing units; null to search every room that fits. */
  target: Vec | null;
  /** For the "space" goal: the space the user described. */
  space?: Space;
  tags: RoomTag[];
  dividers: RoomDivider[];
  /** Thickness for new walls, drawing units. */
  thickness: number;
  /**
   * The current plan's settled air under each wind, in `WINDS` order, when
   * the page already has it (`Airflow.winds`); saves simulating it again.
   */
  baseAir?: AirField[] | null;
  /** Several spaces to fit together (see `planSearch.ts`). */
  spaces?: Space[];
  /** Whether non-structural walls may be knocked down to make room (see `planSearch.ts`). */
  hack?: boolean;
  /** For a space: how many options to give, at most (3 by default). */
  options?: number;
  /** Skip the airflow runs (a search inside a bigger one, which runs them itself at the end). */
  skipAir?: boolean;
}

/** How a proposed room is made: a wall with a door, an open screen, just marked, or (for other goals) the one change. */
export type Style = "door" | "screen" | "mark" | "change";

export interface Variant {
  style: Style;
  doc: Doc;
  /**
   * How much better than the plan as it is: how many fewer room goals are
   * missed, plus the change in the goal's finer score to break ties. And the sight and air
   * parts of that finer score.
   */
  delta: number;
  parts: { sight: number; air: number };
  /** Room goals it meets that the plan doesn't, and ones it stops meeting. */
  goals: { gained: string[]; lost: string[] };
  why: string;
  /** New user walls, and user walls taken away, for the preview. */
  newWallIds: string[];
  removedWallIds: string[];
  panelsDelta: number;
  /** To keep on Apply: the new room's tag, a room boundary to add, and one a wall replaces. */
  tag: RoomTag | null;
  /** Several new rooms' tags, when the idea makes more than one. */
  tags?: RoomTag[];
  dividers: RoomDivider[];
  replacesDividers: string[];
}

export interface Idea {
  id: string;
  goalId: GoalId;
  /** "Nursery in part of Living". */
  title: string;
  /** The proposed room's floor, on the slice grid, for shading the plan. */
  room: {
    cells: Uint8Array;
    nx: number;
    nz: number;
    cell: number;
    x0: number;
    z0: number;
    areaM2: number;
    /** Whether it has a window: daylight and a view out. */
    hasWindow: boolean;
    name: string;
    /** Where its label goes, drawing units. */
    labelAt: Vec;
  } | null;
  styles: Variant[];
  /** The style that scores best. */
  recommended: Style;
  /** For a space the user asked for: the furniture that proves it fits, floor coordinates (m). */
  furniture?: Placed[];
  /** What this option is best at, for a space: "Quietest", "Brightest", "Fewest panels". */
  badge?: string;
  /** Plain facts about the space, and why it's here. */
  facts?: SpaceIdeaFacts;
  /** For several spaces built together: each one's name and facts. */
  parts?: { title: string; name: string; facts?: SpaceIdeaFacts }[];
  /** When it needs a wall knocked down first: which rooms it joins. */
  knock?: { keeps: string; joins: string; gainedM2: number };
  /** How much fresh air the home gains (+) or loses (−), as a share: from one airflow run. */
  airChange?: number;
}

export interface SpaceIdeaFacts {
  areaM2: number;
  window: boolean;
  /** Trips a day passing right by it. */
  passing: number;
  /** Where people sit that can see into it: "the sofa", "the kitchen". */
  seenFrom: string[];
  /** The furniture placed in it. */
  fits: string[];
  /** One plain paragraph on why this spot suits what it's for. */
  why: string;
}

export interface SuggestResult {
  ideas: Idea[];
  /** Why there are none, when there are none. */
  message: string | null;
  /**
   * When nothing worked: the walls of the spots we tried, and why each
   * failed (the rule's own words), for drawing on the plan.
   */
  rejected?: Rejected[];
}

export interface Rejected {
  lines: [Vec, Vec][];
  reason: string;
}

/** Rejected spots shown on the plan, at most. */
const MAX_REJECTED = 30;

const SHOWN = 3;
const MAX_CANDIDATES = 260;
/**
 * Airflow steps for the current plan, and for each idea's walls starting
 * from the current plan's air: a new wall only changes the flow near it.
 */
const BASE_AIR_STEPS = 400;
const AIR_STEPS = 150;
/** The search's sight check is coarser than the heatmap's: 32 rays from every third cell. */
const SEARCH_RAYS = 32;
const SEARCH_STRIDE = 3;
/** A change that doesn't make a room must beat the current plan by this much. */
const MIN_GAIN = 0.02;
/** Split lines are tried this far apart, m. */
const SPLIT_STEP_M = 0.3;
const DOOR_M = 0.9;
/** A door's centre sits this far from the end of its wall, leaving a short return, m. */
const DOOR_END_M = 0.75;
const SLIDES_M = [-0.9, -0.6, -0.3, 0.3, 0.6, 0.9];
/** Corner rooms tried in full per room, the likeliest first. */
const MAX_CORNERS = 30;
interface Candidate extends Omit<Proposal, "builds"> {
  /** For a space: the furniture placed in it. */
  furniture?: Placed[];
  style: Style;
  /** Candidates making the same room in different styles share a zone. */
  zone: string;
  title: string;
  roomName: string;
  /** Room boundaries to add with it: an open screen's gap, or a marked room's edges. */
  dividers: RoomDivider[];
  replacesDividers: string[];
}

/** The request, with how far each spot is from where people walk. */
interface Search extends SuggestRequest {
  /** Distance from a point (drawing units) to the nearest walking route, m. */
  towards: (p: Vec) => number;
}

interface Evaluated {
  g: Grid;
  r: Rooms;
  infos: RoomInfo[];
  scores: RoomScore[];
  air: AirField | null;
  /** Index of the goal's new room, or -1. */
  newRoom: number;
  goals: RoomGoal[];
}

const total = (doc: Doc) => {
  const c = countPanels(doc);
  return c ? Object.values(c.panels).reduce((a, b) => a + b, 0) : 0;
};

export function* suggest(
  req: SuggestRequest,
): Generator<number, SuggestResult, void> {
  const goal = req.space ? goalForSpace(req.space) : GOALS[req.goalId];
  const { doc } = req;
  const scale = doc.scale;
  const g0 = gridFor(doc);
  if (!scale || !g0) return { ideas: [], message: "Set the scale first." };
  const m = (metres: number) => fromMetres(scale, metres);
  const { weights } = goal;

  // The current plan is judged many times; its views are worked out once.
  const views = new Map<Doc, VisField>();
  // And how people walk through each plan, per set of room boundaries.
  const walks = new Map<Doc, Map<string, Circulation>>();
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
    const infos = describeRooms(g, d, r, tags);
    if (goal.id === "open") {
      for (const i of infos) {
        if (i.type !== "living") i.visibility = goal.newRoomVisibility;
      }
    }
    const key = dividers.map((x) => x.id).join(",");
    const byDividers = walks.get(d) ?? new Map<string, Circulation>();
    walks.set(d, byDividers);
    let circ = byDividers.get(key);
    if (!circ) {
      circ = circulation(g, d, r);
      byDividers.set(key, circ);
    }
    const points = guestEyes(g, d, r, infos, circ);
    const seen = exposureField(g, points);
    const shut = doorsShut(g, d);
    const seenShut = shut === g ? null : exposureField(shut, points);
    let vis = views.get(d);
    if (!vis) {
      vis = visibilityField(g, SEARCH_RAYS, SEARCH_STRIDE);
      views.set(d, vis);
    }
    let newRoom = -1;
    if (newTag) {
      const p = toFloor(d, newTag);
      const k = p ? g.at(p.x, p.y) : -1;
      newRoom = k >= 0 ? r.id[k] : -1;
    }
    const scores = roomScores(g, r, vis, air, infos, seen, {
      doc: d,
      seenShut,
    });
    return {
      g,
      r,
      infos,
      scores,
      air,
      newRoom,
      goals: roomGoals(scores, infos, sightChecks(g, d, r, infos, circ)),
    };
  };

  /** The goal's finer score: the layout score for its weights, plus its own rules. */
  const scoreOf = (e: Evaluated, baseAch: number | null) => {
    let s = layoutScore(e.scores, weights);
    const room = e.newRoom >= 0 ? e.scores[e.newRoom] : null;
    if (room && room.stillShare !== null) {
      s -= 0.15 * goal.weights.stillPenalty * room.stillShare;
    }
    if (room && goal.weights.windowSight) {
      if (windowRooms(e.g, req.doc, e.r)[e.newRoom]) {
        s += 0.1 * goal.weights.windowSight;
      }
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
  /**
   * How good a layout is: fewer room goals missed first, then the finer
   * score to break ties. Counted by goals missed rather than met, so a new
   * room isn't a gain just for having goals, and merging two rooms isn't a
   * loss for the goals the room it takes away had met. A goal the new room
   * itself misses (a nursery anyone walking past can see into) counts
   * double: it's the room the user asked for.
   */
  const value = (e: Evaluated, baseAch: number | null) =>
    // The room asked for has to work: its own goals missed count double.
    -e.goals.reduce(
      (n, x) => n + (x.met === false ? (x.room === e.newRoom ? 2 : 1) : 0),
      0,
    ) + scoreOf(e, baseAch);
  /** Each wind's air in `d`; ideas are judged over every wind, as the page's verdicts are. */
  const simulate = (d: Doc, from?: AirField[]) =>
    settleWinds(d, from ? AIR_STEPS : BASE_AIR_STEPS, from);

  // ------------------------------------------------------ rooms to work on
  const base0 = evaluate(doc, req.tags, req.dividers, null, null)!;
  const label = goal.newRoomLabel.toLowerCase();
  // A room big enough to take the new one from: twice its size, or for a
  // sized space, the space plus a usable 4 m² left over.
  const minHost = goal.space
    ? goal.minNewRoomArea + 4
    : 2 * goal.minNewRoomArea;
  let targets: number[] = [];
  // For a space: rooms already the right size, which can simply become it
  // (a bedroom used as the study, or two rooms knocked into one). Never
  // the living room or the room by the front door, a locked room, or a
  // space the plan prints several rooms in.
  const entrance = new Set(
    frontDoorCells(g0, doc, base0.r).map((k) => base0.r.id[k]),
  );
  const asIs = goal.space
    ? base0.scores
        .filter(
          (s) =>
            s.areaM2 >= 0.9 * goal.minNewRoomArea &&
            s.areaM2 <= 1.15 * (goal.maxNewRoomArea ?? Infinity) &&
            !isLocked(s.type) &&
            s.type !== "living" &&
            !entrance.has(s.room) &&
            !base0.infos[s.room]?.planMerged,
        )
        .map((s) => s.room)
    : [];
  let whole: number[] = asIs;
  if (goal.targetRoomOnly) {
    if (req.target) {
      const p = toFloor(doc, req.target);
      const k = p ? g0.at(p.x, p.y) : -1;
      const room = k >= 0 ? base0.r.id[k] : -1;
      if (room < 0) {
        return { ideas: [], message: "Click inside a room to put it there." };
      }
      whole = asIs.filter((x) => x === room);
      if (base0.r.areaM2[room] < minHost && !whole.length) {
        return {
          ideas: [],
          message: `${base0.scores[room].name} is too small for a ${label}: it needs about ${minHost} m² to split. Try a bigger room, or let us find the spot.`,
        };
      }
      if (base0.infos[room]?.planMerged) {
        return {
          ideas: [],
          message: `Your plan shows ${(base0.infos[room].alsoMarked ?? []).join(", ").toLowerCase()} in this one space, so some walls or doors were missed when it was read. Add them with “Fix the flat’s walls”, then try again.`,
        };
      }
      targets = base0.r.areaM2[room] >= minHost ? [room] : [];
    } else {
      const fits = (s: RoomScore) =>
        goal.id === "screen"
          ? ["living", "kitchen", "other"].includes(s.type)
          : !isLocked(s.type);
      targets = base0.scores
        .filter((s) => fits(s) && s.areaM2 >= minHost)
        .map((s) => s.room);
      // A space the plan prints several rooms in is missing walls or doors:
      // ideas there would be guesses, so it waits until the walls are fixed.
      const merged = targets.filter((room) => base0.infos[room]?.planMerged);
      targets = targets.filter((room) => !merged.includes(room));
      if (!targets.length && !whole.length && merged.length) {
        const names = base0.infos[merged[0]].alsoMarked ?? [];
        return {
          ideas: [],
          message: `Your plan shows ${names.join(", ").toLowerCase()} in one space, so some walls or doors were missed when it was read. Add them with “Fix the flat’s walls”, then try again.`,
        };
      }
      if (!targets.length && !whole.length) {
        return {
          ideas: [],
          message: !label
            ? "Pick a room first."
            : goal.space
              ? `No room is big enough for a size ${goal.space.size} ${label}: it needs a room of about ${minHost} m² to take it from. Try a smaller size, or allow knocking down walls.`
              : `No room is big enough for a ${label}: it needs about ${minHost} m² to split.${goal.id === "wfh" ? "" : " Try “Add a home office”, which fits smaller spaces."}`,
        };
      }
    }
  }

  // What the rules compare against.
  const ctx = ruleContext(doc, g0, base0.r, goal, m);
  // A day at home on the plan as it is: how busy and how seen each spot is.
  const maps = dayMaps(g0, doc, base0.r, base0.infos);
  const value0 = value(base0, null);
  const fromRoute = routeDistance(g0, keepClear(g0, ctx.circ, null));
  const search: Search = {
    ...req,
    towards: (p) => {
      const f = toFloor(doc, p);
      const k = f ? g0.at(f.x, f.y) : -1;
      return k >= 0 ? fromRoute[k] : Infinity;
    },
  };
  const stepM = targets.length > 1 ? 0.45 : SPLIT_STEP_M;
  yield 0.05;

  // ---------------------------------------------------------- candidates
  const candidates: Candidate[] = [];
  const add = (c: Candidate) => {
    // A space's kind says how it's built: a room with a door, a nook behind
    // a screen, or an open area only marked out.
    if (goal.styles && c.style !== "change" && !goal.styles.includes(c.style)) {
      return;
    }
    if (candidates.length < MAX_CANDIDATES) candidates.push(c);
  };
  for (const room of whole) {
    const at = anchors(g0, base0.r)[room];
    const p = at && fromFloor(doc, { x: at.x, y: at.z });
    if (!p) continue;
    const name = base0.scores[room].name;
    add({
      doc,
      kind: "close",
      style: "change",
      zone: `whole:${room}`,
      title: `Use ${name} as the ${label}`,
      room,
      roomName: name,
      tag: {
        x: p.x,
        y: p.y,
        type: goal.newRoomType,
        visibility: goal.newRoomVisibility,
        name: goal.newRoomLabel,
      },
      dividers: [],
      replacesDividers: [],
    });
  }
  if (goal.moves.includes("close")) {
    for (const c of closes(doc, g0, base0, goal, search, m)) {
      // A boundary room only needs to fit the new room, not to be split in
      // two; when the user picked a room, only that one.
      if (!req.target || targets.includes(c.room)) add(c);
    }
  }
  for (const room of goal.moves.includes("split") ? targets : []) {
    const name = base0.scores[room].name;
    const { routes, doors } = clearFor(ctx, room);
    const keep = routes.map((v, k) => v | doors[k]);
    for (const c of corners(
      doc,
      g0,
      base0.r,
      room,
      name,
      goal,
      search,
      m,
      keep,
    )) {
      add(c);
    }
    for (const c of splits(
      doc,
      g0,
      base0.r,
      room,
      name,
      goal,
      search,
      m,
      stepM,
      keep,
    )) {
      add(c);
    }
  }
  for (const room of goal.moves.includes("slide") ? targets : []) {
    const name = base0.scores[room].name;
    for (const w of doc.walls) {
      if (w.origin !== "user" || !touches(doc, g0, base0.r, room, w.id)) {
        continue;
      }
      for (const shift of SLIDES_M) {
        const op = slideWall(doc, "edit", w.id, m(shift));
        if (!op.ok) continue;
        add({
          doc: op.doc,
          kind: "slide",
          style: "change",
          zone: `slide:${w.id}:${shift}`,
          title: `Move a wall in ${name} by ${Math.abs(shift)} m`,
          room,
          roomName: name,
          tag: null,
          dividers: [],
          replacesDividers: [],
        });
      }
    }
  }
  if (goal.moves.includes("delete")) {
    for (const w of doc.walls) {
      if (w.origin !== "user") continue;
      const op = deleteWall(doc, "edit", w.id);
      if (!op.ok) continue;
      add({
        doc: op.doc,
        kind: "delete",
        style: "change",
        zone: `delete:${w.id}`,
        title: "Take out a panel wall",
        room: -1,
        roomName: "your home",
        tag: null,
        dividers: [],
        replacesDividers: [],
      });
    }
  }
  if (goal.moves.includes("widen")) {
    for (const o of doc.openings) {
      if (o.origin !== "user" || o.type !== "window") continue;
      for (const extra of [DOOR_M, 2 * DOOR_M]) {
        const op = setOpeningWidth(doc, "edit", o.id, o.width + m(extra));
        if (!op.ok || op.doc === doc) continue;
        add({
          doc: op.doc,
          kind: "widen",
          style: "change",
          zone: `widen:${o.id}:${extra}`,
          title: `Widen a window by ${extra.toFixed(1)} m`,
          room: -1,
          roomName: "your home",
          tag: null,
          dividers: [],
          replacesDividers: [],
        });
      }
    }
  }
  if (!candidates.length) {
    return {
      ideas: [],
      message:
        goal.id === "open"
          ? "There are no panel walls or windows of yours to open up."
          : goal.id === "privacy"
            ? "This room has no open side marked yet. Draw a room boundary across its opening first, then try again."
            : goal.id === "screen"
              ? "Draw a room boundary where your kitchen ends, then try again: we build the screen along it."
              : `We couldn’t fit a ${label} here. Try another room, or draw a room boundary if a room is missing.`,
    };
  }

  // ------------------------------------------------------ stage 1: sight
  // Each zone is one room in up to five styles. Rank zones by their first
  // style that passes the rules, then score every style of the best few.
  type Scored = { c: Candidate; e: Evaluated; s: number };
  /** Why candidates failed the rules, and how often. */
  const reasons = new Map<string, number>();
  /** Why the last candidate judged failed, if it did. */
  let failed: string | null = null;
  const judge = (c: Candidate): Scored | null => {
    failed = null;
    const dividers = [...req.dividers, ...c.dividers];
    const g = gridFor(c.doc);
    if (!g) return null;
    const r = rooms(g, dividerCells(g, c.doc, dividers));
    const proposal: Proposal = { ...c, builds: c.style !== "mark" };
    const why = checkLayout(proposal, g, r, ctx);
    if (why) {
      reasons.set(why, (reasons.get(why) ?? 0) + 1);
      failed = why;
      return null;
    }
    // The rules work out the new room; keep it with the candidate.
    c.tag = proposal.tag;
    c.roomCells = proposal.roomCells;
    c.roomArea = proposal.roomArea;
    c.roomLit = proposal.roomLit;
    // A space has to fit what it's for: its furniture, clear of walking
    // routes and the floor in front of doors.
    if (goal.space && c.roomCells) {
      const { routes, doors } = clearFor(ctx, c.room);
      const blocked = routes.map((v, k) => v | doors[k]);
      const sets = furnitureFor(goal.space);
      c.furniture = undefined;
      for (const set of sets) {
        const placed = fit(g, c.roomCells, set, blocked);
        if (placed) {
          c.furniture = placed;
          break;
        }
      }
      if (!c.furniture) {
        const why = `would be too tight for a ${sets[0].map((id) => PIECES[id].label.toLowerCase()).join(" and ")}`;
        reasons.set(why, (reasons.get(why) ?? 0) + 1);
        failed = why;
        return null;
      }
    }
    const tags = c.tag ? [c.tag, ...req.tags] : req.tags;
    const e = evaluate(c.doc, tags, dividers, null, c.tag);
    if (!e) return null;
    return { c, e, s: value(e, null) - value0 };
  };
  const byZone = new Map<string, Candidate[]>();
  for (const c of candidates) {
    const list = byZone.get(c.zone) ?? [];
    list.push(c);
    byZone.set(c.zone, list);
  }
  const makesRoom = (c: Candidate) => c.kind === "split" || c.kind === "close";
  const firsts: { list: Candidate[]; rep: Scored }[] = [];
  const rejected: Rejected[] = [];
  let looked = 0;
  for (const list of byZone.values()) {
    let why: string | null = null;
    let passed = false;
    for (const c of list) {
      // A new room has to be buildable: only marking it isn't an idea
      // worth showing (marking is still offered with the built ways).
      if (
        c.kind === "split" &&
        c.style === "mark" &&
        !goal.styles?.includes("mark")
      ) {
        break;
      }
      const x = judge(c);
      if (x) {
        firsts.push({ list, rep: x });
        passed = true;
        break;
      }
      why ??= failed;
    }
    if (!passed && why && list[0].lines) {
      rejected.push({ lines: list[0].lines, reason: why });
    }
    yield 0.05 + 0.45 * (++looked / byZone.size);
  }
  if (!firsts.length) {
    // Each reason, most common first, with how many spots it ruled out.
    const counts = [...reasons.keys()]
      .map((why) => ({
        why,
        n: rejected.filter((x) => x.reason === why).length,
      }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n);
    const list = counts
      .slice(0, 3)
      .map((x) => `${x.n} spot${x.n > 1 ? "s" : ""} ${x.why}`)
      .join("; ");
    const where =
      goal.id === "privacy"
        ? "Try moving the room boundary."
        : goal.space
          ? `Try a smaller size${req.hack ? "" : ", or allow knocking down walls"}.`
          : "Draw a room boundary where you'd like it, or pick another room.";
    return {
      ideas: [],
      message: list
        ? `Nothing we tried works here: ${list}. They're dashed on the plan. ${where}`
        : `Nothing we tried works here. ${where}`,
      rejected: rejected
        .sort(
          (a, b) =>
            counts.findIndex((x) => x.why === a.reason) -
            counts.findIndex((x) => x.why === b.reason),
        )
        .slice(0, MAX_REJECTED),
    };
  }
  firsts.sort((a, b) => b.rep.s - a.rep.s);
  // Different rooms, not the same room nudged along.
  // A room mostly inside another is the same spot, a little bigger or smaller.
  const similar = (a: Candidate, b: Candidate) =>
    a.room === b.room &&
    !!a.roomCells &&
    !!b.roomCells &&
    Math.max(
      overlap(a.roomCells, b.roomCells),
      overlap(b.roomCells, a.roomCells),
    ) > 0.7;
  const picked: typeof firsts = [];
  // For a space: up to three different options, each the best at something
  // the user can check (the quietest, the one in view, the brightest, the
  // fewest panels), rather than the top three of one score.
  const badges = new Map<(typeof firsts)[number], string>();
  /** How far a room's middle is from where the user clicked, m. */
  const pointed = req.target && toFloor(doc, req.target);
  const fromPoint = (cells: Uint8Array | undefined) => {
    if (!pointed || !cells) return 0;
    let [sx, sz, n] = [0, 0, 0];
    cells.forEach((on, k) => {
      if (!on) return;
      const c = cellCentre(g0, k);
      sx += c.x;
      sz += c.z;
      n++;
    });
    return n ? Math.hypot(sx / n - pointed.x, sz / n - pointed.y) : Infinity;
  };
  if (goal.space) {
    const purpose = goal.space.purpose;
    const facts = new Map(
      firsts.map((f) => [
        f,
        {
          ...spaceFacts(g0, maps, f.rep.c.roomCells ?? new Uint8Array(g0.n)),
          lit: !!f.rep.c.roomLit,
          panels: total(f.rep.c.doc) - total(doc),
          near: fromPoint(f.rep.c.roomCells),
        },
      ]),
    );
    type Facts = {
      passing: number;
      seenFrom: string[];
      lit: boolean;
      panels: number;
      near: number;
    };
    /**
     * Add the option best at something, among those not like one already
     * shown, if it really is good at it (`earns`): a "Brightest" option
     * has a window, a "Fewest panels" one uses fewer than those shown.
     */
    const best = (
      badge: string,
      better: (a: Facts, b: Facts) => number,
      earns: (f: Facts) => boolean = () => true,
    ) => {
      const pool = firsts.filter(
        (f) =>
          !picked.some((p) => similar(p.rep.c, f.rep.c)) &&
          earns(facts.get(f)!),
      );
      if (!pool.length) return;
      const top = pool.reduce((a, b) =>
        better(facts.get(b)!, facts.get(a)!) < 0 ? b : a,
      );
      picked.push(top);
      badges.set(top, badge);
    };
    const quieter = (a: Facts, b: Facts) => a.passing - b.passing;
    const inView = (a: Facts, b: Facts) =>
      b.seenFrom.length - a.seenFrom.length;
    const cheaper = (a: Facts, b: Facts) => a.panels - b.panels;
    const lit = (f: Facts) => f.lit;
    // Where the user pointed comes first.
    if (req.target) best("Where you pointed", (a, b) => a.near - b.near);
    if (purpose === "kids") {
      best("Most in view", inView, (f) => f.seenFrom.length > 0);
    } else if (purpose === "exercise" || purpose === "chill") {
      best("Brightest", quieter, lit);
    } else {
      best("Quietest", quieter);
    }
    if (purpose === "work" || purpose === "sleep" || purpose === "guests") {
      best("Brightest", quieter, lit);
    }
    if (goal.space.kind !== "open") {
      const fewest = Math.min(...picked.map((p) => facts.get(p)!.panels));
      best("Fewest panels", cheaper, (f) => f.panels < fewest);
    }
    // At least one option, whatever it's best at.
    if (!picked.length) best("Best fit", () => 0);
    // More, when a bigger search asks for them (to combine spaces).
    while (picked.length < (req.options ?? 0)) {
      const before = picked.length;
      best("Also fits", () => 0);
      if (picked.length === before) break;
    }
  }
  for (const f of goal.space ? [] : firsts) {
    if (!makesRoom(f.rep.c) && f.rep.s <= -0.05) continue;
    if (
      picked.some(
        (p) =>
          similar(p.rep.c, f.rep.c) ||
          (p.rep.c.title === f.rep.c.title &&
            Math.abs((p.rep.c.roomArea ?? 0) - (f.rep.c.roomArea ?? 0)) < 0.5),
      )
    ) {
      continue;
    }
    picked.push(f);
    if (picked.length === SHOWN) break;
  }
  if (!picked.length) {
    return {
      ideas: [],
      message:
        "Your plan already does this well: no change we tried scored better.",
    };
  }
  // Every style of the chosen rooms; for each style, the better end.
  const zoneBadge = picked.map((p) => badges.get(p));
  const shownZones: { styles: Map<Style, Scored> }[] = [];
  for (const [n, f] of picked.entries()) {
    const styles = new Map<Style, Scored>([[f.rep.c.style, f.rep]]);
    for (const c of f.list) {
      if (c === f.rep.c) continue;
      const x = judge(c);
      if (!x) continue;
      const held = styles.get(c.style);
      if (!held || x.s > held.s) styles.set(c.style, x);
    }
    shownZones.push({ styles });
    yield 0.5 + 0.15 * ((n + 1) / picked.length);
  }

  // ------------------------------------------------------- stage 2: air
  const given = req.baseAir;
  const baseWinds = req.skipAir
    ? null
    : given?.every((f) => f.nx === g0.nx && f.nz === g0.nz)
      ? given
      : simulate(doc);
  const baseField = baseWinds && combineWinds(baseWinds);
  const baseAch = baseField?.ach ?? null;
  // Every style is compared with the plan as it is, with its air.
  const plan = evaluate(doc, req.tags, req.dividers, baseField, null)!;
  yield 0.7;
  const ideas: Idea[] = [];
  const steps = shownZones.reduce((n, z) => n + z.styles.size, 0);
  let done = 0;
  for (const [n, z] of shownZones.entries()) {
    const variants: Variant[] = [];
    const evaluated = new Map<Style, Evaluated>();
    let first: Candidate | null = null;
    for (const style of ["door", "screen", "mark", "change"] as const) {
      const x = z.styles.get(style);
      if (!x) continue;
      const { c } = x;
      first ??= c;
      const tags = c.tag ? [c.tag, ...req.tags] : req.tags;
      const dividers = [...req.dividers, ...c.dividers];
      // Marking a room builds nothing, so its air is the plan's own.
      const air =
        style === "mark" || !baseWinds
          ? baseField
          : combineWinds(simulate(c.doc, baseWinds));
      const e = evaluate(c.doc, tags, dividers, air, c.tag)!;
      evaluated.set(style, e);
      const parts = {
        sight: sight(e) - sight(plan),
        air: airPart(e) - airPart(plan),
      };
      const goals = flipped(plan.goals, e.goals);
      const before = new Set(doc.walls.map((w) => w.id));
      const after = new Set(c.doc.walls.map((w) => w.id));
      variants.push({
        style,
        doc: c.doc,
        delta: value(e, baseAch) - value(plan, baseAch),
        parts,
        goals,
        why: explain(goal, c, parts),
        newWallIds: c.doc.walls
          .filter((w) => w.origin === "user" && !before.has(w.id))
          .map((w) => w.id),
        removedWallIds: doc.walls
          .filter((w) => w.origin === "user" && !after.has(w.id))
          .map((w) => w.id),
        panelsDelta: total(c.doc) - total(doc),
        tag: c.tag,
        dividers: c.dividers,
        replacesDividers: c.replacesDividers,
      });
      yield 0.7 + 0.3 * (++done / steps);
    }
    if (!first || !variants.length) continue;
    // A new room the user asked us to make is recommended built (a wall or
    // a screen); just marking it stays on offer.
    const built = variants.filter((v) => v.style !== "mark");
    const pool = first.kind === "split" && built.length ? built : variants;
    const top = pool.reduce((a, b) => (b.delta > a.delta ? b : a));
    if (!makesRoom(first) && top.delta < MIN_GAIN) continue;
    const at = first.tag ?? null;
    ideas.push({
      id: `i${n}`,
      goalId: goal.id,
      title: first.title,
      room:
        first.roomCells && at
          ? {
              cells: first.roomCells,
              nx: g0.nx,
              nz: g0.nz,
              cell: g0.cell,
              x0: g0.minX,
              z0: g0.minZ,
              areaM2: first.roomArea ?? 0,
              hasWindow: !!first.roomLit,
              name: goal.id === "privacy" ? first.roomName : goal.newRoomLabel,
              labelAt: { x: at.x, y: at.y },
            }
          : null,
      styles: variants,
      recommended: top.style,
      ...(goal.space && first.furniture && first.roomCells
        ? (() => {
            // How busy it is around it: the plan as it is (its own trips
            // aren't passers-by). Who can see in: the plan with it built.
            const f = spaceFacts(g0, maps, first.roomCells);
            const e = evaluated.get(top.style);
            const seenFrom =
              e && e.newRoom >= 0
                ? spaceFacts(
                    e.g,
                    dayMaps(e.g, top.doc, e.r, e.infos),
                    Uint8Array.from(e.r.id, (id) => (id === e.newRoom ? 1 : 0)),
                  ).seenFrom
                : f.seenFrom;
            const fits = first.furniture.map((p) => p.piece.label);
            return {
              furniture: first.furniture,
              badge: zoneBadge[n],
              facts: {
                areaM2: first.roomArea ?? 0,
                window: !!first.roomLit,
                passing: f.passing,
                seenFrom,
                fits,
                why: whyHere(goal.space, {
                  window: !!first.roomLit,
                  passing: f.passing,
                  seenFrom,
                }),
              },
            };
          })()
        : {}),
    });
  }
  // Best first, by the recommended style's score with the air included; a
  // space's options stay in the order of what each is best at.
  const scoreOfIdea = (i: Idea) =>
    i.styles.find((v) => v.style === i.recommended)?.delta ?? 0;
  if (!goal.space) ideas.sort((a, b) => scoreOfIdea(b) - scoreOfIdea(a));
  return {
    ideas,
    message: ideas.length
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

/** Share of `a`'s cells that are also in `b`. */
function overlap(a: Uint8Array, b: Uint8Array) {
  let both = 0;
  let count = 0;
  for (let k = 0; k < a.length; k++) {
    if (!a[k]) continue;
    count++;
    if (b[k]) both++;
  }
  return count ? both / count : 0;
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
  const op = addWall(doc, "user", { from: p, to: q, thickness });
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
 * Every style for a room's new walls (one straight piece, or two meeting in
 * an L): a wall with a door near either end of the longest piece, an open
 * screen whose longest piece stops a door's width short of either end (the
 * gap closed with a room boundary for the analysis, so it still counts as a
 * room), and just marking it with boundaries.
 */
function* styles(
  doc: Doc,
  segs: [Vec, Vec][],
  base: Omit<Candidate, "doc" | "style" | "dividers" | "title">,
  title: string,
  req: Search,
  m: (metres: number) => number,
  /** The line is a boundary the user already drew (when closing one off). */
  existing: boolean,
): Generator<Candidate> {
  const main = segs.reduce(
    (best, s, i) =>
      dist(s[0], s[1]) > dist(segs[best][0], segs[best][1]) ? i : best,
    0,
  );
  const [A, B] = segs[main];
  base = { ...base, lines: segs };
  const build = (p: Vec, q: Vec, door: "p" | "q" | null) => {
    let d: Doc | null = doc;
    for (const [i, seg] of segs.entries()) {
      if (!d) return null;
      d =
        i === main
          ? panelWall(d, p, q, req.thickness, door, m)
          : panelWall(d, seg[0], seg[1], req.thickness, null, m);
    }
    return d;
  };
  // The door, or the screen's gap, goes at the end that opens onto where
  // people walk; the other end only if that one can't be built.
  const nearA =
    req.towards(toward(A, B, m(DOOR_END_M))) <=
    req.towards(toward(B, A, m(DOOR_END_M)));
  for (const door of nearA ? (["p", "q"] as const) : (["q", "p"] as const)) {
    const built = build(A, B, door);
    if (built) {
      yield { ...base, doc: built, style: "door", dividers: [], title };
      break;
    }
  }
  const gap = m(DOOR_M) + req.thickness;
  if (dist(A, B) > gap + m(1)) {
    for (const shortAtA of nearA ? [true, false] : [false, true]) {
      const free = shortAtA ? toward(A, B, gap) : toward(B, A, gap);
      const built = shortAtA ? build(free, B, null) : build(A, free, null);
      if (!built) continue;
      yield {
        ...base,
        doc: built,
        style: "screen",
        dividers: existing
          ? []
          : [{ id: "suggested-gap", a: free, b: shortAtA ? A : B }],
        title,
      };
      break;
    }
  }
  yield {
    ...base,
    doc,
    style: "mark",
    dividers: existing
      ? []
      : segs.map(([a, b], i) => ({ id: `suggested-${i}`, a, b })),
    replacesDividers: [],
    title,
  };
}

const CORNER_NAMES = {
  "-1,-1": "north-west",
  "1,-1": "north-east",
  "-1,1": "south-west",
  "1,1": "south-east",
} as const;

/**
 * Rooms in a corner of a room, made with up to two new walls meeting in an
 * L: say a bedroom corner of an open living room. The inner lines snap to
 * where existing walls end (so a stub of wall is carried on, not doubled),
 * or step every 0.45 m. A new wall only fills the part of its line no
 * existing wall already covers.
 */
function* corners(
  doc: Doc,
  g: Grid,
  r: Rooms,
  room: number,
  roomName: string,
  goal: GoalPreset,
  req: Search,
  m: (metres: number) => number,
  /** Floor that must stay clear: walking routes and door approaches. */
  keep: Uint8Array,
): Generator<Candidate> {
  const nodes = nodeMap(doc);
  const walls = doc.walls.flatMap((w) => {
    const a = nodes.get(w.from);
    const b = nodes.get(w.to);
    return a && b ? [{ w, a, b }] : [];
  });
  // The room's cells in drawing units, whether each must stay clear, and
  // whether it's beside a window.
  const windows = new Set(
    doc.openings.filter((o) => o.type === "window").map((o) => o.id),
  );
  const pts: (Vec & { i: number; j: number; clear: boolean; lit: boolean })[] =
    [];
  for (let k = 0; k < g.n; k++) {
    if (r.id[k] !== room) continue;
    const i = k % g.nx;
    const j = (k - i) / g.nx;
    const p = fromFloor(doc, {
      x: g.minX + (i + 0.5) * g.cell,
      y: g.minZ + (j + 0.5) * g.cell,
    });
    let lit = false;
    for (let e = k * 4; e < k * 4 + 4; e++) {
      const n = g.nb[e];
      if (n >= 0 && g.gate[n] >= 0 && windows.has(g.gates[g.gate[n]])) {
        lit = true;
      }
    }
    if (p) pts.push({ ...p, i, j, clear: !!keep[k], lit });
  }
  if (!pts.length) return;
  const cellM2 = g.cell * g.cell;
  const [x0, x1] = [
    Math.min(...pts.map((p) => p.x)),
    Math.max(...pts.map((p) => p.x)),
  ];
  const [y0, y1] = [
    Math.min(...pts.map((p) => p.y)),
    Math.max(...pts.map((p) => p.y)),
  ];
  // Room for the new wall too, so the room is still wide enough once it stands.
  const short = m(goal.minShortM || 1.8) + req.thickness + m(0.1);
  // Inner lines: in line with the existing walls (carrying on a wall that
  // ends inside the room, or lining up with one), then every 15 cm.
  const lines = (lo: number, hi: number, axis: "x" | "y") => {
    const snapped = walls
      .flatMap(({ a, b }) => [a[axis], b[axis]])
      .filter((v) => v > lo + short && v < hi - short);
    const stepped: number[] = [];
    for (let v = lo + short; v < hi - short; v += m(0.15)) stepped.push(v);
    const all: { v: number; snapped: boolean }[] = [];
    for (const v of snapped) {
      if (all.every((u) => Math.abs(u.v - v) > m(0.05))) {
        all.push({ v, snapped: true });
      }
    }
    for (const v of stepped) {
      if (all.every((u) => Math.abs(u.v - v) > m(0.07))) {
        all.push({ v, snapped: false });
      }
    }
    return all;
  };
  const xs = lines(x0, x1, "x");
  const ys = lines(y0, y1, "y");
  const roomArea = r.areaM2[room];

  /** The nearest wall or boundary from `from` going `dir` along `axis`, crossing the line at `at`. */
  const reach = (axis: "x" | "y", at: number, from: number, dir: 1 | -1) => {
    let best: number | null = null;
    const consider = (a: Vec, b: Vec) => {
      // A wall across the path: running along the other axis.
      const other = axis === "x" ? "y" : "x";
      if (Math.abs(a[axis] - b[axis]) > AXIS_EPS) return;
      const [s0, s1] = [
        Math.min(a[other], b[other]),
        Math.max(a[other], b[other]),
      ];
      if (at < s0 - EPS || at > s1 + EPS) return;
      const pos = a[axis];
      if ((pos - from) * dir <= EPS) return;
      if (best === null || (pos - best) * dir < 0) best = pos;
    };
    for (const { a, b } of walls) consider(a, b);
    for (const d of req.dividers) consider(d.a, d.b);
    if (best === null) return null;
    // The wall must be where the room itself ends: walking from `from`, the
    // room's floor runs out at it, not at a gap into another room first.
    const step = m(g.cell / 2);
    let pos = from;
    for (;;) {
      const next = pos + dir * step;
      const p = axis === "x" ? { x: next, y: at } : { x: at, y: next };
      const f = toFloor(doc, p);
      const k = f ? g.at(f.x, f.y) : -1;
      // Walls along the line (a stub it carries on) don't stop it.
      if (k < 0 || (!g.solid[k] && r.id[k] !== room)) break;
      pos = next;
      if ((best - pos) * dir < 0) break;
    }
    return Math.abs(best - pos) <= m(0.4) ? (best as number) : null;
  };

  /** The part of a line from p to q that no existing wall already covers, if one piece. */
  const uncovered = (p: Vec, q: Vec): [Vec, Vec] | null | "covered" => {
    const along = Math.abs(p.x - q.x) > Math.abs(p.y - q.y) ? "x" : "y";
    const other = along === "x" ? "y" : "x";
    let lo = Math.min(p[along], q[along]);
    let hi = Math.max(p[along], q[along]);
    for (const { a, b } of walls) {
      if (Math.abs(a[other] - p[other]) > AXIS_EPS) continue;
      if (Math.abs(b[other] - p[other]) > AXIS_EPS) continue;
      const [s0, s1] = [
        Math.min(a[along], b[along]),
        Math.max(a[along], b[along]),
      ];
      if (s1 <= lo + EPS || s0 >= hi - EPS) continue;
      if (s0 <= lo + EPS && s1 >= hi - EPS) return "covered";
      if (s0 <= lo + EPS) lo = s1;
      else if (s1 >= hi - EPS) hi = s0;
      else return null; // covered in the middle: two pieces, skip
    }
    if (hi - lo < m(0.3)) return "covered";
    const at = (v: number): Vec =>
      along === "x" ? { x: v, y: p.y } : { x: p.x, y: v };
    return [at(lo), at(hi)];
  };

  // Every corner room the lines make, checked roughly on the plan as it is:
  // big enough, a plain shape, clear of where people walk and the space in
  // front of doors, with a window if it needs one. Then the likeliest first.
  const ideal = goal.maxNewRoomArea
    ? (goal.minNewRoomArea + goal.maxNewRoomArea) / 2
    : goal.minNewRoomArea * 1.3;
  const found: {
    X: number;
    Y: number;
    sx: 1 | -1;
    sy: 1 | -1;
    area: number;
    rank: number;
  }[] = [];
  for (const sx of [-1, 1] as const) {
    for (const sy of [-1, 1] as const) {
      for (const X of xs) {
        for (const Y of ys) {
          let cells = 0;
          let blocked = false;
          let lit = false;
          let [i0, i1, j0, j1] = [Infinity, -1, Infinity, -1];
          for (const p of pts) {
            if ((p.x - X.v) * sx <= 0 || (p.y - Y.v) * sy <= 0) continue;
            if (p.clear) {
              blocked = true;
              break;
            }
            cells++;
            lit ||= p.lit;
            [i0, i1, j0, j1] = [
              Math.min(i0, p.i),
              Math.max(i1, p.i),
              Math.min(j0, p.j),
              Math.max(j1, p.j),
            ];
          }
          if (blocked || !cells) continue;
          const area = cells * cellM2;
          if (
            area < goal.minNewRoomArea ||
            area > MAX_SHARE * roomArea ||
            (goal.maxNewRoomArea && area > 1.15 * goal.maxNewRoomArea)
          ) {
            continue;
          }
          if (goal.needsWindow && !lit) continue;
          const box = (i1 - i0 + 1) * (j1 - j0 + 1);
          if (cells < 0.85 * box) continue;
          const [w, h] = [(i1 - i0 + 1) * g.cell, (j1 - j0 + 1) * g.cell];
          const rank =
            (X.snapped ? 1 : 0) +
            (Y.snapped ? 1 : 0) +
            Math.min(w, h) / Math.max(w, h) -
            Math.abs(area - ideal) / ideal;
          found.push({ X: X.v, Y: Y.v, sx, sy, area, rank });
        }
      }
    }
  }
  found.sort((a, b) => b.rank - a.rank);
  let made = 0;
  for (const { X, Y, sx, sy, area } of found) {
    if (made >= MAX_CORNERS) return;
    const name = CORNER_NAMES[`${sx},${sy}`];
    // The wall along Y runs from X out to the corner side; the wall along
    // X runs from Y out to the corner side.
    const hEnd = reach("x", Y, X, sx);
    const vEnd = reach("y", X, Y, sy);
    if (hEnd === null || vEnd === null) continue;
    const corner = { x: X, y: Y };
    const hPiece = uncovered(corner, { x: hEnd, y: Y });
    const vPiece = uncovered(corner, { x: X, y: vEnd });
    if (hPiece === null || vPiece === null) continue;
    const segs = [hPiece, vPiece].filter(
      (s): s is [Vec, Vec] => s !== "covered",
    );
    if (!segs.length) continue;
    made++;
    yield* styles(
      doc,
      segs,
      {
        kind: "split",
        zone: `corner:${room}:${name}:${Math.round(X)}:${Math.round(Y)}`,
        room,
        roomName,
        tag: null,
        replacesDividers: [],
        expectArea: area,
      },
      `${goal.newRoomLabel} in the ${name} corner of ${roomName}`,
      req,
      m,
      false,
    );
  }
}

/**
 * Rooms where the user drew a boundary: the boundary already says where one
 * room ends, so a panel wall there (or a screen, or just naming the room)
 * makes it the goal's room. For "make more private", only the room asked
 * about, keeping its own type and wishes.
 */
function* closes(
  doc: Doc,
  g: Grid,
  base: Evaluated,
  goal: GoalPreset,
  req: Search,
  m: (metres: number) => number,
): Generator<Candidate> {
  const { r, scores, infos } = base;
  const entrance = new Set(frontDoorCells(g, doc, r).map((k) => r.id[k]));
  const fits = (room: number) => {
    if (room < 0 || r.areaM2[room] < goal.minNewRoomArea) return false;
    if (goal.id === "privacy") return true;
    if (entrance.has(room)) return false;
    const type = scores[room].type;
    return goal.id === "screen"
      ? ["kitchen", "other"].includes(type)
      : type !== "living" && !isLocked(type);
  };
  const centres = anchors(g, r);
  const roomAt = (p: Vec) => {
    const f = toFloor(doc, p);
    const k = f ? g.at(f.x, f.y) : -1;
    return k >= 0 ? r.id[k] : -1;
  };
  // Every boundary each room has: a room marked off with an L of two
  // boundaries is walled along both, not left open on one side.
  const byRoom = new Map<number, RoomDivider[]>();
  for (const d of req.dividers) {
    const len = dist(d.a, d.b);
    if (len < EPS) continue;
    const mid = { x: (d.a.x + d.b.x) / 2, y: (d.a.y + d.b.y) / 2 };
    const off = m(3 * g.cell);
    const n = { x: -(d.b.y - d.a.y) / len, y: (d.b.x - d.a.x) / len };
    for (const s of [1, -1]) {
      const room = roomAt({
        x: mid.x + n.x * off * s,
        y: mid.y + n.y * off * s,
      });
      if (room < 0) continue;
      const list = byRoom.get(room) ?? [];
      if (!list.includes(d)) list.push(d);
      byRoom.set(room, list);
    }
  }
  for (const [room, ds] of byRoom) {
    if (!fits(room)) continue;
    if (ds.every((d) => dist(d.a, d.b) < m(1.2))) continue;
    const roomName = scores[room].name;
    const at = fromFloor(doc, { x: centres[room].x, y: centres[room].z });
    if (!at) continue;
    const info = infos[room];
    const tag: RoomTag =
      goal.id === "privacy"
        ? { x: at.x, y: at.y, type: info.type, visibility: info.visibility }
        : {
            x: at.x,
            y: at.y,
            type: goal.newRoomType,
            visibility: goal.newRoomVisibility,
            name: goal.newRoomLabel,
          };
    const title =
      goal.id === "privacy"
        ? `More privacy for ${roomName}`
        : goal.id === "screen"
          ? `Screen off ${roomName} from the living room`
          : `Use ${roomName} as the ${goal.newRoomLabel.toLowerCase()}`;
    yield* styles(
      doc,
      ds.map((d): [Vec, Vec] => [d.a, d.b]),
      {
        kind: "close",
        zone: `close:${ds.map((d) => d.id).join("+")}:${room}`,
        room,
        roomName,
        tag,
        replacesDividers: ds.map((d) => d.id),
      },
      title,
      req,
      m,
      true,
    );
  }
}

/**
 * Straight partitions across the room, both ways, from a fifth to four
 * fifths of the way: each from the wall on one side to the wall (or the
 * user's room boundary) on the other, in every style.
 */
function* splits(
  doc: Doc,
  g: Grid,
  r: Rooms,
  room: number,
  roomName: string,
  goal: GoalPreset,
  req: Search,
  m: (metres: number) => number,
  stepM: number,
  /** Floor that must stay clear: walking routes and door approaches. */
  keep: Uint8Array,
): Generator<Candidate> {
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
  const title = `${goal.newRoomLabel} in part of ${roomName}`;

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
      // A wall across where people walk, or in front of a door, never works.
      if (cells.some((k) => keep[k])) continue;
      const mid = cells[cells.length >> 1];
      const mi = mid % g.nx;
      const mj = (mid - mi) / g.nx;
      const at = fromFloor(doc, {
        x: g.minX + (mi + 0.5) * g.cell,
        y: g.minZ + (mj + 0.5) * g.cell,
      });
      if (!at) continue;
      // The nearest wall or user boundary on each side, met square on.
      let before: { pos: number; id: string | null } | null = null;
      let after: { pos: number; id: string | null } | null = null;
      const consider = (a: Vec, b: Vec, id: string | null) => {
        const across = vertical
          ? Math.abs(a.y - b.y) <= AXIS_EPS
          : Math.abs(a.x - b.x) <= AXIS_EPS;
        if (!across) return;
        const along = vertical ? at.x : at.y;
        const [s0, s1] = vertical
          ? [Math.min(a.x, b.x), Math.max(a.x, b.x)]
          : [Math.min(a.y, b.y), Math.max(a.y, b.y)];
        if (along < s0 + EPS || along > s1 - EPS) return;
        const pos = vertical ? a.y : a.x;
        const here = vertical ? at.y : at.x;
        if (pos < here && (!before || pos > before.pos)) before = { pos, id };
        if (pos > here && (!after || pos < after.pos)) after = { pos, id };
      };
      for (const { w, a, b } of walls) consider(a, b, w.id);
      for (const d of req.dividers) consider(d.a, d.b, null);
      const [lo2, hi2] = [before, after] as [
        { pos: number; id: string | null } | null,
        { pos: number; id: string | null } | null,
      ];
      if (!lo2 || !hi2) continue;
      const point = (pos: number): Vec =>
        vertical ? { x: at.x, y: pos } : { x: pos, y: at.y };
      // The walls it meets must be where the room's own floor ends, not past
      // a gap into the next room.
      const edgeAt = (dir: 1 | -1) => {
        const step = m(g.cell / 2);
        let pos = vertical ? at.y : at.x;
        for (;;) {
          const f = toFloor(doc, point(pos + dir * step));
          const k = f ? g.at(f.x, f.y) : -1;
          if (k < 0 || (!g.solid[k] && r.id[k] !== room)) return pos;
          pos += dir * step;
          if (Math.abs(pos - (vertical ? at.y : at.x)) > m(30)) return pos;
          if (g.solid[k] && dir * (pos - (dir < 0 ? lo2.pos : hi2.pos)) >= 0) {
            return pos;
          }
        }
      };
      if (
        Math.abs(edgeAt(-1) - lo2.pos) > m(0.4) ||
        Math.abs(edgeAt(1) - hi2.pos) > m(0.4)
      ) {
        continue;
      }
      yield* styles(
        doc,
        [[point(lo2.pos), point(hi2.pos)]],
        {
          kind: "split",
          zone: `split:${room}:${vertical ? "v" : "h"}:${c}`,
          room,
          roomName,
          tag: null,
          replacesDividers: [],
        },
        title,
        req,
        m,
        false,
      );
    }
  }
}

/**
 * Why a spot suits a space, in plain words from its facts: how many trips a
 * day pass by (quiet for sleep and work), who can see into it (handy for
 * kids, not for a bedroom), and whether it has a window.
 */
export function whyHere(
  space: Space,
  f: { window: boolean; passing: number; seenFrom: string[] },
) {
  const trips =
    f.passing <= 2
      ? `Quiet: hardly anyone walks past (about ${f.passing} trips a day).`
      : f.passing <= 6
        ? `About ${f.passing} trips a day pass by.`
        : `Busy: about ${f.passing} trips a day pass by, so expect noise.`;
  const seen = f.seenFrom.length
    ? `Seen from ${f.seenFrom.join(" and ")}.`
    : "Out of view of the sofa, the table and the kitchen.";
  const light = f.window
    ? "By a window for daylight and breeze."
    : "No window of its own.";
  switch (space.purpose) {
    case "kids":
      return [
        f.seenFrom.length
          ? `You can keep an eye on it from ${f.seenFrom.join(" and ")}.`
          : "Out of view of the sofa and the kitchen, so harder to keep an eye on.",
        light,
      ].join(" ");
    case "exercise":
    case "chill":
      return [light, trips].join(" ");
    default:
      return [trips, seen, light].join(" ");
  }
}

/** One plain sentence on what a style gives, and what it costs. */
function explain(
  goal: GoalPreset,
  c: Candidate,
  parts: { sight: number; air: number },
) {
  const air =
    parts.air >= -0.01
      ? "and keeps the breeze flowing"
      : "though it gets a little less breeze";
  const smaller =
    parts.sight < -0.02 && c.kind === "split"
      ? ` ${c.roomName} will feel a little smaller.`
      : "";
  const label =
    goal.id === "privacy" ? c.roomName : goal.newRoomLabel.toLowerCase();
  const the = goal.id === "privacy" ? "" : "the ";
  if (goal.id === "screen") {
    switch (c.style) {
      case "door":
        return `A wall with a door hides the kitchen completely, ${air}.${smaller}`;
      case "screen":
        return `A screen hides cooking mess from the living room, ${air}.${smaller}`;
      case "mark":
        return "Marks out the kitchen. Nothing is built, so it stays in view.";
    }
  }
  switch (c.style) {
    case "door":
      return `A wall with a door makes ${the}${label} fully private, ${air}.${smaller} The door opens onto the way through, and every route and door stays clear.`;
    case "screen":
      return `An open screen gives ${the}${label} some privacy and an easy way in, ${air}.${smaller} Every route and door stays clear.`;
    case "mark":
      return `Names this space as ${the}${label}. Nothing is built, so it stays open to the living room.`;
    case "change":
      switch (c.kind) {
        case "close":
          return `Uses ${c.roomName} as it is: nothing to build, ${air}.`;
        case "slide":
          return `More space where it’s needed in ${c.roomName}, ${air}.`;
        case "delete":
          return `Opens up your home so it feels bigger and brighter, ${air}.`;
        default:
          return `A wider window brings in more light and view, ${air}.`;
      }
  }
}

/** Labels of the room goals met after a change and not before, and the other way round. */
function flipped(before: RoomGoal[], after: RoomGoal[]) {
  const met = (gs: RoomGoal[]) =>
    new Set(gs.filter((g) => g.met).map((g) => g.label));
  const was = met(before);
  const now = met(after);
  return {
    gained: [...now].filter((l) => !was.has(l)),
    lost: [...was].filter((l) => !now.has(l)),
  };
}
