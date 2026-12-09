import { gridFor, type AirField, type Grid } from "./airflow";
import { dividerCells, rooms, type Rooms } from "./analysis";
import { circulation, walkDistance } from "./circulation";
import { AirSim } from "./fluid";
import { EPS, dist, nodeMap, projectOnSegment, type Vec } from "./geometry";
import { canHack, isLocked } from "./homeRules";
import { addOpening, addWall, deleteWall } from "./ops";
import { countPanels } from "./panels";
import { describeRooms, type RoomDivider, type RoomTag } from "./roomTypes";
import { spaceName } from "./spaces";
import {
  suggest,
  type Idea,
  type SuggestRequest,
  type SuggestResult,
  type Variant,
} from "./suggest";
import type { Doc, EditorWall } from "./types";
import { toFloor } from "./walls3d";

/**
 * The bigger searches, built on the one for a single space:
 *
 * - **Several spaces at once** (a study and a nursery): each space's best
 *   few spots on their own, then every way to have one of each that don't
 *   overlap, keep every room reachable, and don't wall into each other.
 * - **Knocking down walls:** the non-structural walls between two rooms,
 *   one partition at a time ("the wall between Bedroom 3 and the living
 *   room"), then the same search on the opened-up plan. Bathrooms, the
 *   kitchen, the store and the outside walls are never touched.
 *
 * Inner searches skip the airflow; the few options shown at the end each
 * get one run, for how much fresh air the home gains or loses.
 */

/** A partition that could come down, and what it would mean. */
export interface KnockDown {
  /** The plan's walls removed: every non-structural wall between the two rooms. */
  walls: string[];
  doc: Doc;
  /** The two rooms it separates: the bigger one, then the one that joins it. */
  keeps: string;
  joins: string;
  /** Floor the bigger room gains, m². */
  gainedM2: number;
}

/** Knock-downs tried, at most, smallest room joined first. */
const MAX_KNOCKS = 6;
/** Options kept per space before combining. */
const PER_SPACE = 5;
/** Ideas shown at the end, at most. */
const SHOWN = 3;
const BASE_AIR_STEPS = 400;
const AIR_STEPS = 150;
/** A walk from the front door may get at most this much longer, m. */
const MAX_DETOUR_M = 2;

/** The rooms either side of a wall, sampled at a quarter, half and three quarters along; null for an outside wall. */
function sides(g: Grid, doc: Doc, r: Rooms, wall: EditorWall) {
  const nodes = nodeMap(doc);
  const a = nodes.get(wall.from);
  const b = nodes.get(wall.to);
  if (!a || !b || !doc.scale) return null;
  const pa = toFloor(doc, a);
  const pb = toFloor(doc, b);
  if (!pa || !pb) return null;
  const off = (wall.thickness * doc.scale.metresPerUnit) / 2 + 2 * g.cell;
  const vertical = Math.abs(pa.x - pb.x) < Math.abs(pa.y - pb.y);
  const votes = new Map<string, number>();
  for (const t of [0.25, 0.5, 0.75]) {
    const x = pa.x + (pb.x - pa.x) * t;
    const z = pa.y + (pb.y - pa.y) * t;
    const at = (s: number) => {
      const k = vertical ? g.at(x + s * off, z) : g.at(x, z + s * off);
      return k >= 0 ? r.id[k] : -1;
    };
    const ra = at(-1);
    const rb = at(1);
    if (ra < 0 || rb < 0 || ra === rb) continue;
    const key = `${Math.min(ra, rb)}:${Math.max(ra, rb)}`;
    votes.set(key, (votes.get(key) ?? 0) + 1);
  }
  const best = [...votes].sort((x, y) => y[1] - x[1])[0];
  return best ? (best[0].split(":").map(Number) as [number, number]) : null;
}

/**
 * The partitions that could come down: walls the plan marks non-structural
 * (or the user's own panels), grouped by the two rooms they separate.
 * Never one of a bathroom, the kitchen, the store or a hallway, nor an
 * outside wall.
 */
