import { z } from "zod";
import type { Layout } from "@/lib/schema";
import { ROOM_TYPES, VISIBILITY, type Visibility } from "./roomTypes";
import { parseEditorFile } from "./schema";
import { docToLayout } from "./state";
import type { Doc } from "./types";

/**
 * The plan is kept in this browser tab while the user visits other steps
 * (the style quiz), so the editor can pick up where they left off.
 */
const KEY = "ospace:plan";

/** Save a confirmed plan. Drops the traced image if the tab runs out of room. */
export function savePlan(doc: Doc) {
  try {
    const layout = docToLayout(doc);
    try {
      sessionStorage.setItem(KEY, JSON.stringify(layout));
    } catch {
      sessionStorage.setItem(
        KEY,
        JSON.stringify({ ...layout, underlay: undefined }),
      );
    }
  } catch {
    // Storage blocked, or a layout that doesn't save yet: keep editing without it.
  }
}

/** What the user said about each room, kept beside the plan in this tab. */
const ROOMS_KEY = "ospace:rooms";

const Point = z.object({ x: z.number().finite(), y: z.number().finite() });

const RoomTagList = z.array(
  Point.extend({
    type: z.enum(ROOM_TYPES),
    visibility: z
      .enum(Object.keys(VISIBILITY) as [Visibility, ...Visibility[]])
      .optional(),
    name: z.string().max(40).optional(),
    wants: z
      .object({ daylight: z.boolean().optional(), air: z.boolean().optional() })
      .optional(),
  }),
);

const SavedRooms = z.object({
  tags: RoomTagList.catch([]),
  dividers: z.array(z.object({ id: z.string(), a: Point, b: Point })).catch([]),
});
export type SavedRooms = z.infer<typeof SavedRooms>;

const NO_ROOMS: SavedRooms = { tags: [], dividers: [] };

export function saveRooms(rooms: SavedRooms) {
  try {
    sessionStorage.setItem(ROOMS_KEY, JSON.stringify(rooms));
  } catch {
    // Storage blocked: the tags last until the tab closes.
  }
}

/**
 * The saved room tags and dividers; none if there are none or they no
 * longer parse. A plain list is tags saved before dividers existed.
 */
export function loadRooms(): SavedRooms {
  try {
    const text = sessionStorage.getItem(ROOMS_KEY);
    if (!text) return NO_ROOMS;
    const data: unknown = JSON.parse(text);
    return Array.isArray(data)
      ? { tags: RoomTagList.parse(data), dividers: [] }
      : SavedRooms.parse(data);
  } catch {
    return NO_ROOMS;
  }
}

/** The saved plan, or null when there is none or it no longer parses. */
/** Forget the saved plan and rooms: a new plan starts the project over. */
export function clearPlan() {
  try {
    sessionStorage.removeItem(KEY);
    sessionStorage.removeItem(ROOMS_KEY);
  } catch {
    // Storage blocked: nothing was saved to forget.
  }
}

export function loadPlan(): Layout | null {
  try {
    const text = sessionStorage.getItem(KEY);
    if (!text) return null;
    const file = parseEditorFile(text);
    return file.kind === "layout" ? file.layout : null;
  } catch {
    return null;
  }
}

/** What another step can ask for in the editor's URL. */
const Arrival = z.object({
  view: z.enum(["2d", "analyse", "3d"]).optional().catch(undefined),
  look: z
    .string()
    .regex(/^[a-z0-9-]{1,40}$/)
    .optional()
    .catch(undefined),
});
export type Arrival = z.infer<typeof Arrival>;

/** Read `?view=3d|analyse&look=<id>` and take it off the URL, so a refresh doesn't repeat it. */
export function takeArrival(): Arrival {
  const params = new URLSearchParams(window.location.search);
  const arrival = Arrival.parse({
    view: params.get("view") ?? undefined,
    look: params.get("look") ?? undefined,
  });
  if (params.has("view") || params.has("look")) {
    window.history.replaceState(null, "", window.location.pathname);
  }
  return arrival;
}
