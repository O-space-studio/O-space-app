import type { Grid } from "./airflow";
import { doorsShut, roomOpenings, type Rooms } from "./analysis";
import type { Circulation } from "./circulation";
import { castRay, seeThrough } from "./isovist";
import { anchors, cellCentre, type RoomInfo, type RoomType } from "./roomTypes";
import type { Doc } from "./types";

/**
 * Privacy as things people can picture: can a guest at the front door see
 * into your bedroom? Can someone walking to the bathroom see into the
 * study? From the living room, can you see into the kids' room? Each check
 * looks from real spots (the doorstep, every metre along the walking
 * routes, the middle of the living room) at the room's floor past its
 * doorway, with exact lines of sight.
 */

export interface SightCheck {
  room: number;
  /** Whether the room should be out of sight or in view. */
  want: "hidden" | "seen";
  met: boolean;
  /** "A guest at the front door can't see into Bedroom". */
  label: string;
  detail: string;
  /** Where it's looked from and at, floor coordinates (m): for drawing the view. */
  eye: { x: number; z: number };
  target: { x: number; z: number };
}

/** Floor at least this far into a room counts: standing in its doorway isn't being seen, m. */
const INSIDE_M = 1;
/** Seeing this share of that floor is seeing into the room. */
const SEEN_SHARE = 0.15;
/** Spots along a walking route are this far apart, m. */
const ROUTE_STEP_M = 1;
/** Rooms everyone walks to: the shared ones. */
const SHARED: RoomType[] = ["living", "kitchen", "bathroom"];

type Eye = { x: number; z: number; from: string };

/** A guest stands this far inside the front door, m. */
const DOORSTEP_M = 0.5;

/**
 * Where a guest stands: half a metre inside each front door (a door onto
 * the outdoors), in the middle of its width.
 */
function guestSpots(g: Grid, doc: Doc) {
  const doors = new Set(
    doc.openings.filter((o) => o.type === "door").map((o) => o.id),
  );
  const byGate = new Map<number, { gate: number; step: number }[]>();
  const front = new Set<number>();
  for (let k = 0; k < g.n; k++) {
    const gate = g.gate[k];
    if (gate < 0 || !doors.has(g.gates[gate])) continue;
    for (let e = k * 4; e < k * 4 + 4; e++) {
      const m = g.nb[e];
      if (m < 0) continue;
      if (g.out[m] >= 0) front.add(gate);
      else if (seeThrough(g, m) && g.gate[m] < 0) {
        const list = byGate.get(gate) ?? [];
        list.push({ gate: k, step: m - k });
        byGate.set(gate, list);
      }
    }
  }
  const spots: number[] = [];
  for (const gate of front) {
    const list = byGate.get(gate);
    if (!list?.length) continue;
    const { gate: k0, step } = list[list.length >> 1];
    let k = k0 + step;
    for (let n = 1; n < Math.round(DOORSTEP_M / g.cell); n++) {
      if (!seeThrough(g, k + step)) break;
      k += step;
    }
    spots.push(k);
  }
  return spots;
}

/**
 * Where people look from: a guest just inside the front door, and spots
 * along the routes to the shared rooms (every 1 m), each with a few words
 * on who's standing there. Routes to `except` aren't counted: walking into
 * a room, you see into it.
 */
export function guestEyes(
  g: Grid,
  doc: Doc,
  r: Rooms,
  infos: RoomInfo[],
  circ: Circulation,
  except: number | null = null,
): Eye[] {
  const eyes: Eye[] = guestSpots(g, doc).map((k) => ({
    ...cellCentre(g, k),
    from: "A guest at the front door",
  }));
  const step = Math.max(1, Math.round(ROUTE_STEP_M / g.cell));
  // The rooms each door opens into.
  const doorRooms = new Map<string, Set<number>>();
  for (let k = 0; k < g.n; k++) {
    if (g.gate[k] < 0) continue;
    const id = g.gates[g.gate[k]];
    for (let e = k * 4; e < k * 4 + 4; e++) {
      const m = g.nb[e];
      if (m < 0 || r.id[m] < 0) continue;
      const set = doorRooms.get(id) ?? new Set();
      set.add(r.id[m]);
      doorRooms.set(id, set);
    }
  }
  for (const route of circ.routes) {
    const ends =
      "room" in route.to
        ? [route.to.room]
        : [...(doorRooms.get(route.to.door) ?? [])];
    if (except !== null && ends.includes(except)) continue;
    const shared = ends.find((x) => SHARED.includes(infos[x]?.type ?? "other"));
    if (shared === undefined) continue;
    const to =
      infos[shared].type === "living"
        ? "the living room"
        : infos[shared].name.toLowerCase();
    for (let n = step; n < route.cells.length; n += step) {
      eyes.push({
        ...cellCentre(g, route.cells[n]),
        from: `Someone walking to ${to}`,
      });
    }
  }
  return eyes;
}

/**
 * How far (walking, in cells) each room's floor is from where the room
 * opens onto the rest of the home: a doorway, a gap, a room boundary.
 */
