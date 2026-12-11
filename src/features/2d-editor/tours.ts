/** One stop of a tour: the element it lights up, and a line about it. */
export interface TourStep {
  /** A CSS selector for the element. A step whose element isn't there is skipped. */
  target: string;
  title: string;
  body: string;
}

export type TourId =
  "plan" | "scale" | "walls" | "rooms" | "analyse" | "3d" | "furniture";

/**
 * A short tour for each part of the editor, shown the first time it opens.
 * Kept to a line a step: people found the editor wordy, so the tour shows
 * where things are and lets the page do the rest.
 */
export const TOURS: Record<TourId, TourStep[]> = {
  plan: [
    {
      target: '[aria-label="Your project"]',
      title: "Your project, step by step",
      body: "Draw your flat, check it, pick a look, see it in 3D, then get a price.",
    },
    {
      target: "#start-options",
      title: "Start with your floor plan",
      body: "Upload a photo of it, or pick an HDB template.",
    },
    {
      target: '[aria-label="Back and next"]',
      title: "Then press Next",
      body: "If anything's missing, Next shows you where.",
    },
  ],
  scale: [
    {
      target: "#scale-measure",
      title: "Set the scale",
      body: "Give one wall's real length, so every size is right. Templates come filled in.",
    },
  ],
  walls: [
    {
      target: '[aria-label="Editing tools"]',
      title: "Your tools",
      body: "Draw walls, doors and windows. Hover a tool for its shortcut.",
    },
    {
      target: '[aria-keyshortcuts="O"]',
      title: "ö.Wall",
      body: "Draws a new wall of ö.Wall panels: the part you buy.",
    },
    {
      target: "main",
      title: "Edit on the plan",
      body: "Click anything to select it. Drag a wall to move it. Scroll to zoom.",
    },
    {
      target: '[aria-label="Selection properties"]',
      title: "Details",
      body: "What you select shows its settings here.",
    },
  ],
  // Shown on Walls once the plan has rooms, after the walls tour: a room's
  // type is only set from its label, which nothing else points to.
  rooms: [
    {
      target: 'g[aria-label^="Room: "]',
      title: "Set each room's type",
      body: "Click a room's name to set its type, like bedroom or kitchen. Check & improve uses it.",
    },
    {
      target: "#rooms-panel",
      title: "? means we guessed",
      body: "A dashed ? label is our guess at a room. Click it to confirm, and the ? goes.",
    },
  ],
  analyse: [
    {
      target: '[aria-label="Show on the plan"]',
      title: "See how your home works",
      body: "Switch the map to line of sight, airflow or temperature.",
    },
    {
      target: '[aria-label="To adjust"]',
      title: "Things to adjust",
      body: "What could be better, and what to do about it.",
    },
  ],
  "3d": [
    {
      target: "#view-3d",
      title: "Your home in 3D",
      body: "Drag to turn, scroll to zoom. Click a wall or furniture to change it.",
    },
    {
      target: '[aria-label="Customise"]',
      title: "Finish your design",
      body: "Walls, floors, furniture, lights and more: one tab each.",
    },
    {
      target: '[aria-label="Time of day"]',
      title: "Day to night",
      body: "See it by day, at sundown and at night.",
    },
    {
      target: '[aria-label="Walk through"]',
      title: "Walk through",
      body: "Stand inside your home and take photos as you go.",
    },
  ],
  // Shown the first time a piece of furniture is clicked in 3D.
  furniture: [
    {
      target: "#snap-walls",
      title: "Snap to walls",
      body: "Turn it on, then drag a piece near a wall: its back sits flush against it.",
    },
  ],
};

const KEY = "ospace:tours-seen";

function seenList(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Whether this tour was finished or skipped before, on this device. */
export const tourSeen = (id: TourId) => seenList().includes(id);

export function markTourSeen(id: TourId) {
  const list = seenList();
  if (list.includes(id)) return;
  try {
    localStorage.setItem(KEY, JSON.stringify([...list, id]));
  } catch {
    // Storage blocked: the tour shows again next visit, which is harmless.
  }
}
