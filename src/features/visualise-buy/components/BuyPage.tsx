"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { buttonVariants } from "@/lib/ui/button";
import { JourneyNav } from "@/lib/ui/journey-nav";
import { PRICE_LIST, materialName } from "../priceList";
import { priceDesign, type PriceInput } from "../pricing";
import { CheckoutForm } from "./CheckoutForm";
import { ConfirmPrice } from "./ConfirmPrice";
import { PriceBreakdown } from "./PriceBreakdown";

const STEPS = ["Your price", "Confirm price", "Checkout"];

/**
 * The buy step: your price, confirm it, check out. `input` is what the
 * design needs, or null when there is no plan in this tab to price.
 */
export function BuyPage({ input }: { input: PriceInput | null }) {
  const [step, setStep] = useState(0);
  const quote = useMemo(
    () => input && priceDesign(input, PRICE_LIST, materialName),
    [input],
  );
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <JourneyNav
        current="buy"
        parts={{
          labels: STEPS,
          at: step,
          canSelect: (i) => i < step,
          onSelect: setStep,
        }}
      />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8">
        {!quote ? (
          <section className="flex flex-col items-start gap-4">
            <h1 className="font-heading text-h2">No design to price yet</h1>
            <p className="text-muted-foreground">
              Set up your plan and pick your finishes in the editor first.
            </p>
            <Link href="/editor" className={buttonVariants({ size: "lg" })}>
              Open the editor
            </Link>
          </section>
        ) : step === 0 ? (
          <PriceBreakdown quote={quote} onContinue={() => setStep(1)} />
        ) : step === 1 ? (
          <ConfirmPrice
            quote={quote}
            onBack={() => setStep(0)}
            onContinue={() => setStep(2)}
          />
        ) : (
          <CheckoutForm quote={quote} onBack={() => setStep(1)} />
        )}
      </main>
    </div>
  );
}