export function knockDowns(
  doc: Doc,
  tags: RoomTag[],
  dividers: RoomDivider[],
): KnockDown[] {
  const g = gridFor(doc);
  if (!g) return [];
  const r = rooms(g, dividerCells(g, doc, dividers));
  const infos = describeRooms(g, doc, r, tags);
  const groups = new Map<string, { walls: string[]; a: number; b: number }>();
  for (const wall of doc.walls) {
    if (!canHack(wall)) continue;
    const pair = sides(g, doc, r, wall);
    if (!pair) continue;
    const [a, b] = pair;
    if (isLocked(infos[a].type) || isLocked(infos[b].type)) continue;
    const key = `${a}:${b}`;
    const group = groups.get(key) ?? { walls: [], a, b };
    group.walls.push(wall.id);
    groups.set(key, group);
  }
  const knocks: KnockDown[] = [];
  for (const { walls, a, b } of groups.values()) {
    let d = doc;
    for (const id of walls) {
      if (!d.walls.some((w) => w.id === id)) continue;
      // The review phase may remove the plan's own walls.
      const op = deleteWall(d, "review", id);
      if (op.ok) d = op.doc;
    }
    if (d === doc) continue;
    const [big, small] = r.areaM2[a] >= r.areaM2[b] ? [a, b] : [b, a];
    knocks.push({
      walls,
      doc: d,
      keeps: infos[big].name,
      joins: infos[small].name,
      gainedM2: r.areaM2[small],
    });
  }
  return knocks.sort((x, y) => x.gainedM2 - y.gainedM2).slice(0, MAX_KNOCKS);
}

/** Run an inner search, passing its progress on as a share of the whole. */
function* part(
  run: Generator<number, SuggestResult, void>,
  from: number,
  to: number,
): Generator<number, SuggestResult, void> {
  for (;;) {
    const step = run.next();
    if (step.done) return step.value;
    yield from + (to - from) * step.value;
  }
}

/** The way an idea is shown built (its recommended style). */
const shown = (idea: Idea) =>
  idea.styles.find((v) => v.style === idea.recommended) ?? idea.styles[0];

/**
 * Add one idea's new walls (and their doors) to another plan: walls by
 * their ends, doors by where their middles fall. Null if it can't be done.
 */
function replay(target: Doc, source: Doc, ids: string[]): Doc | null {
  let d = target;
  const nodes = nodeMap(source);
  for (const id of ids) {
    const wall = source.walls.find((w) => w.id === id);
    const a = wall && nodes.get(wall.from);
    const b = wall && nodes.get(wall.to);
    if (!wall || !a || !b) return null;
    const before = new Set(d.walls.map((w) => w.id));
    const op = addWall(d, "user", {
      from: { x: a.x, y: a.y },
      to: { x: b.x, y: b.y },
      thickness: wall.thickness,
    });
    if (!op.ok) return null;
    d = op.doc;
    const added = d.walls.filter((w) => !before.has(w.id));
    const len = dist(a, b);
    for (const o of source.openings.filter((x) => x.wallId === id)) {
      const t = (o.offset + o.width / 2) / len;
      const mid: Vec = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const now = nodeMap(d);
      const host = added.find((w) => {
        const p = now.get(w.from);
        const q = now.get(w.to);
        return p && q && projectOnSegment(mid, p, q).distance < EPS;
      });
      const start = host && now.get(host.from);
      if (!host || !start) return null;
      const put = addOpening(d, "edit", {
        wallId: host.id,
        type: o.type,
        centre: dist(start, mid),
        width: o.width,
      });
      if (!put.ok) return null;
      d = put.doc;
    }
  }
  return d;
}

const panels = (doc: Doc) => {
  const c = countPanels(doc);
  return c ? Object.values(c.panels).reduce((a, b) => a + b, 0) : 0;
};

/**
 * Whether several spaces work together on one plan: their floors don't
 * overlap, no space's walls cut into another, every door and room is still
 * reached from the front door without a long way round, and each new space
 * can be walked into.
 */
