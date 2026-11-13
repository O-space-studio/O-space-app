"use client";

/**
 * Connects the 2D editor's saved plan to the buy step. The two features can't
 * import each other, so this is the one place that knows about both.
 */
import { useEffect, useState } from "react";
import { countPanels } from "@/features/2d-editor/panels";
import { loadPlan } from "@/features/2d-editor/persist";
import { docFromLayout } from "@/features/2d-editor/state";
import { BuyPage } from "@/features/visualise-buy/components/BuyPage";
import { finishAreas, type PriceInput } from "@/features/visualise-buy/pricing";

/** What the saved plan needs, or null when there is no priceable plan. */
function readPlan(): PriceInput | null {
  const layout = loadPlan();
  if (!layout) return null;
  const count = countPanels(docFromLayout(layout));
  if (!count) return null;
  const sockets = (type: "3-pin" | "usb") =>
    layout.sockets.filter((s) => s.type === type).length;
  return {
    panels: count.panels,
    doors: count.doors,
    glass: count.glass,
    adaptors: count.adaptors,
    tJoints: count.tJoints,
    crosses: count.crosses,
    finishes: finishAreas(layout.surfaces),
    outlets: { threePin: sockets("3-pin"), usb: sockets("usb") },
  };
}

export function BuyFlow() {
  // The plan lives in this tab's sessionStorage, so it can only be read
  // after the page has loaded in the browser.
  const [input, setInput] = useState<PriceInput | null | undefined>(undefined);
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => setInput(readPlan()), []);
  /* eslint-enable react-hooks/set-state-in-effect */
  if (input === undefined) return null;
  return <BuyPage input={input} />;
}
