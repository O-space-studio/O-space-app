"use client";

import { useState } from "react";
import { Button } from "@/lib/ui/button";
import type { Quote } from "../pricing";
import { QuoteSummary } from "./QuoteSummary";

/** Confirm your price: a short summary and one tick before checkout. */
export function ConfirmPrice({
  quote,
  onBack,
  onContinue,
}: {
  quote: Quote;
  onBack: () => void;
  onContinue: () => void;
}) {
  const [ok, setOk] = useState(false);
  return (
    <section className="flex flex-col gap-6">
      <header>
        <h1 className="font-heading text-h2">Confirm your price</h1>
        <p className="text-muted-foreground">
          Check the totals before you check out.
        </p>
      </header>
      <div className="rounded-xl border bg-card p-4">
        <QuoteSummary quote={quote} />
      </div>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          checked={ok}
          onChange={(e) => setOk(e.target.checked)}
          className="mt-0.5 size-4 accent-primary"
        />
        <span>
          I&apos;ve reviewed the parts, finishes and extras
          {quote.quotedCount > 0
            ? ", and understand the items marked quote needed are priced separately."
            : "."}
        </span>
      </label>
      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="outline" size="lg" onClick={onBack}>
          Back
        </Button>
        <Button size="lg" disabled={!ok} onClick={onContinue}>
          Continue to checkout
        </Button>
      </div>
    </section>
  );
}
