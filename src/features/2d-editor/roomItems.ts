/**
 * Which room each thing to buy is in, for the room-by-room bill. A new wall,
 * door, glass panel or joint between rooms is split equally between them; a
 * finish or socket belongs to the room it faces. Counts can be fractions, and
 * anything outside every room is left out, for the bill to show as the rest.
 */
import { packTracks } from "@/lib/power-track";
import type { PriceInput } from "@/lib/pricing/pricing";
import type { Surface } from "@/lib/schema";
import { facingVector, shownSurfaces } from "./faces";
import { fromMetres, wallEnds, type Vec } from "./geometry";
import { FURNITURE } from "./furniture3d";
import { isCapWall, nodeRole } from "./ops";
import { claddingPanels, wallPieces } from "./panels";
import { describeFound, detectRooms, nameRooms, roomAtPoint } from "./rooms";
import type { RoomDivider, RoomTag } from "./roomTypes";
import type { Doc } from "./types";

/** Sent on `window` with the name of the room clicked on the plan, or null. */
export const ROOM_PICKED = "ospace:room-picked";

export interface RoomItems {
  name: string;
  /** This room's share of what's to buy. */
  input: PriceInput;
  /** The part of `input` that's split with another room. */
  shared: PriceInput;
  /** Things in the room that have no price. */
  unpriced: string[];
}

const APPLIANCE_NAME = {
  aircon: "Aircon",
  "ceiling-fan": "Ceiling fan",
  "floor-fan": "Standing fan",
};

type Count =
  "starters" | "doors" | "glass" | "adaptors" | "tJoints" | "crosses" | "caps";

function emptyInput(heightM: number): PriceInput {
  return {
    panels: {},
    cladding: {},
    starters: 0,
    heightM,
    doors: 0,
    glass: 0,
    adaptors: 0,
    tJoints: 0,
    crosses: 0,
    caps: 0,
    finishes: [],
    tracks: 0,
    outlets: { threePin: 0, usb: 0 },
  };
}

/** `p` moved `k` units along `n`. */
const along = (p: Vec, n: Vec, k: number) => ({
  x: p.x + n.x * k,
  y: p.y + n.y * k,
});

export interface PlanRooms {
  rooms: RoomItems[];
  /** Finishes no room could be found for. */
  others: PriceInput;
}

