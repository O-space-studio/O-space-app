"use client";

import { useState } from "react";
import { Button } from "@/lib/ui/button";
import type { Quote } from "../pricing";
import { BottomBar } from "./BottomBar";
import { quotedNames } from "./summary";
import { SummaryRows } from "./SummaryRows";

/** Step 2: the totals once more, and a tick to say they've been checked. */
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
  const quoted = quotedNames(quote);
  return (
    <section className="mx-auto flex max-w-xl flex-col gap-4 pb-28">
      <h1 className="text-center font-heading text-h1">Confirm your price</h1>
      <div className="rounded-2xl border bg-card px-6 py-5">
        <SummaryRows quote={quote} totalLabel="Total (estimate)" />
      </div>
      {quoted && (
        <p className="rounded-2xl border bg-card px-6 py-4">
          Not included: {quoted} (quote needed). The O.space team will send this
          separately.
        </p>
      )}
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={ok}
          onChange={(e) => setOk(e.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-primary"
        />
        <span>
          I&apos;ve reviewed the parts, finishes and extras
          {quoted ? `, and understand ${quoted} are quoted separately` : ""}.
        </span>
      </label>
      <p className="text-center text-sm text-muted-foreground">
        Prices exclude GST. If you change your design later, come back and
        confirm the new price.
      </p>
      <BottomBar>
        <Button
          variant="outline"
          size="lg"
          className="rounded-full px-4"
          onClick={onBack}
        >
          Back to breakdown
        </Button>
        <Button
          size="lg"
          className="rounded-full px-5"
          disabled={!ok}
          onClick={onContinue}
        >
          Continue to checkout
        </Button>
      </BottomBar>
    </section>
  );
}
