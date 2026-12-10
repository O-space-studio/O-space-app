"use client";

import { useRef, useState } from "react";
import type { Lighting } from "../lighting";
import type { CameraPose } from "../photo";
import { makePhotoReal } from "../server/photo";
import type { Doc } from "../types";

/** A photo taken in the walk-through, and the AI's realistic version once made. */
export interface WalkPhoto {
  id: number;
  /** The view as taken: a JPEG data URL. */
  shot: string;
  /** Where the camera was, to take it again in another look. */
  pose: CameraPose;
  /** The O.space finishes on the walls and the time of day, as when taken. */
  finishes: string[];
  lighting: Lighting;
  /** The realistic version, a data URL. */
  real?: string;
  making?: boolean;
  error?: string;
}

/**
 * The walk-through's photos for this visit, newest last. Making one
 * realistic carries on while the viewer is closed.
 */
export function useWalkPhotos() {
  const [photos, setPhotos] = useState<WalkPhoto[]>([]);
  const nextId = useRef(1);
  const update = (id: number, change: Partial<WalkPhoto>) =>
    setPhotos((all) => all.map((p) => (p.id === id ? { ...p, ...change } : p)));

  /** Keeps a new photo; returns its id. */
  const add = (
    shot: string,
    pose: CameraPose,
    doc: Doc,
    lighting: Lighting,
  ) => {
    const id = nextId.current++;
    const finishes = doc.surfaces.flatMap((s) =>
      s.finishes.map((f) => f.material),
    );
    setPhotos((all) => [...all, { id, shot, pose, finishes, lighting }]);
    return id;
  };

  const makeReal = async (photo: WalkPhoto) => {
    update(photo.id, { making: true, error: undefined });
    try {
      const result = await makePhotoReal({
        shot: photo.shot,
        finishes: photo.finishes,
        lighting: photo.lighting,
      });
      update(
        photo.id,
        result.ok
          ? { making: false, real: result.image }
          : { making: false, error: result.error },
      );
    } catch {
      // Offline, or the server didn't answer.
      update(photo.id, {
        making: false,
        error:
          "Couldn't reach the server. Check your connection and try again.",
      });
    }
  };

  return { photos, add, makeReal };
}

/** The file a photo downloads as: its number, and whether it's the realistic one. */
export function photoFile(photo: WalkPhoto, n: number, real: boolean) {
  const url = real ? photo.real! : photo.shot;
  const ext = url.startsWith("data:image/png") ? "png" : "jpg";
  return { url, name: `o-space-photo-${n}${real ? "-realistic" : ""}.${ext}` };
}

/** Saves files one after another, as the browser allows. */
export function downloadAll(files: { url: string; name: string }[]) {
  files.forEach(({ url, name }, i) =>
    // Spaced out: some browsers drop downloads started in the same moment.
    setTimeout(() => {
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
    }, i * 300),
  );
}
