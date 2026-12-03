"use client";

import { useState } from "react";
import { FieldRequirement } from "@/lib/ui/field";
import { ISSUE_RING, IssueNote, StepNav } from "@/lib/ui/step-nav";
import { cn } from "@/lib/utils";
import type { Quote } from "@/lib/pricing/pricing";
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
  // Shown once Next is pressed without the tick.
  const [shown, setShown] = useState(false);
  const issue = ok
    ? null
    : {
        id: "confirm-tick",
        message: "Tick the box to confirm you've checked your price.",
      };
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
      <label
        className={cn(
          "flex items-start gap-3 p-1",
          shown && issue && ISSUE_RING,
        )}
      >
        <input
          id="confirm-tick"
          type="checkbox"
          aria-invalid={(shown && !!issue) || undefined}
          checked={ok}
          onChange={(e) => setOk(e.target.checked)}
          required
          className="mt-0.5 size-5 shrink-0 accent-primary"
        />
        <span>
          I&apos;ve reviewed the parts, finishes and extras
          {quoted
            ? `, and understand ${quoted} are quoted separately`
            : ""}. <FieldRequirement required inControl />
        </span>
      </label>
      {shown && issue && <IssueNote>{issue.message}</IssueNote>}
      <p className="text-center text-sm text-muted-foreground">
        Prices exclude GST. If you change your design later, come back and
        confirm the new price.
      </p>
      <StepNav
        back={{ onClick: onBack }}
        next={{
          label: "Next: Checkout",
          onClick: onContinue,
          issues: issue ? [issue] : [],
          issuesShown: shown,
          onShowIssues: () => setShown(true),
        }}
      />
    </section>
  );
}