/** Each room's items, or none until the plan is sized and has rooms. */
export function roomItems(
  doc: Doc,
  tags: readonly RoomTag[],
  dividers: readonly RoomDivider[],
): PlanRooms {
  const { scale: planScale, ceilingHeightM: heightM } = doc;
  const others = emptyInput(heightM ?? 0);
  if (!planScale || heightM === null) return { rooms: [], others };
  const detected = detectRooms(doc, dividers);
  if (!detected) return { rooms: [], others };
  const found = nameRooms(
    detected,
    describeFound(doc, detected, tags, dividers).of,
  );
  const rooms: RoomItems[] = found.rooms.map((r) => ({
    name: r.name,
    input: emptyInput(heightM),
    shared: emptyInput(heightM),
    unpriced: ["Flooring"],
  }));
  const units = (m: number) => fromMetres(planScale, m);

  /** The first room from `p` going along `n`, between `near` and 0.4 m past it. */
  const roomToward = (p: Vec, n: Vec, near = 0) => {
    for (let d = 0.05; d <= 0.4; d += 0.05) {
      const room = roomAtPoint(doc, found, along(p, n, units(near + d)));
      if (room >= 0) return room;
    }
    return -1;
  };
  /** Give each of `to` an equal share, marked as shared between several. */
  const split = (
    to: number[],
    put: (input: PriceInput, share: number) => void,
  ) => {
    const distinct = [...new Set(to.filter((r) => r >= 0))];
    for (const r of distinct) {
      put(rooms[r].input, 1 / distinct.length);
      if (distinct.length > 1) put(rooms[r].shared, 1 / distinct.length);
    }
  };
  const count = (to: number[], key: Count) =>
    split(to, (input, share) => (input[key] += share));
  const panel = (
    panels: Record<number, number>,
    width: number,
    n: number,
  ): void => {
    panels[width] = (panels[width] ?? 0) + n;
  };

  // The user's walls: each piece to the rooms on its two sides.
  const walls = doc.walls.filter((w) => w.origin === "user");
  for (const wall of walls) {
    const ends = wallEnds(doc, wall);
    if (!ends) continue;
    const [a, b] = ends;
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const u = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    const normal = { x: -u.y, y: u.x };
    const half = (wall.thickness / 2) * planScale.metresPerUnit;
    const sides = (at: number) => {
      const p = along(a, u, at);
      return [
        roomToward(p, normal, half),
        roomToward(p, { x: -normal.x, y: -normal.y }, half),
      ];
    };
    if (isCapWall(doc, wall)) {
      count(sides(wall.thickness / 2), "caps");
      continue;
    }
    for (const piece of wallPieces(doc, wall) ?? []) {
      const to = sides((piece.from + piece.to) / 2);
      if (piece.kind === "panel") {
        split(to, (input, share) => panel(input.panels, piece.mm, share));
      } else if (piece.kind === "starter") count(to, "starters");
      else if (piece.kind === "door") count(to, "doors");
      else if (piece.kind === "glass") count(to, "glass");
    }
  }

  // Joints, counted as `countPanels` does, to the rooms around them.
  const userDoc = { ...doc, walls };
  for (const id of new Set(walls.flatMap((w) => [w.from, w.to]))) {
    const node = doc.nodes.find((n) => n.id === id);
    const role = nodeRole(userDoc, id);
    const meeting = walls.filter((w) => w.from === id || w.to === id);
    const key: Count | null =
      role === "corner"
        ? "adaptors"
        : role === "junction" && meeting.length === 3
          ? "tJoints"
          : role === "junction" && meeting.length === 4
            ? "crosses"
            : null;
    if (!node || !key) continue;
    const half =
      (Math.max(...meeting.map((w) => w.thickness)) / 2) *
      planScale.metresPerUnit;
    const around = Array.from({ length: 8 }, (_, i) => {
      const a = (i * Math.PI) / 4;
      return roomToward(node, { x: Math.cos(a), y: Math.sin(a) }, half);
    });
    count(around, key);
  }

  // Finishes, and the cladding behind them, to the rooms the face looks into:
  // looked for at points all along it, so a thin strip at a corner or a wall
  // butting into the middle doesn't lose it.
  const facing = (surface: Surface, from: number, to: number) => {
    const n = Math.max(5, Math.ceil((to - from) / 0.1));
    const hits: number[] = [];
    for (let i = 0; i < n; i++) {
      const middle = surface.from + units(from + ((i + 0.5) * (to - from)) / n);
      const point =
        surface.runs === "east-west"
          ? { x: middle, y: surface.at }
          : { x: surface.at, y: middle };
      const r = roomToward(point, facingVector(surface.facing));
      if (r >= 0) hits.push(r);
    }
    return hits;
  };
  const addArea = (input: PriceInput, material: string, areaSqm: number) => {
    const same = input.finishes.find((x) => x.material === material);
    if (same) same.areaSqm += areaSqm;
    else input.finishes.push({ material, areaSqm });
  };
  for (const surface of shownSurfaces(doc)) {
    const length = (surface.to - surface.from) * planScale.metresPerUnit;
    for (const f of surface.finishes) {
      const areaSqm = (f.to - f.from) * (f.top - f.bottom);
      // A strip too close to a corner to see a room goes where its face does.
      let hits = facing(surface, f.from, f.to);
      if (hits.length === 0) hits = facing(surface, 0, length);
      if (hits.length === 0) {
        addArea(others, f.material, areaSqm);
        continue;
      }
      const clad = claddingPanels({
        ...doc,
        surfaces: [{ ...surface, finishes: [f] }],
      });
      for (const r of new Set(hits)) {
        const share = hits.filter((h) => h === r).length / hits.length;
        addArea(rooms[r].input, f.material, areaSqm * share);
        for (const [width, n] of Object.entries(clad)) {
          panel(rooms[r].input.cladding!, +width, n * share);
        }
      }
    }
  }

  // Sockets, and each power track with its first socket.
  const sockets = doc.sockets ?? [];
  const roomOf = new Map(
    sockets.map((s) => [s.id, roomToward(s, facingVector(s.facing))]),
  );
  for (const s of sockets) {
    const r = roomOf.get(s.id)!;
    if (r < 0) continue;
    rooms[r].input.outlets[s.type === "usb" ? "usb" : "threePin"]++;
  }
  for (const track of packTracks(sockets, planScale.metresPerUnit)) {
    const r = roomOf.get(track.socketIds[0]) ?? -1;
    if (r >= 0) rooms[r].input.tracks++;
  }

  for (const item of doc.furniture ?? []) {
    const r = roomAtPoint(doc, found, item);
    if (r >= 0) rooms[r].unpriced.push(FURNITURE[item.type].name);
  }
  for (const item of doc.appliances ?? []) {
    // An aircon hangs on a wall, so look out from it if it's inside one.
    let r = roomAtPoint(doc, found, item);
    if (r < 0) r = roomToward(item, facingVector(item.facing));
    if (r >= 0) rooms[r].unpriced.push(APPLIANCE_NAME[item.type]);
  }
  return { rooms, others };
}