function depthInRoom(g: Grid, doc: Doc, r: Rooms) {
  const windows = new Set(
    doc.openings.filter((o) => o.type === "window").map((o) => o.id),
  );
  // A window is a way to look out, not a way in.
  const isWindow = (k: number) =>
    g.gate[k] >= 0 && windows.has(g.gates[g.gate[k]]);
  const d = new Int32Array(g.n).fill(-1);
  const queue: number[] = [];
  for (let k = 0; k < g.n; k++) {
    const room = r.id[k];
    if (room < 0) continue;
    for (let e = k * 4; e < k * 4 + 4; e++) {
      const m = g.nb[e];
      if (m >= 0 && seeThrough(g, m) && !isWindow(m) && r.id[m] !== room) {
        d[k] = 0;
        queue.push(k);
        break;
      }
    }
  }
  for (let h = 0; h < queue.length; h++) {
    const k = queue[h];
    for (let e = k * 4; e < k * 4 + 4; e++) {
      const m = g.nb[e];
      if (m < 0 || d[m] >= 0 || r.id[m] !== r.id[k]) continue;
      d[m] = d[k] + 1;
      queue.push(m);
    }
  }
  return d;
}

/**
 * How much of a room, past its doorway, can be seen from the eyes: the
 * share of its floor at least 1 m in that any of them sees, which eye sees
 * the most, and the middle of what's seen (for drawing the view).
 */
function seenShare(
  g: Grid,
  r: Rooms,
  room: number,
  depth: Int32Array,
  eyes: Eye[],
) {
  const inside = Math.round(INSIDE_M / g.cell);
  let cells = 0;
  let seen = 0;
  let sx = 0;
  let sz = 0;
  const hits = new Map<Eye, number>();
  for (let k = 0; k < g.n; k++) {
    if (r.id[k] !== room || !seeThrough(g, k)) continue;
    // A room closed all round has no doorway: all of it counts.
    if (depth[k] >= 0 && depth[k] < inside) continue;
    cells++;
    const c = cellCentre(g, k);
    let any = false;
    for (const eye of eyes) {
      const dx = c.x - eye.x;
      const dz = c.z - eye.z;
      const dist = Math.hypot(dx, dz);
      if (
        dist < g.cell ||
        castRay(g, eye.x, eye.z, Math.atan2(dz, dx)) >= dist - g.cell / 2
      ) {
        hits.set(eye, (hits.get(eye) ?? 0) + 1);
        any = true;
      }
    }
    if (any) {
      seen++;
      sx += c.x;
      sz += c.z;
    }
  }
  let by: Eye | null = null;
  let most = 0;
  for (const [eye, n] of hits) {
    if (n > most) {
      most = n;
      by = eye;
    }
  }
  return {
    share: cells ? seen / cells : 0,
    by,
    at: seen ? { x: sx / seen, z: sz / seen } : null,
  };
}

/**
 * The checks for every room the user wants out of sight or in view.
 * Out of sight: nobody at the front door or walking to a shared room sees
 * more than a little of it; a room with its own door counts with the door
 * shut. In view: from the middle of the living room (or the kitchen), you
 * can see it.
 */
export function sightChecks(
  g: Grid,
  doc: Doc,
  r: Rooms,
  infos: RoomInfo[],
  circ: Circulation,
): SightCheck[] {
  const checks: SightCheck[] = [];
  const depth = depthInRoom(g, doc, r);
  const own = roomOpenings(g, doc, r);
  const shut = doorsShut(g, doc);
  const middles = anchors(g, r);
  for (const info of infos) {
    const { room, name, type, visibility } = info;
    if (["living", "storage", "corridor"].includes(type)) continue;
    if (visibility === "either") continue;
    const middle = middles[room];
    if (!middle) continue;
    const pct = (x: number) => `${Math.round(x * 100)} %`;
    if (visibility === "hidden" || visibility === "private") {
      const eyes = guestEyes(g, doc, r, infos, circ, room);
      const open = seenShare(g, r, room, depth, eyes);
      const hasDoor = !!own[room]?.door && shut !== g;
      const closed = hasDoor ? seenShare(shut, r, room, depth, eyes) : open;
      const met = closed.share < SEEN_SHARE;
      const who = (open.by ?? closed.by ?? eyes[0])?.from ?? "Nobody";
      const eye = open.by ?? closed.by ?? eyes[0] ?? middle;
      checks.push({
        room,
        want: "hidden",
        met,
        label: met
          ? `Nobody walking past can see into ${name}`
          : `${who} can see into ${name}`,
        detail: met
          ? open.share >= SEEN_SHARE
            ? `${who} could see ${pct(open.share)} of it with the door open. Shut, it's private.`
            : open.share > 0.02
              ? `Only about ${pct(open.share)} of it can be glimpsed from the front door or the way through.`
              : "Out of sight of the front door and the way to the living room and bathroom."
          : hasDoor
            ? `Even with its door shut, about ${pct(closed.share)} of it is in view.`
            : `About ${pct(open.share)} of it is in view. A door or screen would hide it.`,
        eye: { x: eye.x, z: eye.z },
        target: open.at ?? middle,
      });
    } else {
      const eyes: Eye[] = infos
        .filter((i) => i.type === "living" || i.type === "kitchen")
        .map((i) => ({
          ...middles[i.room],
          from:
            i.type === "living" ? "From the living room" : "From the kitchen",
        }));
      if (!eyes.length) continue;
      const seen = seenShare(g, r, room, depth, eyes);
      const met = seen.share >= SEEN_SHARE;
      const eye = seen.by ?? eyes[0];
      checks.push({
        room,
        want: "seen",
        met,
        label: met
          ? `${eye.from} you can see into ${name}`
          : `You can't see into ${name} from the living room`,
        detail: met
          ? `About ${pct(seen.share)} of it is in view: handy for keeping an eye on kids.`
          : "A wall or door is in the way. Opening it up would help.",
        eye: { x: eye.x, z: eye.z },
        target: seen.at ?? middle,
      });
    }
  }
  return checks;
}
