import {
  BEDS,
  DECOR,
  DESK,
  FIXED_DOORS,
  FIXED_WALLS,
  FLOOR,
  STAGES,
  T,
  doorOf,
  type Doorway,
  type PlanWall,
  type Stage,
} from "./story";

/**
 * Collision checks for the landing page's flat, in plan units. Everything is
 * treated as its rectangle on the floor: walls never pass through each other,
 * through furniture or through the plants, at rest or while moving.
 */

export interface Footprint {
  name: string;
  kind: "wall" | "object";
  x: number;
  y: number;
  w: number;
  d: number;
}

/** The walls that move between stages. */
type MovingWall = "n1" | "n2";
const MOVING: MovingWall[] = ["n1", "n2"];

/** Overlaps thinner than this are walls meeting face to face, not clipping. */
const TOUCH = 0.5;

const wallFootprint = (name: string, w: PlanWall): Footprint =>
  w.vertical
    ? { name, kind: "wall", x: w.x, y: w.y, w: T, d: w.len }
    : { name, kind: "wall", x: w.x, y: w.y, w: w.len, d: T };

const around = (name: string, p: { x: number; y: number }, size: number) => ({
  name,
  kind: "object" as const,
  x: p.x - size / 2,
  y: p.y - size / 2,
  w: size,
  d: size,
});

/** Every wall and object standing in a stage. */
export function footprints(stage: Stage): Footprint[] {
  const out: Footprint[] = FIXED_WALLS.map((w, i) =>
    wallFootprint(`wall ${i + 1}`, w),
  );
  for (const key of MOVING) {
    if (stage[key].up) out.push(wallFootprint(key, stage[key]));
  }
  const object = (name: string, x: number, y: number, w: number, d: number) =>
    out.push({ name, kind: "object", x, y, w, d });
  object("rug", stage.rug.x, stage.rug.y, 150, 92);
  object("sofa", stage.sofa.x, stage.sofa.y, 150, 54);
  // The table with a chair pulled up on each long side.
  object("dining set", stage.dining.x, stage.dining.y - 18, 84, 96);
  BEDS.forEach((bed, i) => {
    object(`bed ${i + 1}`, bed.x, bed.y, 104, 126);
    object(`bedside ${i + 1}`, bed.x - 26, bed.y + 2, 22, 22);
  });
  if (stage.kid.up) {
    object("kid's bed", stage.kid.x, stage.kid.y, stage.kid.w, stage.kid.d);
  }
  if (stage.desk) {
    object("desk", DESK.x, DESK.y, 104, 42);
    object("desk chair", DESK.x + 37, DESK.y - 30, 22, 22);
  }
  out.push(around("lamp", DECOR.lamp, 12));
  out.push(around("fig", DECOR.fig, 14));
  out.push(around("olive", DECOR.olive, 16));
  // Keep each door's swing clear.
  const doors = [...FIXED_DOORS, doorOf(stage)].filter((d) => d.up);
  doors.forEach((door, i) => out.push(swing(`door ${i + 1}`, door)));
  return out;
}

/** The square a door leaf sweeps as it opens, on its swing side. */
function swing(name: string, door: Doorway): Footprint {
  const behind = door.swing < 0;
  return door.vertical
    ? {
        name,
        kind: "object",
        x: behind ? door.x - door.w : door.x + T,
        y: door.y,
        w: door.w,
        d: door.w,
      }
    : {
        name,
        kind: "object",
        x: door.x,
        y: behind ? door.y - door.w : door.y + T,
        w: door.w,
        d: door.w,
      };
}

function overlap(a: Footprint, b: Footprint) {
  const across = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const along = Math.min(a.y + a.d, b.y + b.d) - Math.max(a.y, b.y);
  return across > TOUCH && along > TOUCH;
}

/** Pairs that may share floor: the rug lies under the furniture. */
const mayShare = (a: Footprint, b: Footprint) =>
  a.kind === "object" &&
  b.kind === "object" &&
  (a.name === "rug" || b.name === "rug");

