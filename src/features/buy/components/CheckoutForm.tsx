"use client";

import { CircleCheck } from "lucide-react";
import Link from "next/link";
import { useState, useTransition, type ReactNode } from "react";
import { buttonVariants } from "@/lib/ui/button";
import { FieldRequirement } from "@/lib/ui/field";
import { StepNav } from "@/lib/ui/step-nav";
import { Input } from "@/lib/ui/input";
import { Label } from "@/lib/ui/label";
import { cn } from "@/lib/utils";
import type { PriceInput, Quote } from "@/lib/pricing/pricing";
import { CheckoutInput } from "../schema";
import { placeOrder } from "../server/actions";
import { quotedNames } from "./summary";
import { SummaryRows } from "./SummaryRows";

type Key = keyof CheckoutInput;
const EMPTY = {
  name: "",
  email: "",
  phone: "",
  postal: "",
  street: "",
  unit: "",
  pdpa: false,
  terms: false,
  marketing: false,
};

function TextField({
  id,
  label,
  error,
  ...props
}: {
  id: Key;
  label: string;
  error?: string;
} & React.ComponentProps<typeof Input>) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`k-${id}`} className="gap-1">
        {label}
        <FieldRequirement required inControl />
      </Label>
      <Input
        id={`k-${id}`}
        // Every text field at checkout is needed (see `CheckoutInput`).
        required
        aria-invalid={!!error}
        aria-describedby={error ? `k-${id}-error` : undefined}
        className="h-11 bg-card"
        {...props}
      />
      {error && (
        <span id={`k-${id}-error`} className="text-sm text-destructive">
          {error}
        </span>
      )}
    </div>
  );
}

function Agree({
  id,
  checked,
  onChange,
  error,
  required = false,
  children,
}: {
  id: Key;
  checked: boolean;
  onChange: (on: boolean) => void;
  error?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <label
      className={cn("flex items-start gap-3", error && "text-destructive")}
    >
      <input
        id={`k-${id}`}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        aria-invalid={!!error}
        required={required}
        className="mt-0.5 size-5 shrink-0 accent-primary"
      />
      <span>
        {children} <FieldRequirement required={required} inControl />
      </span>
    </label>
  );
}

/**
 * Step 3: contact and delivery details, then send the order for review. The
 * server emails it to O.space with a copy to the buyer. No payment is taken.
 */
