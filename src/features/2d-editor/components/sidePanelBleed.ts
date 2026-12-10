import { useSyncExternalStore } from "react";

/**
 * How far the plan and 3D view bleed past their box, in px: the page's
 * padding at the left, the floating header above and the bottom bar below.
 */
export const PAD = { left: 16, top: 88, bottom: 80 };

// How far the view runs on under the panel, from its box's right edge: the
// gap, the panel and the page's padding. 0 when the panel is stacked below
// or absent. Views use it to centre themselves in the space left of the panel.
let bleed = 0;
const listeners = new Set<() => void>();
export function publishBleed(next: number) {
  bleed = next;
  document.documentElement.style.setProperty("--side-panel-inset", `${next}px`);
  listeners.forEach((l) => l());
}
export function useSidePanelBleed() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => bleed,
    () => 0,
  );
}
