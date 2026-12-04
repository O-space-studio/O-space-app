"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { updateJourney, useJourney } from "@/lib/journey";
import { LOOKS } from "@/lib/looks";
import { buttonVariants } from "@/lib/ui/button";
import { JourneyNav } from "@/lib/ui/journey-nav";
import { PRICE_LIST, materialName } from "@/lib/pricing/priceList";
import { priceDesign, type PriceInput } from "@/lib/pricing/pricing";
import { CheckoutForm } from "./CheckoutForm";
import { ConfirmPrice } from "./ConfirmPrice";
import { PriceBreakdown } from "./PriceBreakdown";

const STEPS = ["Your price", "Confirm price", "Checkout"];

/**
 * The buy step: your price, confirm it, check out. `input` is what the
 * design needs, or null when there's nothing in this tab to price.
 */
export function BuyPage({ input }: { input: PriceInput | null }) {
  const journey = useJourney();
  const [step, setStep] = useState(0);
  // The furthest step reached, kept with the journey so it outlasts the page.
  const reached = journey.buyReached;
  const quote = useMemo(
    () => input && priceDesign(input, PRICE_LIST, materialName),
    [input],
  );
  const look = LOOKS.find((l) => l.id === journey.look);
  const designName = look ? look.name : "Your design";
  const go = (next: number) => {
    setStep(next);
    updateJourney((j) =>
      j.buyReached >= next ? j : { ...j, buyReached: next },
    );
    window.scrollTo(0, 0);
  };
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <JourneyNav
        current="buy"
        parts={{
          labels: STEPS,
          at: step,
          reached,
          onSelect: go,
        }}
      />
      <main className="mx-auto w-full max-w-[1100px] flex-1 px-4 py-8">
        {!input || !quote ? (
          <section className="flex flex-col items-start gap-4">
            <h1 className="font-heading text-h1">Nothing to price yet</h1>
            <p className="text-muted-foreground">
              Draw your walls and pick their finishes first, then come back for
              your price.
            </p>
            <Link href="/editor" className={buttonVariants({ size: "lg" })}>
              Open the editor
            </Link>
          </section>
        ) : step === 0 ? (
          <div className="mx-auto max-w-3xl">
            <PriceBreakdown
              quote={quote}
              designName={designName}
              onContinue={() => go(1)}
            />
          </div>
        ) : step === 1 ? (
          <ConfirmPrice
            quote={quote}
            onBack={() => go(0)}
            onContinue={() => go(2)}
          />
        ) : (
          <CheckoutForm
            input={input}
            quote={quote}
            designName={designName}
            onBack={() => go(1)}
          />
        )}
      </main>
    </div>
  );
}
