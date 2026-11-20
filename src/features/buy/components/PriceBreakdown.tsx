"use client";

import { ChevronDown, ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button, buttonVariants } from "@/lib/ui/button";
import { cn } from "@/lib/utils";
import { formatSgd, type PriceLine, type Quote } from "../pricing";
import { groupSummary } from "./summary";

const qty = (l: PriceLine) =>
  l.unit === "sqm" ? `${l.qty.toFixed(1)} sqm` : String(l.qty);

/** Step 1: the estimated total, then every part grouped like the O.space price list. */
export function PriceBreakdown({
  quote,
  designName,
  onContinue,
}: {
  quote: Quote;
  designName: string;
  onContinue: () => void;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const allOpen = quote.groups.every((g) => open[g.id]);
  const n = quote.quoted.length;
  return (
    <section className="flex flex-col gap-4 pb-6">
      <div>
        <h1 className="font-heading text-h1">Your price</h1>
        <p className="mt-1 text-muted-foreground">
          {designName}, grouped the way the O.space price list is organised.
        </p>
      </div>

      <div className="rounded-2xl border bg-card px-6 py-5">
        <p className="text-sm text-muted-foreground">Estimated total</p>
        <p className="my-1 font-heading text-[3.375rem] leading-tight max-sm:text-[2.5rem]">
          {formatSgd(quote.totalCents)}
        </p>
        <p className="text-sm text-muted-foreground">
          {n > 0 && `Excludes ${n} item${n > 1 ? "s" : ""} to be quoted. `}
          Prices exclude GST until confirmed.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {quote.groups.map((g) => (
            <span
              key={g.id}
              className="rounded-full bg-muted px-3 py-1 text-sm"
            >
              {g.name} {formatSgd(g.totalCents)}
            </span>
          ))}
        </div>
      </div>

      <Button
        variant="outline"
        className="self-start rounded-full px-4"
        onClick={() =>
          setOpen(Object.fromEntries(quote.groups.map((g) => [g.id, !allOpen])))
        }
      >
        {allOpen ? "Collapse all" : "Expand all"}
      </Button>

      <div className="flex flex-col gap-3">
        {quote.groups.map((g) => (
          <details
            key={g.id}
            open={!!open[g.id]}
            onToggle={(e) => {
              const isOpen = e.currentTarget.open;
              setOpen((o) =>
                o[g.id] === isOpen ? o : { ...o, [g.id]: isOpen },
              );
            }}
            className="group rounded-xl border bg-card"
          >
            <summary className="flex cursor-pointer list-none items-center gap-4 px-5 py-4 [&::-webkit-details-marker]:hidden">
              <ChevronDown
                aria-hidden="true"
                className="size-4 shrink-0 -rotate-90 text-muted-foreground transition-transform group-open:rotate-0"
              />
              <span className="flex flex-1 flex-col">
                <b className="font-semibold">{g.name}</b>
                <small className="text-sm text-muted-foreground">
                  {groupSummary(g)}
                </small>
              </span>
              <span className="font-semibold">{formatSgd(g.totalCents)}</span>
            </summary>
            {g.lines.map((l) => (
              <div
                key={l.name}
                className="grid grid-cols-[1fr_auto_auto] items-center gap-x-7 gap-y-1 border-t px-5 py-2.5 max-sm:grid-cols-[1fr_auto]"
              >
                <span>{l.name}</span>
                <span className="whitespace-nowrap text-muted-foreground max-sm:col-start-1">
                  {qty(l)} × {formatSgd((l.rate ?? 0) * 100)}
                </span>
                <span className="min-w-28 text-right font-semibold max-sm:row-start-1 max-sm:col-start-2">
                  {formatSgd(l.subtotalCents ?? 0)}
                </span>
              </div>
            ))}
            {g.quoted.map((l) => (
              <div
                key={l.name}
                className="grid grid-cols-[1fr_auto_auto] items-center gap-x-7 border-t px-5 py-2.5 max-sm:grid-cols-[1fr_auto]"
              >
                <span>
                  {l.name}
                  {l.qty > 1 && (
                    <span className="text-muted-foreground"> · {qty(l)}</span>
                  )}
                </span>
                <span className="rounded-md border-[1.5px] border-dashed border-foreground px-2 text-sm font-medium max-sm:col-start-1 max-sm:justify-self-start">
                  Quote needed
                </span>
                <span className="min-w-28 text-right max-sm:row-start-1 max-sm:col-start-2">
                  —
                </span>
              </div>
            ))}
            {g.lines.length + g.quoted.length === 0 && (
              <p className="border-t px-5 py-2.5 text-sm text-muted-foreground">
                Nothing in this group for your design.
              </p>
            )}
          </details>
        ))}
      </div>

      <p className="text-sm text-muted-foreground">
        Each line is rounded to the nearest cent and the total is the sum of the
        lines. Finish area is rounded up to 0.1 sqm.
      </p>

      <div className="flex justify-between gap-3">
        <Link
          href="/editor?view=3d"
          className={cn(
            buttonVariants({ variant: "outline", size: "lg" }),
            "rounded-full px-4",
          )}
        >
          <ChevronLeft /> Back to 3D
        </Link>
        <Button size="lg" className="h-11 rounded-lg px-5" onClick={onContinue}>
          Confirm price
        </Button>
      </div>
    </section>
  );
}