/** Everything that clips in a stage at rest, as readable pairs. */
export function overlaps(stage: Stage): string[] {
  const all = footprints(stage);
  const found: string[] = [];
  all.forEach((a, i) => {
    if (a.x < 0 || a.y < 0 || a.x + a.w > FLOOR.w || a.y + a.d > FLOOR.d) {
      found.push(`${a.name} sticks out of the flat`);
    }
    for (const b of all.slice(i + 1)) {
      if (!mayShare(a, b) && overlap(a, b)) found.push(`${a.name} × ${b.name}`);
    }
  });
  return found;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * The stage partway through a move where everything travels at once. A wall
 * that is rising or sinking is counted as standing in its spot for the whole
 * move, since that's where it's visible.
 */
function between(from: Stage, to: Stage, t: number): Stage {
  const wall = (key: MovingWall): PlanWall => {
    const a = from[key];
    const b = to[key];
    if (a.up && b.up) {
      return {
        ...b,
        x: mix(a.x, b.x, t),
        y: mix(a.y, b.y, t),
        len: mix(a.len, b.len, t),
      };
    }
    if (a.up) return a;
    return b;
  };
  const point = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
    x: mix(a.x, b.x, t),
    y: mix(a.y, b.y, t),
  });
  return {
    n1: wall("n1"),
    n2: wall("n2"),
    sofa: point(from.sofa, to.sofa),
    rug: point(from.rug, to.rug),
    dining: point(from.dining, to.dining),
    kid: {
      ...point(from.kid, to.kid),
      w: mix(from.kid.w, to.kid.w, t),
      d: mix(from.kid.d, to.kid.d, t),
      h: to.kid.h,
      up: from.kid.up || to.kid.up,
    },
    desk: from.desk || to.desk,
  };
}

/**
 * Which moving walls would cut through something (or have something pass
 * through them) if everything moved at once from one stage to the next.
 */
export function sweptHits(from: Stage, to: Stage, samples = 12) {
  const hits = new Map<MovingWall, Set<string>>();
  for (let i = 1; i < samples; i++) {
    const all = footprints(between(from, to, i / samples));
    for (const key of MOVING) {
      const wall = all.find((f) => f.name === key);
      if (!wall) continue;
      for (const other of all) {
        if (other === wall || other.kind === "wall") continue;
        if (overlap(wall, other)) {
          if (!hits.has(key)) hits.set(key, new Set());
          hits.get(key)?.add(other.name);
        }
      }
    }
  }
  return hits;
}

export interface Frame {
  stage: Stage;
  /** Milliseconds after the change starts. */
  delay: number;
}

/** How long a wall takes to sink out of the way, and to settle after a move. */
const CLEAR_MS = 1100;
const REARRANGE_MS = 1100;

/**
 * How to get from one stage to the next without anything clipping. When
 * nothing is in the way, everything moves at once. Otherwise, the way O.space
 * walls really move: walls in the way are lifted out first, the furniture is
 * rearranged, and then the walls go back up in their new places.
 */
export function choreograph(from: Stage, to: Stage): Frame[] {
  const hits = sweptHits(from, to);
  if (hits.size === 0) return [{ stage: to, delay: 0 }];

  const liftedOut = (key: MovingWall) => hits.has(key);
  const down = (w: PlanWall): PlanWall => ({ ...w, up: false });

  // 1. Clear the way: walls going away, walls in the way, and furniture
  // going away sink, so nothing moves in while they still stand.
  const clear: Stage = {
    ...from,
    n1: liftedOut("n1") || !to.n1.up ? down(from.n1) : from.n1,
    n2: liftedOut("n2") || !to.n2.up ? down(from.n2) : from.n2,
    kid: { ...from.kid, up: from.kid.up && to.kid.up },
    desk: from.desk && to.desk,
  };
  // 2. Rearrange: furniture moves; free walls slide; lifted walls move while down.
  const placeWall = (key: MovingWall) =>
    liftedOut(key) || !from[key].up ? down(to[key]) : to[key];
  const rearrange: Stage = {
    ...to,
    n1: placeWall("n1"),
    n2: placeWall("n2"),
    kid: { ...to.kid, up: from.kid.up && to.kid.up },
    desk: from.desk && to.desk,
  };
  // 3. Rise: everything takes its final place. When nothing standing has to
  // sink first (only a rising wall was in the way), skip straight to step 2.
  const mustClear =
    MOVING.some((key) => from[key].up && (liftedOut(key) || !to[key].up)) ||
    (from.desk && !to.desk) ||
    (from.kid.up && !to.kid.up);
  if (!mustClear) {
    return [
      { stage: rearrange, delay: 0 },
      { stage: to, delay: REARRANGE_MS },
    ];
  }
  return [
    { stage: clear, delay: 0 },
    { stage: rearrange, delay: CLEAR_MS },
    { stage: to, delay: CLEAR_MS + REARRANGE_MS },
  ];
}

/** Every clash in the stage data, for a warning while developing. */
export function checkStages(): string[] {
  return STAGES.flatMap((stage, i) =>
    overlaps(stage).map((clash) => `stage ${i + 1}: ${clash}`),
  );
}
