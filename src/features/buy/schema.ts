import { z } from "zod";
import type { PriceInput } from "@/lib/pricing/pricing";

/** Singapore numbers start with 6, 8 or 9 and have 8 digits. */
const SG_PHONE = /^[689]\d{7}$/;

/** What the checkout form collects. Parse it before using it anywhere. */
export const CheckoutInput = z.object({
  name: z.string().trim().min(2, "Enter your full name"),
  email: z.email("Enter a valid email address"),
  phone: z
    .string()
    .transform((v) => v.replace(/\s/g, ""))
    .pipe(z.string().regex(SG_PHONE, "Enter an 8-digit Singapore number")),
  postal: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter a 6-digit postal code"),
  street: z.string().trim().min(3, "Enter your block and street"),
  unit: z.string().trim().min(2, "Enter your unit number"),
  pdpa: z.literal(true, { error: "Please agree to continue" }),
  terms: z.literal(true, { error: "Please agree to continue" }),
  marketing: z.boolean().default(false),
});
export type CheckoutInput = z.infer<typeof CheckoutInput>;

/** A whole number of parts, capped so a tampered request can't ask for millions. */
const count = z.number().int().min(0).max(10_000);

/** A panel width in mm, as a record key: keys arrive as strings. */
const widthMm = z.string().regex(/^\d{1,5}$/);

/**
 * The design's parts, counted in the browser. The server prices them again
 * from its own price list, so a price can't be changed on the way.
 *
 * It lists exactly the fields of `PriceInput`, optional ones included: the
 * typecheck fails if a field is added to one and not the other, since the
 * browser would send a field this drops, or this would demand one the
 * browser never sends.
 */
export const DesignInput = z.object({
  // Panel width in mm -> how many. Keys arrive as strings.
  panels: z.record(widthMm, count),
  // Cladding for finishes on the plan's own walls, counted the same way.
  cladding: z.record(widthMm, count).optional(),
  starters: count,
  heightM: z.number().positive().max(10),
  doors: count,
  glass: count,
  adaptors: count,
  tJoints: count,
  crosses: count,
  caps: count,
  finishes: z
    .array(
      z.object({
        material: z.string().min(1).max(100),
        areaSqm: z.number().min(0).max(100_000),
      }),
    )
    .max(200),
  tracks: count,
  outlets: z.object({ threePin: count, usb: count }),
} satisfies { [K in keyof PriceInput]-?: z.ZodType<PriceInput[K]> });

/** Everything `placeOrder` needs: who's ordering, and what. */
export const OrderRequest = z.object({
  contact: CheckoutInput,
  design: DesignInput,
  designName: z.string().trim().min(1).max(100),
});
export type OrderRequest = z.infer<typeof OrderRequest>;
