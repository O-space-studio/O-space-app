import type { Grid } from "./airflow";
import {
  dividerCells,
  roomOpenings,
  type RoomScore,
  type Rooms,
} from "./analysis";
import type { Vec } from "./geometry";
import type { GoalId } from "./goalPresets";
import { goalsMet, type RoomGoal } from "./roomGoals";
import { VISIBILITY_LABEL, type RoomDivider, type RoomInfo } from "./roomTypes";
import type { Doc } from "./types";
import { fromFloor } from "./walls3d";

/**
 * What to do about the room goals not met, biggest rooms first, each in
 * plain words with one button where there's something to press.
 */

export type FixAction =
  /** Look for layout ideas for a goal, in the room at `target` (or anywhere). */
  | {
      kind: "ideas";
      goalId: GoalId;
      target: Vec | null;
      /** Also try taking out walls the plan marks non-structural. */
      knockDown?: boolean;
    }
  /**
   * Draw a room boundary, to mark a room the plan merged; then, if given,
   * look for ideas for that goal there.
   */
  | {
      kind: "boundary";
      then?: { goalId: GoalId; target: Vec | null; room: string };
    }
  /** Open a window fully. */
  | { kind: "open-window"; openingId: string }
  /** Add a fan, on the plan in Check & improve. */
  | { kind: "fan" };

export interface Fix {
  id: string;
  title: string;
  why: string;
  /** The button's text; absent when there's nothing to press. */
  actionLabel?: string;
  action?: FixAction;
  /** How much it's pulling the score down, for ordering. */
  impact: number;
}

/** Rooms that one of the user's boundaries runs along. */
function bounded(g: Grid, doc: Doc, r: Rooms, dividers: RoomDivider[]) {
  const touched = new Set<number>();
  if (!dividers.length) return touched;
  const cut = dividerCells(g, doc, dividers);
  for (let k = 0; k < g.n; k++) {
    if (!cut[k]) continue;
    for (let e = k * 4; e < k * 4 + 4; e++) {
      const m = g.nb[e];
      if (m >= 0 && r.id[m] >= 0) touched.add(r.id[m]);
    }
  }
  return touched;
}

/**
 * A fix for every room goal not met, biggest rooms first, plus a nudge to
 * mark a room the plan may have merged into the living room.
 */
export function fixesFor(
  g: Grid,
  doc: Doc,
  r: Rooms,
  infos: RoomInfo[],
  scores: RoomScore[],
  goals: RoomGoal[],
  dividers: RoomDivider[],
): Fix[] {
  const fixes: Fix[] = [];
  const marked = bounded(g, doc, r, dividers);
  const openings = roomOpenings(g, doc, r);
  const at = (room: number) => {
    const a = infos[room]?.anchor;
    return a ? fromFloor(doc, { x: a.x, y: a.z }) : null;
  };
  const userWalls = doc.walls.some((w) => w.origin === "user");

  for (const goal of goals) {
    if (goal.met !== false) continue;
    const s = scores[goal.room];
    const info = infos[goal.room];
    if (!s || !info) continue;
    const base = {
      id: `${goal.kind}-${goal.room}`,
      title: goal.label.replace(
        / is | gets | feels | stays /,
        (w) => ` ${NOT[w.trim()]} `,
      ),
      why: goal.detail,
      impact: s.areaM2,
    };
    const shut = openings[goal.room]?.windows.find((w) => (w.open ?? 1) < 1);
    switch (goal.kind) {
      case "privacy": {
        const exposed = goal.want === "hidden";
        if (exposed) {
          fixes.push({
            ...base,
            title: goal.label,
            why: `${goal.detail} You wanted it “${VISIBILITY_LABEL[info.visibility].toLowerCase()}”.`,
            ...(marked.has(s.room)
              ? {
                  actionLabel: "Show ways to fix",
                  action: {
                    kind: "ideas" as const,
                    goalId: "privacy" as const,
                    target: at(s.room),
                  },
                }
              : {
                  actionLabel: "Show ways to fix",
                  action: {
                    kind: "boundary" as const,
                    then: {
                      goalId: "privacy" as const,
                      target: at(s.room),
                      room: s.name,
                    },
                  },
                }),
            impact: 1.5 * s.areaM2,
          });
        } else {
          fixes.push({
            ...base,
            title: goal.label,
            why: `${goal.detail} You wanted it in view.`,
            ...(userWalls
              ? {
                  actionLabel: "Show ways to open it",
                  action: {
                    kind: "ideas" as const,
                    goalId: "open" as const,
                    target: null,
                  },
                }
              : {}),
          });
        }
        break;
      }
      case "air":
        fixes.push({
          ...base,
          ...(shut
            ? {
                actionLabel: "Open its window fully",
                action: { kind: "open-window" as const, openingId: shut.id },
              }
            : {
                actionLabel: "Add a fan",
                action: { kind: "fan" as const },
              }),
        });
        break;
      case "cool":
        fixes.push({
          ...base,
          actionLabel: "Add a fan",
          action: { kind: "fan" },
          impact: 0.5 * s.areaM2,
        });
        break;
      case "space":
        fixes.push({
          ...base,
          why: `${goal.detail} Under half feels closed in.`,
          actionLabel: "Show ways to open up",
          // With none of the user's walls to move, look at knocking down.
          action: {
            kind: "ideas",
            goalId: "open",
            target: null,
            ...(!userWalls && { knockDown: true }),
          },
        });
        break;
      case "daylight":
        fixes.push({
          ...base,
          why: `${goal.detail} Best used for storage, or a room you mostly sleep in. Or change what the room is, in Walls.`,
          impact: 0.5 * s.areaM2,
        });
        break;
    }
  }
  // A big living room may hide a room the plan didn't separate.
  for (const s of scores) {
    const info = infos[s.room];
    if (info?.type !== "living" || s.areaM2 <= 20 || marked.has(s.room)) {
      continue;
    }
    fixes.push({
      id: `merged-${s.room}`,
      title: `Is part of ${s.name} really a bedroom or study?`,
      why: "If a room opens onto the living room with no door, draw a zone divider where it ends, so we can judge it on its own.",
      actionLabel: "Mark a room",
      action: { kind: "boundary" },
      impact: 0.06 * s.areaM2,
    });
  }
  fixes.sort((a, b) => b.impact - a.impact);
  const top = fixes;
  if (!top.length) {
    const { met, total } = goalsMet(goals);
    top.push({
      id: "fine",
      title:
        total && met === total
          ? "Every room goal is met"
          : "Nothing stands out to fix",
      why:
        total && met === total
          ? "Your home already fits you well. You can still add a room below."
          : "Try a layout idea below, or tell us more about your rooms.",
      impact: 0,
    });
  }
  return top;
}

/** The goal's verb, negated, for a fix's title. */
const NOT: Record<string, string> = {
  is: "isn’t",
  gets: "doesn’t get",
  feels: "doesn’t feel",
  stays: "doesn’t stay",
};