function together(
  base: Doc,
  merged: Doc,
  ideas: Idea[],
  dividers: RoomDivider[],
) {
  const g0 = gridFor(base);
  const g = gridFor(merged);
  if (!g0 || !g || g.nx !== g0.nx || g.nz !== g0.nz) return false;
  const cells = ideas.map((i) => i.room?.cells);
  if (cells.some((c) => !c)) return false;
  for (let k = 0; k < g.n; k++) {
    let n = 0;
    for (const c of cells) if (c![k]) n++;
    if (n > 1) return false;
  }
  // Another space's walls mustn't cut into this one (its own walls don't
  // count).
  for (const [i, c] of cells.entries()) {
    const own = gridFor(shown(ideas[i]).doc);
    if (!own) return false;
    // A wall along its edge is fine; one through its floor isn't.
    const inner = (k: number) =>
      c![k] && c![k - 1] && c![k + 1] && c![k - g.nx] && c![k + g.nx];
    let cut = 0;
    for (let k = 0; k < g.n; k++) {
      if (inner(k) && g.solid[k] && !own.solid[k]) cut++;
    }
    if (cut > 3) return false;
  }
  const r0 = rooms(g0, dividerCells(g0, base, dividers));
  const circ = circulation(g0, base, r0);
  const all = [...dividers, ...ideas.flatMap((i) => shown(i).dividers)];
  const r = rooms(g, dividerCells(g, merged, all));
  const { dist: after } = walkDistance(g, merged, r);
  for (const k of circ.goals) {
    if (!Number.isFinite(after[k])) return false;
    if (after[k] > circ.dist[k] + MAX_DETOUR_M) return false;
  }
  return cells.every((c) => {
    for (let k = 0; k < g.n; k++)
      if (c![k] && Number.isFinite(after[k])) return true;
    return false;
  });
}

/** One idea made of several spaces, built together on one plan. */
function combine(
  original: Doc,
  base: Doc,
  merged: Doc,
  ideas: Idea[],
  knock: KnockDown | null,
): Idea {
  const variants = ideas.map(shown);
  const before = new Set(original.walls.map((w) => w.id));
  const first = ideas[0].room!;
  const cells = new Uint8Array(first.cells.length);
  for (const i of ideas) i.room!.cells.forEach((on, k) => on && (cells[k] = 1));
  const name = ideas.map((i) => i.room!.name).join(" + ");
  const variant: Variant = {
    style: "change",
    doc: merged,
    delta: variants.reduce((s, v) => s + v.delta, 0),
    parts: { sight: 0, air: 0 },
    goals: {
      gained: variants.flatMap((v) => v.goals.gained),
      lost: [...new Set(variants.flatMap((v) => v.goals.lost))],
    },
    why: ideas.map((i) => `${i.room!.name}: ${i.facts?.why ?? ""}`).join(" "),
    newWallIds: merged.walls
      .filter((w) => w.origin === "user" && !before.has(w.id))
      .map((w) => w.id),
    removedWallIds: knock?.walls ?? [],
    panelsDelta: panels(merged) - panels(base),
    tag: null,
    tags: variants.flatMap((v) => (v.tag ? [v.tag] : [])),
    dividers: variants.flatMap((v) => v.dividers),
    replacesDividers: variants.flatMap((v) => v.replacesDividers),
  };
  return {
    id: `c${ideas.map((i) => i.id).join("-")}`,
    goalId: "space",
    title: name,
    room: {
      ...first,
      cells,
      areaM2: ideas.reduce((s, i) => s + i.room!.areaM2, 0),
      name,
    },
    styles: [variant],
    recommended: "change",
    badge: knock
      ? `Knock down: ${knock.joins} ↔ ${knock.keeps}`
      : "Fits together",
    knock: knock
      ? { keeps: knock.keeps, joins: knock.joins, gainedM2: knock.gainedM2 }
      : undefined,
    furniture: ideas.flatMap((i) => i.furniture ?? []),
    parts: ideas.map((i) => ({
      title: i.title,
      name: i.room!.name,
      facts: i.facts,
    })),
  };
}

