import { useSyncExternalStore } from "react";

/**
 * Basic or Advanced mode: whether the analysis tools (Check & improve, the
 * airflow and temperature maps, finding spots for new spaces) are shown.
 * A preference of this browser, kept apart from the journey so starting a
 * new plan doesn't reset it. Basic until the user turns Advanced on.
 */
const KEY = "ospace:advanced";

let cache: boolean | null = null;
const listeners = new Set<() => void>();

/** Whether Advanced mode is on. Read directly, outside React. */
export function isAdvanced(): boolean {
  if (cache !== null) return cache;
  try {
    cache = localStorage.getItem(KEY) === "1";
  } catch {
    cache = false;
  }
  return cache;
}

/** Turn Advanced mode on or off. Every page showing it updates. */
export function setAdvanced(on: boolean) {
  if (on === isAdvanced()) return;
  cache = on;
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    // Storage blocked: the choice lasts while the page is open.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Follow a change made in another tab.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    cache = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Whether Advanced mode is on. Basic on the server and on the first render. */
export function useAdvanced(): boolean {
  return useSyncExternalStore(subscribe, isAdvanced, () => false);
}
