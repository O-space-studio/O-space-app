"use client";

import { useDeferredValue, useMemo } from "react";
import { gridFor, type AirField } from "../airflow";
import {
  dividerCells,
  doorsShut,
  exposureField,
  roomScores,
  rooms,
} from "../analysis";
import { circulation } from "../circulation";
import { dayMaps } from "../dayMaps";
import { fixesFor } from "../fixes";
import type { Vec } from "../geometry";
import { isovist, type VisField } from "../isovist";
import { roomGoals } from "../roomGoals";
import { describeRooms, type RoomDivider, type RoomTag } from "../roomTypes";
import { guestEyes, sightChecks } from "../sightChecks";
import type { Doc } from "../types";
import { fromFloor, toFloor } from "../walls3d";

/**
 * The Analyse step's rooms, scores, goals and fixes for a plan. It works on
 * a deferred copy of the plan, so dragging a wall stays smooth and this
 * catches up between moves. `doc` is that copy: anything that pairs a
 * result with drawing coordinates must use it, not the live plan.
 */
export function useAnalysis(
  liveDoc: Doc,
  on: boolean,
  eye: Vec | null,
  dividers: RoomDivider[],
  tags: RoomTag[],
  visibility: VisField | null,
  air: AirField | null,
  /** Which lenses are shown: only those are worked out. */
  lenses: { eye: boolean; day: boolean; walks: boolean },
) {
  const doc = useDeferredValue(liveDoc);
  const grid = useMemo(() => (on ? gridFor(doc) : null), [on, doc]);
  const roomMap = useMemo(
    () => (grid ? rooms(grid, dividerCells(grid, doc, dividers)) : null),
    [grid, doc, dividers],
  );
  const infos = useMemo(
    () => (grid && roomMap ? describeRooms(grid, doc, roomMap, tags) : []),
    [grid, roomMap, doc, tags],
  );
  // Where the viewer stands: where the user put them, or the living room.
  const viewer = useMemo(() => {
    if (eye) return eye;
    const at = infos.find((i) => i.type === "living")?.anchor;
    return at ? fromFloor(doc, { x: at.x, y: at.z }) : null;
  }, [eye, infos, doc]);
  const eyeView = useMemo(() => {
    const at = lenses.eye && grid && viewer && toFloor(doc, viewer);
    return grid && at ? isovist(grid, at.x, at.y) : null;
  }, [lenses.eye, grid, viewer, doc]);
  // A day at home: how busy each spot is, and what's seen from where
  // people sit.
  const day = useMemo(
    () =>
      lenses.day && grid && roomMap && infos.length
        ? dayMaps(grid, doc, roomMap, infos)
        : null,
    [lenses.day, grid, roomMap, doc, infos],
  );
  // How people walk through the home.
  const circ = useMemo(
    () =>
      lenses.walks && grid && roomMap ? circulation(grid, doc, roomMap) : null,
    [lenses.walks, grid, roomMap, doc],
  );
  // Which open floor a guest can see, from the front door and walking to
  // the shared rooms, with the inside doors open, and shut; and whether each
  // room is out of sight (or in view) as wanted.
  const sight = useMemo(() => {
    if (!grid || !roomMap || !circ) return null;
    const points = guestEyes(grid, doc, roomMap, infos, circ);
    const shut = doorsShut(grid, doc);
    return {
      seen: exposureField(grid, points),
      shut: shut === grid ? null : exposureField(shut, points),
      checks: sightChecks(grid, doc, roomMap, infos, circ),
    };
  }, [grid, roomMap, doc, infos, circ]);
  const seen = sight?.seen ?? null;
  const scores = useMemo(
    () =>
      grid && roomMap && visibility
        ? roomScores(grid, roomMap, visibility, air, infos, seen, {
            doc,
            seenShut: sight?.shut,
          })
        : null,
    [grid, roomMap, visibility, air, infos, seen, sight, doc],
  );
  const checks = sight?.checks ?? null;
  const goals = useMemo(
    () => (scores && checks ? roomGoals(scores, infos, checks) : null),
    [scores, infos, checks],
  );
  const fixes = useMemo(
    () =>
      grid && roomMap && scores && goals
        ? fixesFor(grid, doc, roomMap, infos, scores, goals, dividers)
        : [],
    [grid, doc, roomMap, infos, scores, goals, dividers],
  );
  return {
    doc,
    grid,
    viewer,
    eyeView,
    roomMap,
    infos,
    day,
    circ,
    scores,
    goals,
    fixes,
  };
}
