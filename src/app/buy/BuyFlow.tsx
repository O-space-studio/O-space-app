"use client";

/**
 * Connects the 2D editor's saved plan to the buy step. The two features can't
 * import each other, so this is the one place that knows about both.
 */
import { useLayoutEffect, useState } from "react";
import { claddingPanels, countPanels } from "@/features/2d-editor/panels";
import { loadPlan } from "@/features/2d-editor/persist";
import { docFromLayout } from "@/features/2d-editor/state";
import { BuyPage } from "@/features/buy/components/BuyPage";
import { finishAreas, type PriceInput } from "@/features/buy/pricing";
import { packTracks } from "@/lib/power-track";

/** What the saved plan needs, or null when there's nothing to price. */
function readPlan(): PriceInput | null {
  const layout = loadPlan();
  if (!layout?.scale || layout.ceilingHeightM === null) return null;
  const doc = docFromLayout(layout);
  const count = countPanels(doc);
  if (!count) return null;
  const finishes = finishAreas(layout.surfaces);
  const sockets = layout.sockets;
  const nothing =
    Object.keys(count.panels).length === 0 &&
    finishes.length === 0 &&
    sockets.length === 0;
  if (nothing) return null;
  const of = (type: "3-pin" | "usb") =>
    sockets.filter((s) => s.type === type).length;
  return {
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
  };
}

export function BuyFlow() {
  // The plan lives in the browser's storage, so it can only be read after
  // the page has loaded in the browser.
  const [input, setInput] = useState<PriceInput | null | undefined>(undefined);
  /* eslint-disable react-hooks/set-state-in-effect */
  // A layout effect, so the page paints with the plan rather than blank first.
  useLayoutEffect(() => setInput(readPlan()), []);
  /* eslint-enable react-hooks/set-state-in-effect */
  if (input === undefined) return null;
  return <BuyPage input={input} />;
}
