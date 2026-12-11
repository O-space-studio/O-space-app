"use client";

import { useLayoutEffect, useState } from "react";
import { BuyPage } from "@/features/buy/components/BuyPage";
import type { PriceInput } from "@/lib/pricing/pricing";
import { readPriceInput } from "../readPriceInput";

/** What the saved plan needs, or null when there's nothing to price. */
function readPlan(): PriceInput | null {
  const plan = readPriceInput();
  return plan.status === "ready" ? plan.input : null;
}

export function BuyFlow() {
  // The plan lives in the browser's storage, so it can only be read after
  // the page has loaded in the browser.
  const [input, setInput] = useState<PriceInput | null | undefined>(undefined);
  /* eslint-disable react-hooks/set-state-in-effect */
  // A layout effect, so the page paints with the plan rather than blank first.
  useLayoutEffect(() => setInput(readPlan()), []);
  /* eslint-enable react-hooks/set-state-in-effect */
  // Never painted: the layout effect reads the plan first.
  if (input === undefined) return null;
  return <BuyPage input={input} />;
}
