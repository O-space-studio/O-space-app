"use client";

import { useEffect, useRef, type RefObject } from "react";
import { useJourney } from "@/lib/journey";
import { LOOKS } from "@/lib/looks";
import { rank } from "@/lib/rank";
import type { Furniture } from "@/lib/schema";
import {
  makeIdeas,
  styleAction,
  type AnalysisRooms,
  type Ideas,
} from "../ideas";
import type { Rooms } from "../rooms";
import type { RoomInfo } from "../roomTypes";
import { initialState, reducer } from "../state";
import type { Doc } from "../types";
import {
  finishesOf,
  type LookRender,
  type WalkPhoto,
  type useWalkPhotos,
} from "./useWalkPhotos";
import type { PhotoCamera } from "./View3D";

/**
 * Tries a walk-through photo in each of the quiz's looks, with each look's
 * full AI style (finishes, paint, floors, furniture): the style goes on a
 * copy of the home, shown in the 3D view only while the photo is taken
 * again from the same spot, then each is made realistic. The user's own
 * design isn't changed.
 */
export function useTryLooks(opts: {
  camera: RefObject<PhotoCamera | null>;
  doc: Doc;
  found: Rooms | null;
  of: readonly (RoomInfo | null)[];
  analysis: AnalysisRooms | null;
  ideas: Ideas | null;
  onIdeas: (ideas: Ideas) => void;
  /** The pieces the applied idea added, swapped out in each look. */
  ideaPieces: Furniture[];
  walkPhotos: ReturnType<typeof useWalkPhotos>;
  /** The home to show in the 3D view instead of the real one, or null. */
  onPreview: (doc: Doc | null) => void;
}) {
  const journey = useJourney();
  // The AI and the re-shots take a while: read the plan as it is by then.
  const latest = useRef({ ...opts, journey });
  useEffect(() => {
    latest.current = { ...opts, journey };
  });

  return async (photo: WalkPhoto) => {
    const { camera, doc, found, of, analysis, ideas, ideaPieces, journey } =
      latest.current;
    const { update, makeReal } = latest.current.walkPhotos;
    const stop = (tryError: string) =>
      update(photo.id, { trying: undefined, tryError });
    if (!LOOKS.some((l) => l.id === journey.look)) {
      stop("Take the quiz first: it picks your three looks.");
      return;
    }
    if (!camera.current) {
      stop(
        "Walk through to try your looks: they're taken from where you stood.",
      );
      return;
    }
    const picks = rank(journey.quiz);
    update(photo.id, {
      trying: "Styling your 3 looks…",
      tryError: undefined,
      looks: undefined,
    });

    let made = ideas?.found === found ? ideas : null;
    if (!made) {
      try {
        const result = await makeIdeas(doc, found, of, journey.quiz, picks);
        if ("error" in result) return stop(result.error);
        made = result;
        latest.current.onIdeas(result);
      } catch {
        return stop(
          "Couldn't reach the stylist. Check your connection and try again.",
        );
      }
    }

    const looks: LookRender[] = [];
    try {
      for (const [i, look] of picks.entries()) {
        const idea = made.byLook[look.id];
        const cam = latest.current.camera.current;
        if (!idea) continue;
        if (!cam) return stop("The walk ended before your looks were ready.");
        update(photo.id, {
          trying: `Setting up ${look.name} (${i + 1} of ${picks.length})…`,
        });
        const { action } = styleAction(
          idea,
          made.rooms,
          doc,
          found,
          of,
          analysis,
          ideaPieces,
        );
        const preview = reducer(
          { ...initialState, phase: "edit", doc },
          action,
        ).doc;
        latest.current.onPreview(preview);
        const shot = await cam.shoot(photo.pose, preview);
        looks.push({
          lookId: look.id,
          name: look.name,
          shot,
          finishes: finishesOf(preview),
        });
      }
    } catch {
      return stop("The walk ended before your looks were ready.");
    } finally {
      latest.current.onPreview(null);
    }

    if (looks.length === 0)
      return stop("Your looks couldn't be styled. Try again.");
    update(photo.id, { trying: undefined, looks });
    for (const l of looks) void makeReal(photo, { lookId: l.lookId }, l);
  };
}
