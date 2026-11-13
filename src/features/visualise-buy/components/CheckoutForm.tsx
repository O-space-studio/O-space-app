"use client";

import { useState } from "react";
import { Button } from "@/lib/ui/button";
import { Field, FieldError, FieldGroup } from "@/lib/ui/field";
import { Input } from "@/lib/ui/input";
import { Label } from "@/lib/ui/label";
import type { Quote } from "../pricing";
import { CheckoutInput } from "../schema";
import { placeOrder } from "../server/actions";
import { QuoteSummary } from "./QuoteSummary";

type Fields = Record<
  "name" | "email" | "phone" | "postal" | "street" | "unit",
  string
>;
const FIELDS: [keyof Fields, string, string][] = [
  ["name", "Full name", "name"],
  ["email", "Email", "email"],
  ["phone", "Mobile number", "tel"],
  ["postal", "Postal code", "postal-code"],
  ["street", "Street address", "street-address"],
  ["unit", "Unit number", "address-line2"],
];

/** Checkout: delivery details, consent, and the price you confirmed. */
export function CheckoutForm({
  quote,
  onBack,
}: {
  quote: Quote;
  onBack: () => void;
}) {
  const [values, setValues] = useState<Fields>({
    name: "",
    email: "",
    phone: "",
    postal: "",
    street: "",
    unit: "",
  });
  const [pdpa, setPdpa] = useState(false);
  const [terms, setTerms] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [reference, setReference] = useState<string | null>(null);

  const check = () => {
    const result = CheckoutInput.safeParse({ ...values, pdpa, terms });
    setErrors(
      result.success
        ? {}
        : Object.fromEntries(
            result.error.issues.map((i) => [String(i.path[0]), i.message]),
          ),
    );
    return result;
  };

  const submit = async () => {
    const result = check();
    if (!result.success) return;
    setBusy(true);
    try {
      const order = await placeOrder(result.data);
      if (order.ok) setReference(order.reference);
      else setErrors(order.errors);
    } finally {
      setBusy(false);
    }
  };

  if (reference) {
    return (
      <section className="flex flex-col gap-4">
        <h1 className="font-heading text-h2">Thank you</h1>
        <p>
          We&apos;ve received your order request, reference{" "}
          <b className="tabular-nums">{reference}</b>. The O.space team will
          contact you to confirm the details and quote any remaining items.
        </p>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-6">
      <header>
        <h1 className="font-heading text-h2">Checkout</h1>
        <p className="text-muted-foreground">Where should we deliver?</p>
      </header>
      <FieldGroup>
        {FIELDS.map(([key, label, autoComplete]) => (
          <Field key={key} data-invalid={!!errors[key]}>
            <Label htmlFor={key}>{label}</Label>
            <Input
              id={key}
              autoComplete={autoComplete}
              value={values[key]}
              aria-invalid={!!errors[key]}
              onChange={(e) => {
                setValues((v) => ({ ...v, [key]: e.target.value }));
                if (Object.keys(errors).length) setErrors({});
              }}
            />
            {errors[key] && <FieldError>{errors[key]}</FieldError>}
          </Field>
        ))}
        {(
          [
            [
              "pdpa",
              pdpa,
              setPdpa,
              "I agree to O.space collecting and using my details to process this order (PDPA).",
            ],
            ["terms", terms, setTerms, "I agree to the terms and conditions."],
          ] as const
        ).map(([key, on, set, text]) => (
          <Field key={key} data-invalid={!!errors[key]}>
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={on}
                onChange={(e) => set(e.target.checked)}
                className="mt-0.5 size-4 accent-primary"
              />
              <span>{text}</span>
            </label>
            {errors[key] && <FieldError>{errors[key]}</FieldError>}
          </Field>
        ))}
      </FieldGroup>
      <div className="rounded-xl border bg-card p-4">
        <QuoteSummary quote={quote} />
      </div>
      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="outline" size="lg" onClick={onBack}>
          Back
        </Button>
        <Button size="lg" disabled={busy} onClick={submit}>
          Place order
        </Button>
      </div>
    </section>
  );
}