/** Mark an idea found on an opened-up plan with the knock-down it needs. */
function withKnock(idea: Idea, knock: KnockDown): Idea {
  return {
    ...idea,
    knock: { keeps: knock.keeps, joins: knock.joins, gainedM2: knock.gainedM2 },
    badge: `Knock down: ${knock.joins} ↔ ${knock.keeps}`,
    styles: idea.styles.map((v) => ({
      ...v,
      removedWallIds: [...knock.walls, ...v.removedWallIds],
    })),
  };
}

export function* suggestPlan(
  req: SuggestRequest,
): Generator<number, SuggestResult, void> {
  const spaces = req.spaces?.length ? req.spaces : req.space ? [req.space] : [];
  const openUp = !spaces.length && req.goalId === "open" && req.hack;
  if (!openUp && (!spaces.length || (!req.hack && spaces.length < 2))) {
    return yield* suggest(req);
  }
  const knocks = req.hack ? knockDowns(req.doc, req.tags, req.dividers) : [];

  // ---------------------------------------- making it feel bigger
  if (openUp) {
    const plain = yield* part(suggest({ ...req, hack: false }), 0, 0.4);
    const ideas: Idea[] = [...plain.ideas];
    for (const knock of knocks) {
      ideas.push(
        withKnock(
          {
            id: `k${knock.walls.join("-")}`,
            goalId: "open",
            title: `Knock down the wall between ${knock.joins} and ${knock.keeps}`,
            room: null,
            styles: [
              {
                style: "change",
                doc: knock.doc,
                delta: 0,
                parts: { sight: 0, air: 0 },
                goals: { gained: [], lost: [] },
                why: `${knock.joins} becomes part of ${knock.keeps}, which gains about ${knock.gainedM2.toFixed(1)} m².`,
                newWallIds: [],
                removedWallIds: [],
                panelsDelta: 0,
                tag: null,
                dividers: [],
                replacesDividers: [],
              },
            ],
            recommended: "change",
          },
          knock,
        ),
      );
    }
    return {
      ideas: yield* withAir(req, ideas.slice(0, SHOWN), 0.4),
      message: ideas.length
        ? null
        : "There are no panel walls of yours, or walls marked non-structural, to take out.",
    };
  }

  const plans: { doc: Doc; knock: KnockDown | null }[] = [
    { doc: req.doc, knock: null },
    ...knocks.map((k) => ({ doc: k.doc, knock: k })),
  ];
  const share = 0.85 / plans.length;
  const found: Idea[] = [];
  const missing = new Map<string, string | null>();

  for (const [n, plan] of plans.entries()) {
    const at = n * share;
    const inner: SuggestRequest = {
      ...req,
      doc: plan.doc,
      goalId: "space",
      hack: false,
      spaces: undefined,
      skipAir: true,
      // The page's air is for the plan as it is, not an opened-up one.
      baseAir: plan.knock ? null : req.baseAir,
    };
    if (spaces.length === 1) {
      const res = yield* part(
        suggest({ ...inner, space: spaces[0] }),
        at,
        at + share,
      );
      if (!res.ideas.length) missing.set("", res.message);
      for (const idea of res.ideas) {
        found.push(plan.knock ? withKnock(idea, plan.knock) : idea);
      }
      continue;
    }
    // Each space on its own, then every way to have one of each.
    const each: Idea[][] = [];
    for (const [i, space] of spaces.entries()) {
      const res = yield* part(
        suggest({ ...inner, space, options: PER_SPACE }),
        at + (share * i) / (spaces.length + 1),
        at + (share * (i + 1)) / (spaces.length + 1),
      );
      each.push(res.ideas.filter((x) => x.room));
      if (!res.ideas.length) missing.set(spaceName(space), res.message);
    }
    if (each.some((list) => !list.length)) continue;
    const combos: { ideas: Idea[]; doc: Doc; score: number }[] = [];
    const pick = (i: number, chosen: Idea[]) => {
      if (combos.length >= 400) return;
      if (i === each.length) {
        const ideas = [...chosen];
        let merged: Doc | null = shown(ideas[0]).doc;
        for (const other of ideas.slice(1)) {
          if (!merged) break;
          const v = shown(other);
          merged = replay(merged, v.doc, v.newWallIds);
        }
        if (merged && together(plan.doc, merged, ideas, req.dividers)) {
          combos.push({
            ideas,
            doc: merged,
            score: ideas.reduce((s, x) => s + shown(x).delta, 0),
          });
        }
        return;
      }
      for (const idea of each[i]) {
        chosen.push(idea);
        pick(i + 1, chosen);
        chosen.pop();
      }
    };
    pick(0, []);
    combos.sort((a, b) => b.score - a.score);
    // Two per plan, different in at least one space.
    const kept: typeof combos = [];
    for (const c of combos) {
      if (kept.some((k) => k.ideas.every((x, i) => x === c.ideas[i]))) continue;
      if (
        kept.some(
          (k) =>
            k.ideas.filter((x, i) => x === c.ideas[i]).length >
            c.ideas.length / 2,
        )
      )
        continue;
      kept.push(c);
      if (kept.length === 2) break;
    }
    for (const c of kept) {
      found.push(combine(req.doc, plan.doc, c.doc, c.ideas, plan.knock));
    }
    if (!kept.length) missing.set("together", null);
    yield at + share;
  }

  // Without knocking anything down first, then the knock-downs, smallest first.
  const plainFirst = found.filter((i) => !i.knock);
  // Knock-downs, the best first (by how well the space works there).
  const knocked = found
    .filter((i) => i.knock)
    .sort((a, b) => shown(b).delta - shown(a).delta);
  const ideas = [
    ...plainFirst.slice(0, knocked.length ? SHOWN - 1 : SHOWN),
    ...knocked,
  ].slice(0, SHOWN);
  if (!ideas.length) {
    const names = spaces.map(spaceName);
    const alone = [...missing.keys()].filter((k) => k && k !== "together");
    return {
      ideas: [],
      message: alone.length
        ? `The ${alone[0].toLowerCase()} doesn’t fit anywhere${req.hack ? ", even with a wall knocked down" : ""}. Try a smaller size${req.hack ? "" : ", or allow knocking down walls"}.`
        : spaces.length > 1
          ? `Each of the ${names.join(" and ").toLowerCase()} fits on its own, but not together. Try a smaller size for one${req.hack ? "" : ", or allow knocking down walls"}.`
          : (missing.get("") ??
            `Nothing fits here${req.hack ? ", even with a wall knocked down" : ". Try allowing knocking down walls"}.`),
    };
  }
  return { ideas: yield* withAir(req, ideas, 0.85), message: null };
}

/** One airflow run per idea shown: how much fresh air the home gains or loses. */
function* withAir(
  req: SuggestRequest,
  ideas: Idea[],
  from: number,
): Generator<number, Idea[], void> {
  const g0 = gridFor(req.doc);
  if (!g0 || !ideas.length) return ideas;
  const given = req.baseAir;
  let base: AirField;
  if (given && given.nx === g0.nx && given.nz === g0.nz) base = given;
  else {
    base = new AirSim(req.doc, req.wind).settle(BASE_AIR_STEPS);
  }
  const out: Idea[] = [];
  for (const [n, idea] of ideas.entries()) {
    const v = shown(idea);
    const sim = new AirSim(v.doc, req.wind);
    sim.warmFrom(base);
    const air = sim.settle(AIR_STEPS);
    out.push({
      ...idea,
      airChange: base.ach > 0 ? air.ach / base.ach - 1 : 0,
    });
    yield from + ((1 - from) * (n + 1)) / ideas.length;
  }
  return out;
}
