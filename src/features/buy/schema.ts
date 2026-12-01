import { z } from "zod";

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
