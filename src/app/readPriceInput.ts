/**
 * Connects the 2D editor's saved plan to what the pricing code needs. Features
 * can't import each other, so the buy step and the running total both read the
 * plan here, and always agree. Browser only: the plan is in its storage.
 */
import { shownSurfaces } from "@/features/2d-editor/faces";
import { claddingPanels, countPanels } from "@/features/2d-editor/panels";
import { loadPlan } from "@/features/2d-editor/persist";
import { docFromLayout } from "@/features/2d-editor/state";
import { finishAreas, type PriceInput } from "@/lib/pricing/pricing";
import { packTracks } from "@/lib/power-track";

export type PlanPrice =
  /** No plan saved yet. */
  | { status: "no-plan" }
  /** The scale or ceiling height isn't set, so nothing can be counted. */
  | { status: "unsized" }
  /** A sized plan with nothing to buy yet. */
  | { status: "empty" }
  | { status: "ready"; input: PriceInput };

/** What the saved plan needs; pass `layout` when it's loaded already. */
export function readPriceInput(layout = loadPlan()): PlanPrice {
  if (!layout) return { status: "no-plan" };
  if (!layout.scale || layout.ceilingHeightM === null) {
    return { status: "unsized" };
  }
  const doc = docFromLayout(layout);
  const count = countPanels(doc);
  if (!count) return { status: "unsized" };
  const finishes = finishAreas(shownSurfaces(doc));
  const sockets = layout.sockets;
  const nothing =
    Object.keys(count.panels).length === 0 &&
    finishes.length === 0 &&
    sockets.length === 0;
  if (nothing) return { status: "empty" };
  const of = (type: "3-pin" | "usb") =>
    sockets.filter((s) => s.type === type).length;
  return {
    status: "ready",
    input: {
      panels: count.panels,
      cladding: claddingPanels(doc),
      starters: count.starters,
      heightM: layout.ceilingHeightM,
      doors: count.doors,
      // Priced as one line for now, whatever their sizes.
      glass: Object.values(count.glass).reduce((sum, n) => sum + n, 0),
      adaptors: count.adaptors,
      tJoints: count.tJoints,
      crosses: count.crosses,
      caps: count.caps,
      finishes,
      tracks: packTracks(sockets, layout.scale.metresPerUnit).length,
      outlets: { threePin: of("3-pin"), usb: of("usb") },
    },
  };
}
