"use client";

import { useRef, useState } from "react";
import type { Lighting } from "../lighting";
import type { CameraPose } from "../photo";
import { makePhotoReal } from "../server/photo";
import type { Doc } from "../types";

/** A view to make realistic: the 3D shot, its wall finishes, and the AI's version once made. */
export interface Render {
  /** The view as taken: a JPEG data URL. */
  shot: string;
  /** The O.space finishes on the walls when taken. */
  finishes: string[];
  /** The realistic version, a data URL. */
  real?: string;
  making?: boolean;
  error?: string;
}

/** The same photo in one of the quiz's looks, with its full AI style. */
export interface LookRender extends Render {
  lookId: string;
  name: string;
}

/** A photo taken in the walk-through, and the versions made of it. */
export interface WalkPhoto extends Render {
  id: number;
  /** Where the camera was, to take it again in another look. */
  pose: CameraPose;
  lighting: Lighting;
  /** The photo in each of the quiz's looks, once tried. */
  looks?: LookRender[];
  /** What trying the looks is doing now, or why it stopped. */
  trying?: string;
  tryError?: string;
}

/** Which render of a photo: its own, or one of its looks. */
export type Which = "own" | { lookId: string };

/** The O.space finishes on a doc's walls. */
/** Each once: a look panels many walls, and the server takes at most 20. */
export const finishesOf = (doc: Doc) => [
  ...new Set(doc.surfaces.flatMap((s) => s.finishes.map((f) => f.material))),
];

/**
 * The walk-through's photos for this visit, newest last. Making one
 * realistic carries on while the viewer is closed.
 */
export function useWalkPhotos() {
  const [photos, setPhotos] = useState<WalkPhoto[]>([]);
  const nextId = useRef(1);
  const update = (id: number, change: Partial<WalkPhoto>) =>
    setPhotos((all) => all.map((p) => (p.id === id ? { ...p, ...change } : p)));
  const updateRender = (id: number, which: Which, change: Partial<Render>) =>
    setPhotos((all) =>
      all.map((p) => {
        if (p.id !== id) return p;
        if (which === "own") return { ...p, ...change };
        return {
          ...p,
          looks: p.looks?.map((l) =>
            l.lookId === which.lookId ? { ...l, ...change } : l,
          ),
        };
      }),
    );

  /** Keeps a new photo; returns its id. */
  const add = (
    shot: string,
    pose: CameraPose,
    doc: Doc,
    lighting: Lighting,
  ) => {
    const id = nextId.current++;
    const photo = { id, shot, pose, finishes: finishesOf(doc), lighting };
    setPhotos((all) => [...all, photo]);
    return id;
  };

  /** Has the AI make one render of `photo` realistic. */
  const makeReal = async (photo: WalkPhoto, which: Which, render: Render) => {
    updateRender(photo.id, which, { making: true, error: undefined });
    try {
      const result = await makePhotoReal({
        shot: render.shot,
        finishes: render.finishes,
        lighting: photo.lighting,
      });
      updateRender(
        photo.id,
        which,
        result.ok
          ? { making: false, real: result.image }
          : { making: false, error: result.error },
      );
    } catch {
      // Offline, or the server didn't answer.
      updateRender(photo.id, which, {
        making: false,
        error:
          "Couldn't reach the server. Check your connection and try again.",
      });
    }
  };

  return { photos, add, update, makeReal };
}

/** One version of a photo to show: the 3D shot, its realistic one, or a look's. */
export interface Version {
  key: string;
  label: string;
  url: string;
}

/** Every version of a photo there is so far, the 3D shot first. */
export function versionsOf(photo: WalkPhoto): Version[] {
  return [
    { key: "3d", label: "3D view", url: photo.shot },
    ...(photo.real
      ? [{ key: "real", label: "Realistic", url: photo.real }]
      : []),
    ...(photo.looks ?? []).map((l) => ({
      key: l.lookId,
      label: l.real ? l.name : `${l.name} (3D)`,
      url: l.real ?? l.shot,
    })),
  ];
}

/** The version `key` of a photo, or its best one: realistic if made, else the 3D shot. */
export function pickVersion(photo: WalkPhoto, key: string): Version {
  const versions = versionsOf(photo);
  return (
    versions.find((v) => v.key === key) ??
    versions.find((v) => v.key === "real") ??
    versions[0]
  );
}

/**
 * The version `key` to compare `shown` with, or null when not comparing, or
 * when it's the one shown or not there (any more).
 */
export function compareWith(
  photo: WalkPhoto,
  shown: Version,
  key: string | null,
): Version | null {
  if (key === null || key === shown.key) return null;
  return versionsOf(photo).find((v) => v.key === key) ?? null;
}

/** Whether the AI is still making the render a version shows. */
export function versionMaking(photo: WalkPhoto, key: string) {
  if (key === "3d" || key === "real") return !!photo.making;
  return !!photo.looks?.find((l) => l.lookId === key)?.making;
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** The file a version of photo `n` downloads as. */
export function versionFile(version: Version, n: number) {
  const ext = version.url.startsWith("data:image/png") ? "png" : "jpg";
  const what = version.key === "3d" ? "" : `-${slug(version.label)}`;
  return { url: version.url, name: `o-space-photo-${n}${what}.${ext}` };
}

/** Every realistic image of every photo, as files. */
export function realFiles(photos: WalkPhoto[]) {
  return photos.flatMap((p, i) =>
    versionsOf(p)
      .filter(
        (v) =>
          v.key === "real" ||
          p.looks?.some((l) => l.lookId === v.key && l.real),
      )
      .map((v) => versionFile(v, i + 1)),
  );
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
