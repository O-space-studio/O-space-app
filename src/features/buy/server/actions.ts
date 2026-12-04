"use server";
import "server-only";

import { randomUUID } from "node:crypto";
import { orderEmail, type Order } from "../orderEmail";
import { PRICE_LIST, materialName } from "@/lib/pricing/priceList";
import { priceDesign } from "@/lib/pricing/pricing";
import { OrderRequest } from "../schema";
import { clientEmail, sendEmail } from "./email";

export type OrderResult =
  | { ok: true; reference: string; buyerCopySent: boolean }
  | { ok: false; errors: Record<string, string> }
  | { ok: false; message: string };

const NOT_SENT =
  "We couldn't send your order just now. Please try again in a few minutes.";

/**
 * Take an order: price the design again here, then email it to O.space and
 * a copy to the buyer. Both get the same reference to talk about.
 *
 * Nothing is stored yet, because `lib/db` has no orders table, so the two
 * emails are the record of the order. No payment is taken.
 */
export async function placeOrder(input: unknown): Promise<OrderResult> {
  const parsed = OrderRequest.safeParse(input);
  if (!parsed.success) {
    // Problems with the form go back to its fields by name.
    const fields = parsed.error.issues.filter((i) => i.path[0] === "contact");
    if (fields.length) {
      return {
        ok: false,
        errors: Object.fromEntries(
          fields.map((i) => [String(i.path[1]), i.message]),
        ),
      };
    }
    return {
      ok: false,
      message:
        "We couldn't read your design. Go back to the editor, then try again.",
    };
  }
  const { contact, design, designName } = parsed.data;

  const order: Order = {
    reference: `OS-${randomUUID().slice(0, 8).toUpperCase()}`,
    placedAt: new Date(),
    designName,
    contact,
    // Priced from the counts, never from a price the browser sent.
    quote: priceDesign(design, PRICE_LIST, materialName),
  };

  // O.space has to get it, or the order is lost: fail if it doesn't send.
  try {
    await sendEmail({
      to: clientEmail(),
      replyTo: contact.email,
      ...orderEmail(order, "client"),
    });
  } catch (error) {
    console.error(`Order ${order.reference}: email to O.space failed`, error);
    return { ok: false, message: NOT_SENT };
  }

  // The buyer's copy is a courtesy: the order still stands without it.
  let buyerCopySent = true;
  try {
    await sendEmail({
      to: contact.email,
      replyTo: clientEmail(),
      ...orderEmail(order, "buyer"),
    });
  } catch (error) {
    console.error(`Order ${order.reference}: buyer's copy failed`, error);
    buyerCopySent = false;
  }

  return { ok: true, reference: order.reference, buyerCopySent };
}
