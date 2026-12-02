"use client";

/**
 * Connects the saved plan to the running total, on every journey step. It
 * reads the plan again after each save, here or in another tab.
 */
import { useEffect, useState } from "react";
import { PLAN_SAVED } from "@/features/2d-editor/persist";
import {
  RunningBill,
  type Bill,
} from "@/features/running-bill/components/RunningBill";
import { PRICE_LIST, materialName } from "@/lib/pricing/priceList";
import { priceDesign } from "@/lib/pricing/pricing";
import { readPriceInput } from "./readPriceInput";

/** The bill for the saved plan, or null when there's no plan to show one for. */
function readBill(): Bill | null {
  const plan = readPriceInput();
  switch (plan.status) {
    case "no-plan":
      return null;
    case "unsized":
      return { note: "not priced yet" };
    case "empty":
      return { note: "nothing to price yet" };
    case "ready":
      return { quote: priceDesign(plan.input, PRICE_LIST, materialName) };
  }
}

export function JourneyBill() {
  // Read after the page loads: the plan is in the browser's storage.
  const [bill, setBill] = useState<Bill | null>(null);
  useEffect(() => {
    const read = () => setBill(readBill());
    read();
    window.addEventListener(PLAN_SAVED, read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener(PLAN_SAVED, read);
      window.removeEventListener("storage", read);
    };
  }, []);
  return bill && <RunningBill bill={bill} />;
}
