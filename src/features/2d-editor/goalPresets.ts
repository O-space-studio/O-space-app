import type { RoomType, Visibility } from "./roomTypes";
import { goalForSpace, type Space } from "./spaces";

/**
 * What the user wants a layout suggestion to achieve. Each goal turns into
 * rules for which panel-wall changes are tried and how they're judged, so
 * suggestions are worked out the same way every time, with no AI involved.
 */

export const GOAL_IDS = [
  "nursery",
  "wfh",
  "bedroom",
  "screen",
  "open",
] as const;
/**
 * The goals people pick, plus "privacy" (making one room more private, from
 * the fix list) and "space" (a space the user described: see `spaces.ts`).
 */
export type GoalId = (typeof GOAL_IDS)[number] | "privacy" | "space";

export type Move = "split" | "close" | "slide" | "delete" | "widen";

export interface GoalPreset {
  id: GoalId;
  /** The chip's text, and the line under it saying what it's for. */
  label: string;
  description: string;
  /** What the new room is called in the explanation, and what it's tagged as. */
  newRoomLabel: string;
  newRoomType: RoomType;
  newRoomVisibility: Visibility;
  /** Only change walls in the room the user picks; otherwise the whole plan. */
  targetRoomOnly: boolean;
  /** The new room must have a window (a nursery or bedroom needs daylight). */
  needsWindow: boolean;
  /** The new room must be at least this wide, m. */
  minShortM: number;
  /** Neither part of a split room may be smaller than this, m². */
  minNewRoomArea: number;
  /** The new room may be at most this big, m² (a space's size band). */
  maxNewRoomArea?: number;
  /** The ways it may be built; all of them when absent. */
  styles?: ("door" | "screen" | "mark")[];
  /** The space the user described, for a "space" goal. */
  space?: Space;
  /** How much each concern counts for this goal, 0–1, the finer score layout ideas are ranked by after room goals. */
  weights: {
    visibility: number;
    breeze: number;
    cool: number;
    /** Penalise dead air in the new room. */
    stillPenalty: number;
    /** Reward a window that can be seen from the new room. */
    windowSight: number;
    /** Penalise cutting the home's fresh air by more than 15 %. */
    keepAir: number;
  };
  moves: Move[];
}

export const GOALS: Record<GoalId, GoalPreset> = {
  nursery: {
    id: "nursery",
    label: "Add a nursery",
    description: "A quiet room with a door for baby, with fresh air.",
    newRoomLabel: "Nursery",
    newRoomType: "bedroom",
    newRoomVisibility: "hidden",
    targetRoomOnly: true,
    needsWindow: true,
    minShortM: 2.1,
    minNewRoomArea: 6.5,
    weights: {
      visibility: 0.9,
      breeze: 0.8,
      cool: 0.5,
      stillPenalty: 1,
      windowSight: 0,
      keepAir: 0,
    },
    moves: ["close", "split", "slide"],
  },
  wfh: {
    id: "wfh",
    label: "Add a home office",
    description: "A private corner to work in, ideally by a window.",
    newRoomLabel: "Home office",
    newRoomType: "study",
    newRoomVisibility: "private",
    targetRoomOnly: true,
    needsWindow: false,
    minShortM: 1.8,
    minNewRoomArea: 4,
    weights: {
      visibility: 0.9,
      breeze: 0.4,
      cool: 0.4,
      stillPenalty: 0.3,
      windowSight: 1,
      keepAir: 0,
    },
    moves: ["close", "split", "slide"],
  },
  bedroom: {
    id: "bedroom",
    label: "Add a guest room",
    description: "A proper room with a door for visitors.",
    newRoomLabel: "Guest room",
    newRoomType: "bedroom",
    newRoomVisibility: "hidden",
    targetRoomOnly: true,
    needsWindow: true,
    minShortM: 2.1,
    minNewRoomArea: 7.5,
    weights: {
      visibility: 0.9,
      breeze: 0.5,
      cool: 0.5,
      stillPenalty: 0.5,
      windowSight: 0,
      keepAir: 0,
    },
    moves: ["close", "split", "slide"],
  },
  screen: {
    id: "screen",
    label: "Hide the kitchen",
    description:
      "Screen cooking mess from the living room and keep the breeze.",
    newRoomLabel: "Kitchen",
    newRoomType: "kitchen",
    newRoomVisibility: "hidden",
    targetRoomOnly: true,
    needsWindow: false,
    minShortM: 1.8,
    minNewRoomArea: 2.5,
    weights: {
      visibility: 1,
      breeze: 0.6,
      cool: 0.3,
      stillPenalty: 0.3,
      windowSight: 0,
      keepAir: 1,
    },
    // Only where the user marked the kitchen: we can't tell where cooking
    // happens in an open room, so we never carve a new kitchen out of it.
    moves: ["close", "slide"],
  },
  open: {
    id: "open",
    label: "Make it feel bigger",
    description:
      "Take out or open up your panel walls for more space and light.",
    newRoomLabel: "",
    newRoomType: "living",
    newRoomVisibility: "in-full-view",
    targetRoomOnly: false,
    needsWindow: false,
    minShortM: 0,
    minNewRoomArea: 0,
    weights: {
      visibility: 1,
      breeze: 0.6,
      cool: 0.3,
      stillPenalty: 0,
      windowSight: 0,
      keepAir: 0,
    },
    moves: ["delete", "widen"],
  },
  privacy: {
    id: "privacy",
    label: "Make a room more private",
    description: "A panel wall along its open side, with a door or a screen.",
    newRoomLabel: "",
    newRoomType: "other",
    newRoomVisibility: "private",
    targetRoomOnly: true,
    needsWindow: false,
    minShortM: 0,
    minNewRoomArea: 0,
    weights: {
      visibility: 1,
      breeze: 0.5,
      cool: 0.3,
      stillPenalty: 0.3,
      windowSight: 0,
      keepAir: 0,
    },
    moves: ["close"],
  },
  // Stands in for whatever space the user describes; the search builds the
  // real one from the request (`goalForSpace`).
  space: goalForSpace({ kind: "enclosed", size: "M", purpose: "sleep" }),
};
