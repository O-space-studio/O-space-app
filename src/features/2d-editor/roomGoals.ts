import { COOL_C, OUTDOOR_C } from "./airflow";
import type { RoomScore } from "./analysis";
import type { RoomInfo, RoomType } from "./roomTypes";
import type { SightCheck } from "./sightChecks";

/**
 * What each room should give its people, as plain goals that are met or
 * not: out of sight (or in view) as wanted, daylight, fresh air, staying
 * cool with the aircon on, and a living room that feels open. Every goal
 * not met is something to fix.
 */

export type GoalKind = "privacy" | "daylight" | "air" | "cool" | "space";

export interface RoomGoal {
  room: number;
  kind: GoalKind;
  /** "Bedroom is private". */
  label: string;
  /** Null while it's still being worked out (the airflow). */
  met: boolean | null;
  /** Why, in a few words. */
  detail: string;
  /** For a privacy goal from a sight check: out of sight or in view, and where it's looked from and at (floor, m). */
  want?: SightCheck["want"];
  eye?: SightCheck["eye"];
  target?: SightCheck["target"];
}

/** Rooms that daylight matters in. */
const DAYLIGHT: RoomType[] = ["living", "bedroom", "study", "kitchen", "other"];
/** Rooms fresh air matters in. "other" covers a gym, a play room and the like. */
const AIR: RoomType[] = [
  "living",
  "bedroom",
  "study",
  "kitchen",
  "bathroom",
  "other",
];
/** Rooms where staying cool matters, when there's an aircon or fan. */
const COOL: RoomType[] = ["living", "bedroom"];
/** Air hardly moves over more than this share: stuffy. */
const STUFFY = 0.5;
/** A living room that takes in this much of the home feels open. */
const OPEN_REACH = 0.5;

const pct = (x: number) => `${Math.round(x * 100)} %`;

/**
 * Whether daylight and fresh air count for a room, by its type alone. Plans
 * may still hold per-room choices (`wants`) from switches since removed;
 * they're ignored, so nothing hidden changes the result.
 */
const wanted = (info: RoomInfo) => ({
  daylight: DAYLIGHT.includes(info.type),
  air: AIR.includes(info.type),
});

/**
 * Every room's goals. Privacy is whether people can actually see in, from
 * the sight checks (`sightChecks`).
 */
export function roomGoals(
  scores: RoomScore[],
  infos: RoomInfo[],
  checks: SightCheck[],
): RoomGoal[] {
  const goals: RoomGoal[] = [];
  for (const s of scores) {
    const info = infos[s.room];
    if (!info) continue;
    const { name, type } = info;
    const wants = wanted(info);
    const add = (
      kind: GoalKind,
      label: string,
      met: boolean | null,
      detail: string,
    ) => goals.push({ room: s.room, kind, label, met, detail });

    const check = checks.find((c) => c.room === s.room);
    if (check) {
      goals.push({
        room: s.room,
        kind: "privacy",
        label: check.label,
        met: check.met,
        detail: check.detail,
        want: check.want,
        eye: check.eye,
        target: check.target,
      });
    }
    if (wants.daylight) {
      add(
        "daylight",
        `${name} gets daylight`,
        s.hasWindow,
        s.hasWindow ? "It has a window." : "It has no window.",
      );
    }
    if (wants.air) {
      const stuffy = s.stillShare !== null && s.stillShare > STUFFY;
      const shutIn = s.hasDoor && !s.openWindow;
      add(
        "air",
        `${name} gets fresh air`,
        shutIn ? false : s.stillShare === null ? null : !stuffy,
        shutIn
          ? s.hasWindow
            ? "With its door shut, its window is closed too."
            : "With its door shut, no window lets air in."
          : s.stillShare === null
            ? "Working out the airflow…"
            : stuffy
              ? `Air hardly moves over ${pct(s.stillShare)} of it.`
              : "The breeze reaches most of it.",
      );
    }
    // With its aircon on: judged on how cool it feels, so a fan's breeze
    // helps. Without: on ASHRAE 55's adaptive model, where people used to
    // open windows and fans are comfortable warmer, more so in a breeze.
    if (s.feelsC !== null && COOL.includes(type)) {
      const airC = s.meanTempC ?? OUTDOOR_C;
      if (s.comfortUpC === null) {
        add(
          "cool",
          `${name} stays cool`,
          s.feelsC <= COOL_C,
          `Feels like about ${s.feelsC.toFixed(0)} °C; the air is about ${airC.toFixed(0)} °C.`,
        );
      } else {
        add(
          "cool",
          `${name} stays cool`,
          airC <= s.comfortUpC,
          `No aircon on: the air is about ${airC.toFixed(0)} °C, and with its ${(s.breezeMs ?? 0).toFixed(1)} m/s breeze it’s comfortable up to ${s.comfortUpC.toFixed(1)} °C (ASHRAE 55’s model for homes cooled by open windows and fans).`,
        );
      }
    }
    if (type === "living") {
      add(
        "space",
        `${name} feels open`,
        s.reach >= OPEN_REACH,
        s.reach > 0
          ? `From a typical spot in it you see about ${Math.round(s.visibleAreaM2)} m² of your ${Math.round(s.visibleAreaM2 / s.reach)} m² home.`
          : "From most spots you see little of your home.",
      );
    }
  }
  return goals;
}

/** How many goals are met, out of those worked out. */
export function goalsMet(goals: RoomGoal[]) {
  const known = goals.filter((g) => g.met !== null);
  return {
    met: known.filter((g) => g.met).length,
    total: known.length,
    pending: goals.length - known.length,
  };
}
