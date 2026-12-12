"use client";

/**
 * Connects the saved plan to the running total, on every journey step. It
 * reads the plan again after each save, here or in another tab.
 */
import { useEffect, useState } from "react";
import {
  loadPlan,
  loadRooms,
  PLAN_SAVED,
  savedPlanText,
} from "@/features/2d-editor/persist";
import { ROOM_PICKED, roomItems } from "@/features/2d-editor/roomItems";
import { docFromLayout } from "@/features/2d-editor/state";
import {
  RunningBill,
  type Bill,
} from "@/features/running-bill/components/RunningBill";
import { splitBill } from "@/features/running-bill/split";
import { PRICE_LIST, materialName } from "@/lib/pricing/priceList";
import { priceDesign, type PriceInput } from "@/lib/pricing/pricing";
import type { Layout } from "@/lib/schema";
import { readPriceInput } from "./readPriceInput";

const price = (input: PriceInput) =>
  priceDesign(input, PRICE_LIST, materialName);

/** The rooms of the saved plan, each priced. */
function readRooms(layout: Layout) {
  const { tags, dividers } = loadRooms();
  const found = roomItems(docFromLayout(layout), tags, dividers);
  return {
    rooms: found.rooms.map((r) => ({
      name: r.name,
      quote: price(r.input),
      shared: price(r.shared),
      unpriced: r.unpriced,
    })),
    others: price(found.others),
  };
}

/**
 * The bill for the saved plan, or null when there's no plan to show one for.
 * The rooms are only worked out while the bill is open.
 */
function readBill(open: boolean): Bill | null {
  const layout = loadPlan();
  const plan = readPriceInput(layout);
  switch (plan.status) {
    case "no-plan":
      return null;
    case "unsized":
      return { note: "not priced yet" };
    case "empty":
      return { note: "nothing to price yet" };
    case "ready": {
      const quote = price(plan.input);
      const found = open && layout ? readRooms(layout) : null;
      return {
        quote,
        rooms: found ? splitBill(quote, found.rooms, found.others) : [],
      };
    }
  }
}

export function JourneyBill() {
  const [open, setOpen] = useState(false);
  const [room, setRoom] = useState<string | null>(null);
  // Read after the page loads: the plan is in the browser's storage.
  const [bill, setBill] = useState<Bill | null>(null);
  useEffect(() => {
    // Every edit in the editor saves: skip the work when nothing priced changed.
    let last: string | null = null;
    const read = () => {
      const text = savedPlanText();
      if (text === last) return;
      last = text;
      setBill(readBill(open));
    };
    read();
    window.addEventListener(PLAN_SAVED, read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener(PLAN_SAVED, read);
      window.removeEventListener("storage", read);
    };
  }, [open]);
  // A room clicked on the plan is the one the bill opens at.
  useEffect(() => {
    const onPick = (e: Event) =>
      setRoom((e as CustomEvent<string | null>).detail);
    window.addEventListener(ROOM_PICKED, onPick);
    return () => window.removeEventListener(ROOM_PICKED, onPick);
  }, []);
  return (
    bill && (
      <RunningBill
        bill={bill}
        open={open}
        onOpenChange={setOpen}
        room={room}
        onRoomChange={setRoom}
      />
    )
  );
}
