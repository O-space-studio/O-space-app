"use client";

import { formatSgd, type Quote } from "@/lib/pricing/pricing";

/** What the bill has to show: a quote, or why there isn't one yet. */
export type Bill = { quote: Quote } | { note: string };

/**
 * The running total, one line like the editor's ö.Wall summary. It sits in the
 * empty left side of the Back/Next bar; on narrow screens, where the buttons
 * fill the bar, just above it.
 */
export function RunningBill({ bill }: { bill: Bill }) {
  const unpriced = "quote" in bill ? bill.quote.quoted.length : 0;
  return (
    <p
      role="status"
      className="fixed bottom-18 left-2 z-50 flex h-11 items-center gap-2 rounded-lg border bg-card px-4 text-sm whitespace-nowrap text-card-foreground sm:bottom-2.5 sm:left-6"
    >
      <span className="font-medium">Price</span>
      {"quote" in bill ? (
        <>
          <span className="font-semibold tabular-nums">
            {formatSgd(bill.quote.totalCents)}
          </span>
          {unpriced > 0 && (
            <span className="text-muted-foreground">
              + {unpriced} not priced
            </span>
          )}
        </>
      ) : (
        <span className="text-muted-foreground">{bill.note}</span>
      )}
    </p>
  );
}
