import { useSyncExternalStore } from "react";
import { z } from "zod";
import { FLOORS, LOOKS, SOFAS, type FloorId, type SofaId } from "./looks";

/**
 * How far the user has got through a project, kept in this browser on this
 * device (so it outlasts closing the tab), where every step can see it: whether the plan is ready, the quiz answers, and
 * the look they picked. It decides which steps of the nav bar are open.
 */
const KEY = "ospace:journey";

const Journey = z.object({
  planReady: z.boolean().catch(false),
  /** The furthest step of the nav bar opened, counted from 0 (the editor). */
  stepReached: z.number().int().min(0).max(4).catch(0),
  /**
   * The furthest part opened within the editor, the 3D visualiser and the
   * buy step, so going back never loses the way forward, even after leaving
   * the page and coming back.
   */
  editorReached: z.number().int().min(0).max(3).catch(0),
  visualiserReached: z.number().int().min(0).max(4).catch(0),
  buyReached: z.number().int().min(0).max(2).catch(0),
  quiz: z
    .object({
      /** The quiz screen the user is on, and the furthest one reached. */
      screen: z.number().int().min(0).max(2).catch(0),
      reached: z.number().int().min(0).max(2).catch(0),
      floor: z
        .enum(Object.keys(FLOORS) as [FloorId, ...FloorId[]])
        .nullable()
        .catch(null),
      sofa: z
        .enum(Object.keys(SOFAS) as [SofaId, ...SofaId[]])
        .nullable()
        .catch(null),
      liked: z.array(z.string()).catch([]),
    })
    .catch({ screen: 0, reached: 0, floor: null, sofa: null, liked: [] }),
  /** The starting look picked at the end of the quiz. */
  look: z
    .string()
    .refine((id) => LOOKS.some((l) => l.id === id))
    .nullable()
    .catch(null),
});
export type Journey = z.infer<typeof Journey>;

/** The journey from what was stored, keeping what's valid and defaulting the rest. */
export const parseJourney = (stored: unknown): Journey => Journey.parse(stored);

const EMPTY: Journey = parseJourney({});

let cache: Journey | null = null;
const listeners = new Set<() => void>();

function read(): Journey {
  if (cache) return cache;
  try {
    const text = localStorage.getItem(KEY);
    cache = text ? parseJourney(JSON.parse(text)) : EMPTY;
  } catch {
    cache = EMPTY;
  }
  return cache;
}

/** Change part of the journey. Every page showing it updates. */
export function updateJourney(change: (current: Journey) => Journey) {
  const next = change(read());
  if (next === cache) return;
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage blocked: the journey still works while the page is open.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Forget the whole journey: a new plan starts the project over. */
export function resetJourney() {
  updateJourney(() => EMPTY);
}

/** The journey so far. Empty on the server and on the first render. */
export function useJourney(): Journey {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}
