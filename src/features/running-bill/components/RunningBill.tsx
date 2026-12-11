"use client";

import { Info } from "lucide-react";
import { formatSgd, type GroupId, type Quote } from "@/lib/pricing/pricing";
import { Button } from "@/lib/ui/button";
import { GLASS } from "@/lib/ui/glass";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/lib/ui/collapsible";
import { Popover, PopoverContent, PopoverTrigger } from "@/lib/ui/popover";
import type { BillLine, RoomBill } from "../split";

/** What the bill has to show: a quote, or why there isn't one yet. */
export type Bill = { quote: Quote; rooms: RoomBill[] } | { note: string };

const BOX = `fixed bottom-18 left-2 z-50 rounded-lg text-sm text-card-foreground sm:bottom-2.5 sm:left-6 ${GLASS}`;

const HEADINGS: { title: string; groups: GroupId[] }[] = [
  { title: "Walls", groups: ["wallcore", "cladding"] },
  { title: "Finishes", groups: ["skins"] },
  { title: "Power", groups: ["power"] },
  { title: "Doors & glass", groups: ["accessories"] },
];

/** The amount alone: "SGD" is said once, at the top. */
const money = (cents: number) => formatSgd(cents).replace("SGD ", "");

/** The price list's names, without the sizes and sums in brackets. */
const short = (name: string) =>
  name
    .replace(/^Cladding, (\d+mm)/, "$1 cladding")
    .replace(/ \([^)]*\)/g, "")
    .replace("Starter core, 50–100mm", "Starter panel")
    .replace("core panel", "panel");

const amount = (l: BillLine) =>
  l.unit === "sqm"
    ? `${l.qty.toFixed(1)} sqm`
    : `× ${Number(l.qty.toFixed(1))}`;

/** One room's items under a few plain headings. */
function Breakdown({ room }: { room: RoomBill }) {
  const unpriced = room.lines
    .filter((l) => l.group === null)
    .map((l) =>
      l.qty > 1 ? `${l.name.toLowerCase()} × ${l.qty}` : l.name.toLowerCase(),
    );
  const starting = room.lines.some((l) => l.from);
  return (
    <div className="flex flex-col gap-3">
      {HEADINGS.map(({ title, groups }) => {
        const lines = room.lines.filter(
          (l) => l.group && groups.includes(l.group),
        );
        if (lines.length === 0) return null;
        return (
          <section key={title}>
            <h3 className="font-sans text-sm font-medium">
              {title}
              {lines.some((l) => l.shared) && (
                <span className="font-normal text-muted-foreground">
                  {" "}
                  · shared with the next room
                </span>
              )}
            </h3>
            <ul>
              {lines.map((l) => (
                <li
                  key={l.name}
                  className="grid grid-cols-[1fr_auto_5.5rem] gap-3 py-0.5"
                >
                  <span className="text-muted-foreground">{short(l.name)}</span>
                  <span className="text-right text-muted-foreground tabular-nums">
                    {amount(l)}
                  </span>
                  <span className="text-right tabular-nums">
                    {l.cents === null
                      ? "not priced"
                      : `${money(l.cents)}${l.from ? "*" : ""}`}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {unpriced.length > 0 && (
        <p className="text-muted-foreground">
          Not priced: {unpriced.join(", ")}
        </p>
      )}
      {starting && (
        <p className="text-xs text-muted-foreground">* Starting price</p>
      )}
    </div>
  );
}

/** One room in the accordion: its name and amount, opening to its items. */
function Room({
  room,
  open,
  onOpenChange,
}: {
  room: RoomBill;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const total = money(room.totalCents);
  const row = "py-2.5 hover:bg-muted focus-visible:ring-inset";
  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      className="border-b last:border-b-0"
    >
      {room.others ? (
        // The tooltip sits right by the name, so it can't be inside the row's
        // button; the name and the amount each open it.
        <div className="flex items-center">
          <button
            type="button"
            tabIndex={-1}
            className="cursor-pointer py-2.5 pr-1 pl-4 font-medium"
            onClick={() => onOpenChange(!open)}
          >
            {room.name}
          </button>
          {/* A popover, so it opens on a click or tap as well as on hover. */}
          <Popover>
            <PopoverTrigger
              openOnHover
              delay={0}
              render={<Button size="icon-xs" variant="ghost" />}
              aria-label="What is Others?"
            >
              <Info />
            </PopoverTrigger>
            <PopoverContent side="top" className="w-auto p-2">
              Parts we could not match to a room.
            </PopoverContent>
          </Popover>
          <CollapsibleTrigger
            aria-label={`${room.name}, ${total}`}
            className={`${row} flex-1 justify-end pr-4`}
          >
            <span className="tabular-nums">{total}</span>
          </CollapsibleTrigger>
        </div>
      ) : (
        <CollapsibleTrigger className={`${row} px-4`}>
          <span className="flex-1 font-medium">{room.name}</span>
          <span className="tabular-nums">{total}</span>
        </CollapsibleTrigger>
      )}
      <CollapsibleContent className="px-4 pt-1 pb-3">
        <Breakdown room={room} />
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * The running total, one line like the editor's ö.Wall summary, opening upward
 * into an accordion of the rooms. It sits in the empty left side of the Back/Next bar; on narrow screens, where the buttons
 * fill the bar, just above it.
 */
export function RunningBill({
  bill,
  open,
  onOpenChange,
  room,
  onRoomChange,
}: {
  bill: Bill;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The room that's open, or null for none. */
  room: string | null;
  onRoomChange: (room: string | null) => void;
}) {
  if (!("quote" in bill)) {
    return (
      <p role="status" className={`${BOX} flex h-11 items-center gap-2 px-4`}>
        <span className="font-medium">Price</span>
        <span className="text-muted-foreground">{bill.note}</span>
      </p>
    );
  }
  const unpriced = bill.quote.quoted.length;
  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      className={`${BOX} flex max-w-[calc(100vw-1rem)] flex-col data-open:w-96`}
    >
      {/* Above its row, since the row is pinned to the page's foot. */}
      <CollapsibleContent className="border-b">
        {bill.rooms.length === 0 ? (
          <p className="px-4 py-3 text-muted-foreground">No rooms found yet.</p>
        ) : (
          <div className="max-h-[60dvh] overflow-y-auto">
            <p className="flex justify-between border-b px-4 py-2 text-muted-foreground">
              <span>Room</span>
              <span className="pr-6">SGD</span>
            </p>
            {bill.rooms.map((r) => (
              <Room
                key={r.name}
                room={r}
                open={room === r.name}
                onOpenChange={(next) => onRoomChange(next ? r.name : null)}
              />
            ))}
          </div>
        )}
      </CollapsibleContent>
      <CollapsibleTrigger className="h-11 rounded-lg px-4 whitespace-nowrap hover:bg-muted focus-visible:ring-inset">
        <span className="font-medium">Price</span>
        <span aria-live="polite" className="flex flex-1 items-center gap-2">
          <span className="font-semibold tabular-nums">
            {formatSgd(bill.quote.totalCents)}
          </span>
          {unpriced > 0 && (
            <span className="text-muted-foreground">
              + {unpriced} not priced
            </span>
          )}
        </span>
      </CollapsibleTrigger>
    </Collapsible>
  );
}
