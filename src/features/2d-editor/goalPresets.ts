import type { RoomType, Visibility } from "./roomTypes";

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
export type GoalId = (typeof GOAL_IDS)[number];

export type Move = "split" | "slide" | "delete" | "widen";

export interface GoalPreset {
  id: GoalId;
  /** The chip's text. */
  label: string;
  /** What the new room is called in the explanation, and what it's tagged as. */
  newRoomLabel: string;
  newRoomType: RoomType;
  newRoomVisibility: Visibility;
  /** Only change walls in the room the user picks; otherwise the whole plan. */
  targetRoomOnly: boolean;
  /** true: a new wall must have a 900 mm door; "any": solid or open-ended walls too. */
  requireDoor: boolean | "any";
  /** Neither part of a split room may be smaller than this, m². */
  minNewRoomArea: number;
  /** How much each concern counts for this goal, 0–1, over the user's own priorities. */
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
    label: "+ Nursery",
    newRoomLabel: "Nursery",
    newRoomType: "bedroom",
    newRoomVisibility: "hidden",
    targetRoomOnly: true,
    requireDoor: true,
    minNewRoomArea: 6.5,
    weights: {
      visibility: 0.9,
      breeze: 0.8,
      cool: 0.5,
      stillPenalty: 1,
      windowSight: 0,
      keepAir: 0,
    },
    moves: ["split", "slide"],
  },
  wfh: {
    id: "wfh",
    label: "+ WFH Nook",
    newRoomLabel: "WFH nook",
    newRoomType: "study",
    newRoomVisibility: "private",
    targetRoomOnly: true,
    requireDoor: "any",
    minNewRoomArea: 4,
    weights: {
      visibility: 0.9,
      breeze: 0.4,
      cool: 0.4,
      stillPenalty: 0.3,
      windowSight: 1,
      keepAir: 0,
    },
    moves: ["split", "slide"],
  },
  bedroom: {
    id: "bedroom",
    label: "+ Guest Bedroom",
    newRoomLabel: "Guest bedroom",
    newRoomType: "bedroom",
    newRoomVisibility: "hidden",
    targetRoomOnly: true,
    requireDoor: true,
    minNewRoomArea: 7.5,
    weights: {
      visibility: 0.9,
      breeze: 0.5,
      cool: 0.5,
      stillPenalty: 0.5,
      windowSight: 0,
      keepAir: 0,
    },
    moves: ["split", "slide"],
  },
  screen: {
    id: "screen",
    label: "Hide Clutter / Kitchen",
    newRoomLabel: "Screened area",
    newRoomType: "kitchen",
    newRoomVisibility: "hidden",
    targetRoomOnly: true,
    requireDoor: "any",
    minNewRoomArea: 2.5,
    weights: {
      visibility: 1,
      breeze: 0.6,
      cool: 0.3,
      stillPenalty: 0.3,
      windowSight: 0,
      keepAir: 1,
    },
    moves: ["split", "slide"],
  },
  open: {
    id: "open",
    label: "Open Up Space",
    newRoomLabel: "",
    newRoomType: "living",
    newRoomVisibility: "in-full-view",
    targetRoomOnly: false,
    requireDoor: "any",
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
};
