import type { PieceId } from "./furniture";
import type { GoalPreset } from "./goalPresets";
import type { RoomType, Visibility } from "./roomTypes";

/**
 * A space the user asks for, in their words rather than ours: what kind of
 * space (a room with a door, a nook behind a screen, an open area), how big
 * (S, M, L, each with what it typically fits) and what it's for. The
 * purpose decides what makes a spot good for it, and the reasons shown.
 */

export const SPACE_KINDS = ["enclosed", "nook", "open"] as const;
export type SpaceKind = (typeof SPACE_KINDS)[number];

export const SPACE_SIZES = ["S", "M", "L"] as const;
export type SpaceSize = (typeof SPACE_SIZES)[number];

export const PURPOSES = [
  "sleep",
  "guests",
  "work",
  "kids",
  "exercise",
  "chill",
] as const;
export type Purpose = (typeof PURPOSES)[number];

export interface Space {
  kind: SpaceKind;
  size: SpaceSize;
  purpose: Purpose;
}

export const KIND_LABEL: Record<SpaceKind, { label: string; about: string }> = {
  enclosed: { label: "Room", about: "Walls and a door" },
  nook: { label: "Nook", about: "A screen, open on one side" },
  open: { label: "Open area", about: "No walls, just marked out" },
};

export const PURPOSE_LABEL: Record<Purpose, string> = {
  sleep: "Sleep",
  guests: "Guests",
  work: "Work",
  kids: "Kids' play",
  exercise: "Exercise",
  chill: "Chill",
};

/** Floor area for each size, m²: rooms and nooks, and open areas. */
const AREA: Record<"walled" | "open", Record<SpaceSize, [number, number]>> = {
  walled: { S: [5, 7], M: [7, 10], L: [10, 13] },
  open: { S: [3, 4.5], M: [5, 7], L: [8, 12] },
};

export const spaceArea = (s: Pick<Space, "kind" | "size">) =>
  AREA[s.kind === "open" ? "open" : "walled"][s.size];

/**
 * What each size fits, by purpose: the furniture placed to prove it, and
 * the line shown on the size button. The first set that fits is used.
 */
export function furnitureFor(space: Space): PieceId[][] {
  const { size, purpose } = space;
  switch (purpose) {
    case "sleep":
      return size === "S"
        ? [["single-bed", "wardrobe"]]
        : size === "M"
          ? [
              ["queen-bed", "wardrobe"],
              ["cot", "wardrobe", "nursing-chair"],
            ]
          : [
              ["queen-bed", "wardrobe", "desk"],
              ["single-bed", "single-bed", "wardrobe"],
            ];
    case "guests":
      return size === "S"
        ? [["single-bed", "wardrobe"]]
        : size === "M"
          ? [
              ["queen-bed", "wardrobe"],
              ["super-single", "wardrobe"],
            ]
          : [
              ["queen-bed", "wardrobe", "desk"],
              ["single-bed", "single-bed", "wardrobe"],
            ];
    case "work":
      return size === "S"
        ? [["desk", "shelf"]]
        : size === "M"
          ? [["desk", "shelf", "armchair"]]
          : [["desk", "desk", "shelf"]];
    case "kids":
      return size === "S"
        ? [["play-mat"]]
        : size === "M"
          ? [["play-mat", "toy-shelf"]]
          : [["play-mat", "toy-shelf", "desk"]];
    case "exercise":
      return size === "S"
        ? [["yoga-mat"]]
        : size === "M"
          ? [["bench", "weights-rack"]]
          : [["yoga-mat", "bench", "weights-rack"]];
    case "chill":
      return size === "S"
        ? [["armchair"]]
        : size === "M"
          ? [["armchair", "armchair", "shelf"]]
          : [["armchair", "armchair", "shelf", "yoga-mat"]];
  }
}

/** What a size fits, in a few words, for the size buttons. */
export function fitsLine(space: Space) {
  const [lo, hi] = spaceArea(space);
  const sets = furnitureFor(space).map((set) =>
    set
      .map((id) => FIT_WORDS[id])
      .join(" + ")
      .replace(/(\w[\w ]*) \+ \1/, "two $1s"),
  );
  return `${lo}–${hi} m²: ${sets.join(", or ")}`;
}

const FIT_WORDS: Record<PieceId, string> = {
  "single-bed": "single bed",
  "super-single": "super single bed",
  "queen-bed": "queen bed",
  cot: "cot",
  wardrobe: "wardrobe",
  desk: "desk",
  "nursing-chair": "nursing chair",
  shelf: "shelf",
  "play-mat": "play mat",
  "toy-shelf": "toy shelf",
  "yoga-mat": "yoga mat",
  bench: "bench",
  armchair: "armchair",
  "weights-rack": "weights rack",
};

/** What the new space is tagged as, so its goals and the analysis see it right. */
const PURPOSE_ROOM: Record<
  Purpose,
  { type: RoomType; visibility: Visibility; name: string }
> = {
  sleep: { type: "bedroom", visibility: "hidden", name: "Bedroom" },
  guests: { type: "bedroom", visibility: "hidden", name: "Guest room" },
  work: { type: "study", visibility: "either", name: "Study" },
  kids: { type: "other", visibility: "in-full-view", name: "Play area" },
  exercise: { type: "other", visibility: "either", name: "Exercise area" },
  chill: { type: "other", visibility: "either", name: "Chill-out area" },
};

/** What a space is called on the plan: "Bedroom", "Study nook", "Play area". */
export function spaceName(space: Space) {
  const base = PURPOSE_ROOM[space.purpose].name;
  return space.kind === "nook" && space.purpose === "work"
    ? "Study nook"
    : base;
}

/**
 * A space as the search's goal: its size band, its kind's way of building
 * (a wall with a door, a screen, or just marking it), and what it's for.
 */
export function goalForSpace(space: Space): GoalPreset {
  const [lo, hi] = spaceArea(space);
  const room = PURPOSE_ROOM[space.purpose];
  const quiet = ["sleep", "guests", "work"].includes(space.purpose);
  return {
    id: "space",
    label: spaceName(space),
    description: fitsLine(space),
    newRoomLabel: spaceName(space),
    newRoomType: room.type,
    newRoomVisibility: room.visibility,
    targetRoomOnly: true,
    needsWindow: space.purpose === "sleep" || space.purpose === "guests",
    minShortM: space.kind === "open" ? 1.5 : 1.8,
    minNewRoomArea: lo,
    maxNewRoomArea: hi,
    weights: {
      visibility: quiet ? 0.8 : 0.4,
      breeze: 0.5,
      cool: 0.3,
      stillPenalty: 0.5,
      windowSight: space.purpose === "work" ? 1 : 0.4,
      keepAir: 0.5,
    },
    moves: space.kind === "open" ? ["split"] : ["close", "split"],
    styles:
      space.kind === "enclosed"
        ? ["door"]
        : space.kind === "nook"
          ? ["screen"]
          : ["mark"],
    space,
  };
}
