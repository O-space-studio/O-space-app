import type { Socket } from "@/lib/schema";

/** One O.space power track is 600 mm long; outlets clip in anywhere along it. */
export const TRACK_M = 0.6;

/** A power track on a wall face and the sockets clipped into it. */
export interface Track {
  facing: Socket["facing"];
  /** Where the face is, across it, in drawing units (y for north/south faces, x for east/west). */
  at: number;
  /** Where the track starts and ends along the face, in drawing units. */
  from: number;
  to: number;
  /** Height of the track's centre line, metres. */
  heightM: number;
  socketIds: string[];
}

/** Sockets closer than this across or up count as on the same face and height. */
const SAME_FACE_M = 0.05;
const SAME_HEIGHT_M = 0.15;

/**
 * Group sockets into 600 mm power tracks. Sockets on the same wall face, at
 * about the same height and within 600 mm of each other share a track; any
 * that don't fit start a new one. Used for the 3D view and the price, so the
 * two always agree.
 */
export function packTracks(
  sockets: readonly Socket[],
  metresPerUnit: number,
): Track[] {
  const along = (s: Socket) =>
    s.facing === "north" || s.facing === "south" ? s.x : s.y;
  const across = (s: Socket) =>
    s.facing === "north" || s.facing === "south" ? s.y : s.x;
  const span = TRACK_M / metresPerUnit;
  const sameFace = SAME_FACE_M / metresPerUnit;

  const sorted = [...sockets].sort(
    (a, b) =>
      a.facing.localeCompare(b.facing) ||
      across(a) - across(b) ||
      a.heightM - b.heightM ||
      along(a) - along(b),
  );
  const tracks: (Track & { first: number })[] = [];
  for (const s of sorted) {
    const open = tracks.find(
      (t) =>
        t.facing === s.facing &&
        Math.abs(t.at - across(s)) < sameFace &&
        Math.abs(t.heightM - s.heightM) < SAME_HEIGHT_M &&
        along(s) - t.first <= span,
    );
    if (open) {
      open.socketIds.push(s.id);
      open.to = Math.max(open.to, along(s));
      open.from = Math.min(open.from, along(s));
      continue;
    }
    tracks.push({
      facing: s.facing,
      at: across(s),
      first: along(s),
      from: along(s),
      to: along(s),
      heightM: s.heightM,
      socketIds: [s.id],
    });
  }
  // Centre each 600 mm track on the sockets it holds.
  return tracks.map(({ first, ...t }) => {
    void first;
    const mid = (t.from + t.to) / 2;
    return { ...t, from: mid - span / 2, to: mid + span / 2 };
  });
}