export function CheckoutForm({
  input,
  quote,
  designName,
  onBack,
}: {
  /** The design's parts, sent so the server can price them itself. */
  input: PriceInput;
  quote: Quote;
  designName: string;
  onBack: () => void;
}) {
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  // A problem that isn't one field's, like the email not going out.
  const [formError, setFormError] = useState<string | null>(null);
  const [placed, setPlaced] = useState<{
    reference: string;
    buyerCopySent: boolean;
  } | null>(null);
  const [sending, startSending] = useTransition();
  const quoted = quotedNames(quote);

  const set = <K extends keyof typeof EMPTY>(
    key: K,
    value: (typeof EMPTY)[K],
  ) => {
    setForm((f) => ({ ...f, [key]: value }));
    // Clear a field's error once it's being fixed.
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };
  const text = (key: Exclude<Key, "pdpa" | "terms" | "marketing">) => ({
    id: key,
    value: form[key],
    error: errors[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      set(key, e.target.value),
  });

  const submit = () => {
    // Checked here for quick feedback, and again on the server.
    const local = CheckoutInput.safeParse(form);
    if (!local.success) {
      setErrors(
        Object.fromEntries(
          local.error.issues.map((i) => [String(i.path[0]), i.message]),
        ),
      );
      // Jump to the first field to fix, once it's marked.
      const first = local.error.issues[0];
      requestAnimationFrame(() => {
        const el = document.getElementById(`k-${String(first.path[0])}`);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
        el?.focus({ preventScroll: true });
      });
      return;
    }
    setFormError(null);
    startSending(async () => {
      const result = await placeOrder({
        contact: local.data,
        design: input,
        designName,
      });
      if (result.ok) setPlaced(result);
      else if ("errors" in result) setErrors(result.errors);
      else setFormError(result.message);
    });
  };

  if (placed) {
    return (
      <section className="mx-auto flex max-w-xl flex-col items-center gap-4 py-10 text-center">
        <CircleCheck aria-hidden="true" className="size-12 text-primary" />
        <h1 className="font-heading text-h1">Order sent for review</h1>
        <p className="text-muted-foreground">
          Your reference is{" "}
          <b className="text-foreground">{placed.reference}</b>.{" "}
          {placed.buyerCopySent ? (
            <>
              We&apos;ve emailed a summary to{" "}
              <b className="text-foreground">{form.email}</b>.
            </>
          ) : (
            <>
              We couldn&apos;t email you a copy, so please note your reference.
            </>
          )}{" "}
          The O.space team will check your design and email you an invoice. No
          payment has been taken.
        </p>
        <Link
          href="/"
          className={buttonVariants({ variant: "outline", size: "lg" })}
        >
          Back to home
        </Link>
      </section>
    );
  }

  // The fields still marked wrong; Next jumps to them until they're fixed.
  const issues = Object.entries(errors).flatMap(([key, message]) =>
    message ? [{ id: `k-${key}`, message }] : [],
  );
  return (
    <section className="flex flex-col gap-5 pb-28">
      <h1 className="font-heading text-h1">Checkout</h1>
      <div className="grid gap-8 lg:grid-cols-[1fr_360px]">
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <TextField
            label="Full name"
            placeholder="Your name"
            autoComplete="name"
            {...text("name")}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Email"
              placeholder="you@email.com"
              inputMode="email"
              autoComplete="email"
              {...text("email")}
            />
            <TextField
              label="Mobile (+65)"
              placeholder="8123 4567"
              inputMode="numeric"
              autoComplete="tel-national"
              {...text("phone")}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-[140px_1fr_140px]">
            <TextField
              label="Postal code"
              placeholder="123456"
              inputMode="numeric"
              maxLength={6}
              autoComplete="postal-code"
              {...text("postal")}
            />
            <TextField
              label="Block and street"
              placeholder="Block and street"
              autoComplete="street-address"
              {...text("street")}
            />
            <TextField
              label="Unit no."
              placeholder="#05-123"
              {...text("unit")}
            />
          </div>
          <div className="flex flex-col gap-3 rounded-2xl border bg-card px-5 py-4">
            <Agree
              id="pdpa"
              checked={form.pdpa}
              onChange={(on) => set("pdpa", on)}
              error={errors.pdpa}
              required
            >
              I agree that O.space may collect and use my details and floor plan
              to process this order and contact me about it.
            </Agree>
            <Agree
              id="terms"
              checked={form.terms}
              onChange={(on) => set("terms", on)}
              error={errors.terms}
              required
            >
              I agree to the Terms &amp; Conditions, including how changes and
              cancellations work.
            </Agree>
            <Agree
              id="marketing"
              checked={form.marketing}
              onChange={(on) => set("marketing", on)}
            >
              Send me tips and offers
            </Agree>
          </div>
          {formError && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}
          <p className="text-sm text-muted-foreground">
            No account needed. No payment is taken now: we email an invoice
            after the team reviews your order.
          </p>
          {/* Lets Enter in a field send the form. */}
          <button type="submit" hidden />
        </form>

        <aside className="flex flex-col gap-4">
          <div className="rounded-2xl border bg-card px-5 py-4">
            <h2 className="font-sans text-base font-semibold">
              Your design · {designName}
            </h2>
            <p className="mb-2 text-sm text-muted-foreground">
              Estimated price
            </p>
            <SummaryRows quote={quote} totalLabel="Total" />
            <p className="mt-2 text-sm text-muted-foreground">
              Excludes {quoted ? `${quoted} (quote needed) and ` : ""}GST until
              confirmed.
            </p>
          </div>
          <div className="rounded-2xl border bg-card px-5 py-4">
            <h2 className="font-sans text-base font-semibold">
              Estimated build time
            </h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              We&apos;ll confirm the delivery date when we review your order.
              Assembly takes 2–3 hours with 2 people, with no demolition or
              heavy tools.
            </p>
          </div>
        </aside>
      </div>

      <StepNav
        back={{ onClick: onBack }}
        next={{
          label: sending ? "Sending…" : "Place order",
          onClick: submit,
          pending: sending,
          issues,
          issuesShown: true,
        }}
      />
    </section>
  );
}
