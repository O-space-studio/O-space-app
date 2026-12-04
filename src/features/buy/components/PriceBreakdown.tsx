"use client";

import { useState } from "react";
import { Button } from "@/lib/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/lib/ui/collapsible";
import { StepNav } from "@/lib/ui/step-nav";
import { formatSgd, type PriceLine, type Quote } from "@/lib/pricing/pricing";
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
    <section className="flex flex-col gap-4 pb-28">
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
          <Collapsible
            key={g.id}
            open={!!open[g.id]}
            onOpenChange={(next) => setOpen((o) => ({ ...o, [g.id]: next }))}
            className="rounded-xl border bg-card"
          >
            <CollapsibleTrigger className="gap-4 rounded-xl px-5 py-4">
              <span className="flex flex-1 flex-col">
                <b className="font-semibold">{g.name}</b>
                <small className="text-sm text-muted-foreground">
                  {groupSummary(g)}
                </small>
              </span>
              <span className="font-semibold">{formatSgd(g.totalCents)}</span>
            </CollapsibleTrigger>
            {/* Kept findable by the browser's find-in-page while closed. */}
            <CollapsibleContent hiddenUntilFound>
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
            </CollapsibleContent>
          </Collapsible>
        ))}
      </div>

      <p className="text-sm text-muted-foreground">
        Each line is rounded to the nearest cent and the total is the sum of the
        lines. Finish area is rounded up to 0.1 sqm.
      </p>

      <StepNav
        back={{ href: "/editor?view=3d" }}
        next={{ label: "Next: Confirm price", onClick: onContinue }}
      />
    </section>
  );
}
