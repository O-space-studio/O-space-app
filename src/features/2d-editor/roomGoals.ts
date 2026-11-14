import { COOL_C } from "./airflow";
import type { RoomScore } from "./analysis";
import type { RoomInfo, RoomType } from "./roomTypes";

/**
 * What each room should give its people, as plain goals that are met or
 * not: as private (or as open) as wanted, daylight, fresh air, staying cool
 * with the aircon on, and a living room that feels open. "7 of 9 goals met"
 * says more than a number out of 100, and every goal not met is something
 * to fix.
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
}

/** Rooms that daylight matters in, unless the user says otherwise. */
const DAYLIGHT: RoomType[] = ["living", "bedroom", "study", "kitchen", "other"];
/** Rooms fresh air matters in, unless the user says otherwise. */
const AIR: RoomType[] = ["living", "bedroom", "study", "kitchen", "bathroom"];
/** Rooms where staying cool matters, when there's an aircon. */
const COOL: RoomType[] = ["living", "bedroom"];
/** Air hardly moves over more than this share: stuffy. */
const STUFFY = 0.5;
/** A living room that takes in this much of the home feels open. */
const OPEN_REACH = 0.5;
/** Seen within this much of what's wanted counts as met. */
const NEAR = 0.2;

const pct = (x: number) => `${Math.round(x * 100)} %`;

/** How a room compares with how private it should be: close enough, too exposed, or could be more open. */
export function visibilityStatus(s: RoomScore): "ok" | "more" | "less" | null {
  if (s.exposure === null || s.target === null) return null;
  const off = s.exposure - s.target;
  return Math.abs(off) <= NEAR ? "ok" : off > 0 ? "less" : "more";
}

/** Whether daylight and fresh air count for a room: as the user set, or by its type. */
export const wanted = (info: RoomInfo) => ({
  daylight: info.wants.daylight ?? DAYLIGHT.includes(info.type),
  air: info.wants.air ?? AIR.includes(info.type),
});

export function roomGoals(scores: RoomScore[], infos: RoomInfo[]): RoomGoal[] {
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

    const status = visibilityStatus(s);
    if (
      status &&
      info.visibility !== "either" &&
      type !== "storage" &&
      type !== "corridor"
    ) {
      const open = s.target! > 0.5;
      add(
        "privacy",
        open ? `${name} is open to the living room` : `${name} is private`,
        status === "ok",
        status === "ok"
          ? s.shutHelps
            ? "When its door is shut."
            : `About ${pct(s.exposure!)} can be seen from the living room.`
          : status === "less"
            ? `About ${pct(s.exposure!)} can be seen from the front door or living room.`
            : `Only ${pct(s.exposure!)} can be seen from the living room.`,
      );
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
    if (s.meanTempC !== null && COOL.includes(type)) {
      add(
        "cool",
        `${name} stays cool`,
        s.meanTempC <= COOL_C,
        `About ${s.meanTempC.toFixed(0)} °C with the aircon on.`,
      );
    }
    if (type === "living") {
      add(
        "space",
        `${name} feels open`,
        s.reach >= OPEN_REACH,
        `From most spots you see ${pct(s.reach)} of your home.`,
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
