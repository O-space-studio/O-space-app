import type { Journey } from "@/lib/journey";
import { LOOKS, type Look } from "@/lib/looks";
import type { Furniture } from "@/lib/schema";
import { furnish, type Furnished } from "./furnish";
import { roomSeed, type describeFound, type Rooms } from "./rooms";
import type { RoomInfo } from "./roomTypes";
import { generateStyle } from "./server/style";
import type { Action } from "./state";
import {
  faceRoles,
  roomBrief,
  type RoomBrief,
  type Style,
  type StyleRequest,
} from "./style";
import type { Doc } from "./types";

export type AnalysisRooms = ReturnType<typeof describeFound>["analysis"];

/** One look styled by the AI, for the rooms it was asked about. */
export interface Idea {
  style: Style;
  fallback: boolean;
}

/** Ideas for the quiz's looks, made for one set of rooms. */
export interface Ideas {
  found: Rooms | null;
  rooms: RoomBrief[];
  byLook: Record<string, Idea>;
}

/**
 * Has the AI style each of `picks` for the rooms as they are. An error
 * when none could be styled; throws when the server can't be reached.
 */
export async function makeIdeas(
  doc: Doc,
  found: Rooms | null,
  of: readonly (RoomInfo | null)[],
  quiz: Journey["quiz"],
  picks: readonly Look[],
): Promise<Ideas | { error: string }> {
  const rooms = roomBrief(doc, found, of);
  const answers = {
    floor: quiz.floor ?? "none",
    sofa: quiz.sofa ?? "none",
    liked: quiz.liked
      .filter((id) => LOOKS.some((l) => l.id === id))
      .slice(0, 3),
  } as const;
  const results = await Promise.all(
    picks.map((pick) => {
      const req: StyleRequest = {
        quiz: { lookId: pick.id, ...answers },
        rooms,
      };
      return generateStyle(req);
    }),
  );
  const byLook: Record<string, Idea> = {};
  results.forEach((r, i) => {
    if (r.ok) {
      byLook[picks[i].id] = {
        style: r.style,
        fallback: r.source === "fallback",
      };
    }
  });
  if (Object.keys(byLook).length === 0) {
    return {
      error:
        results.find((r) => !r.ok)?.error ?? "Something went wrong. Try again.",
    };
  }
  return { found, rooms, byLook };
}

/**
 * What putting an idea on the home does, as one `apply-style` step: the
 * furniture placed, and the pieces of the idea applied before (`added`) taken
 * off so ideas swap rather than pile up.
 */
export function styleAction(
  idea: Idea,
  rooms: RoomBrief[],
  doc: Doc,
  found: Rooms | null,
  of: readonly (RoomInfo | null)[],
  analysis: AnalysisRooms | null,
  added: readonly Furniture[],
): { action: Extract<Action, { type: "apply-style" }>; placed: Furnished } {
  const { style } = idea;
  // Only the last idea's pieces still where it put them: any the user has
  // moved are theirs now, and an id reused after an undo isn't the idea's.
  const replaces = added
    .filter((a) =>
      (doc.furniture ?? []).some(
        (f) => f.id === a.id && f.type === a.type && f.x === a.x && f.y === a.y,
      ),
    )
    .map((a) => a.id);
  const base = {
    ...doc,
    furniture: (doc.furniture ?? []).filter((f) => !replaces.includes(f.id)),
  };
  // Rooms are by position in the brief; the layout code needs the 3D
  // view's room index.
  const placed = furnish(
    base,
    found,
    of,
    analysis,
    style.add.flatMap((p) => {
      const i = rooms[p.room]?.room ?? -1;
      return i >= 0 ? [{ ...p, room: i }] : [];
    }),
  );
  const seed = (room: number) => {
    const i = rooms[room]?.room ?? -1;
    return found && i >= 0 ? roomSeed(doc, found, i) : null;
  };
  return {
    action: {
      type: "apply-style",
      lookId: style.lookId,
      wallPaint: style.wallPaint,
      floor: style.floor,
      roomFloors: style.roomFloors.flatMap(({ room, floor }) => {
        const point = seed(room);
        return point ? [{ point, floor }] : [];
      }),
      faceRoles: faceRoles(doc, found, rooms, style),
      roomPaints: style.roomPaints.flatMap(({ room, color }) => {
        const point = seed(room);
        return point ? [{ point, color }] : [];
      }),
      add: placed.added,
      pieces: style.pieces,
      replaces,
    },
    placed,
  };
}
