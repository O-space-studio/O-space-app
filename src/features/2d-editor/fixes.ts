import type { Grid } from "./airflow";
import { dividerCells, type RoomScore, type Rooms } from "./analysis";
import type { Vec } from "./geometry";
import type { GoalId } from "./goalPresets";
import { VISIBILITY_LABEL, type RoomDivider, type RoomInfo } from "./roomTypes";
import type { Doc } from "./types";
import { fromFloor } from "./walls3d";

/**
 * What to do about the score: the few changes that would help most, each
 * in plain words with one button. Worked out from the same room scores as
 * the score itself, so a fix always points at what's pulling it down.
 */

export type FixAction =
  /** Look for layout ideas for a goal, in the room at `target` (or anywhere). */
  | { kind: "ideas"; goalId: GoalId; target: Vec | null }
  /** Draw a room boundary, to mark a room the plan merged. */
  | { kind: "boundary" }
  /** Open a window fully. */
  | { kind: "open-window"; openingId: string }
  /** Add a fan, which happens in the 3D view. */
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

const SHOWN = 4;
/** Off target by more than this counts as a problem. */
const OFF = 0.2;
const pct = (x: number) => `${Math.round(x * 100)} %`;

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

/** For each room, the windows it opens onto. */
function windowsOf(g: Grid, doc: Doc, r: Rooms) {
  const windows = new Map(
    doc.openings.filter((o) => o.type === "window").map((o) => [o.id, o]),
  );
  const out = Array.from({ length: r.count }, () => new Set<string>());
  for (let k = 0; k < g.n; k++) {
    const id = g.gate[k] >= 0 ? g.gates[g.gate[k]] : null;
    if (!id || !windows.has(id)) continue;
    for (let e = k * 4; e < k * 4 + 4; e++) {
      const m = g.nb[e];
      if (m >= 0 && r.id[m] >= 0) out[r.id[m]].add(id);
    }
  }
  return out.map((ids) => [...ids].map((id) => windows.get(id)!));
}

export function fixesFor(
  g: Grid,
  doc: Doc,
  r: Rooms,
  infos: RoomInfo[],
  scores: RoomScore[],
  dividers: RoomDivider[],
  score: number,
): Fix[] {
  const fixes: Fix[] = [];
  const marked = bounded(g, doc, r, dividers);
  const windows = windowsOf(g, doc, r);
  const at = (room: number) => {
    const a = infos[room]?.anchor;
    return a ? fromFloor(doc, { x: a.x, y: a.z }) : null;
  };
  const userWalls = doc.walls.some((w) => w.origin === "user");

  for (const s of scores) {
    const info = infos[s.room];
    if (!info) continue;
    // Privacy: seen more, or less, than wanted.
    if (s.exposure !== null && s.target !== null) {
      const off = s.exposure - s.target;
      if (off > OFF) {
        fixes.push({
          id: `exposed-${s.room}`,
          title: `${s.name} can be seen from the living room`,
          why: `About ${pct(s.exposure)} of it is in view; you wanted it “${VISIBILITY_LABEL[info.visibility].toLowerCase()}”.`,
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
                actionLabel: "Mark its edge",
                action: { kind: "boundary" as const },
              }),
          impact: off * s.areaM2,
        });
      } else if (off < -OFF && userWalls) {
        fixes.push({
          id: `closed-${s.room}`,
          title: `Open up ${s.name}`,
          why: `Only ${pct(s.exposure)} of it can be seen from the living room; you wanted it more open.`,
          actionLabel: "Show ways to open it",
          action: { kind: "ideas", goalId: "open", target: null },
          impact: -off * s.areaM2,
        });
      }
    }
    // Air: lots of floor where the air hardly moves.
    if (
      s.stillShare !== null &&
      s.stillShare > 0.5 &&
      !["storage", "corridor"].includes(info.type)
    ) {
      const shut = windows[s.room].find((w) => (w.open ?? 1) < 1);
      fixes.push({
        id: `stuffy-${s.room}`,
        title: `${s.name} has stuffy corners`,
        why: `Air hardly moves over ${pct(s.stillShare)} of its floor.`,
        ...(shut
          ? {
              actionLabel: "Open its window fully",
              action: { kind: "open-window" as const, openingId: shut.id },
            }
          : {
              actionLabel: "Add a fan in 3D",
              action: { kind: "fan" as const },
            }),
        impact: (s.stillShare - 0.5) * s.areaM2,
      });
    }
    // A big living room may hide a room the plan didn't separate.
    if (info.type === "living" && s.areaM2 > 20 && !marked.has(s.room)) {
      fixes.push({
        id: `merged-${s.room}`,
        title: `Is part of ${s.name} really a bedroom or study?`,
        why: "If a room opens onto the living room with no door drawn, mark where it ends so we can judge it on its own.",
        actionLabel: "Mark a room",
        action: { kind: "boundary" },
        impact: 0.3 * s.areaM2 * 0.2,
      });
    }
    // The living room itself feels closed in.
    if (info.type === "living" && s.reach < 0.5 && userWalls) {
      fixes.push({
        id: `closed-in-${s.room}`,
        title: `${s.name} feels closed in`,
        why: `From most spots you see under half of your home.`,
        actionLabel: "Show ways to open up",
        action: { kind: "ideas", goalId: "open", target: null },
        impact: (0.5 - s.reach) * s.areaM2,
      });
    }
  }
  fixes.sort((a, b) => b.impact - a.impact);
  const top = fixes.slice(0, SHOWN);
  if (!top.length) {
    top.push({
      id: "fine",
      title:
        score >= 0.75
          ? "Your home already fits you well"
          : "Nothing stands out to fix",
      why:
        score >= 0.75
          ? "Every room is about as private and airy as you want. You can still add a room below."
          : "Try a layout idea below, or tell us more about your rooms.",
      impact: 0,
    });
  }
  return top;
}
