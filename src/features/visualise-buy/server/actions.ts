"use server";
import "server-only";

import { randomUUID } from "node:crypto";
import { CheckoutInput } from "../schema";

type Result =
  | { ok: true; reference: string }
  | { ok: false; errors: Record<string, string> };

/**
 * Take an order request. Only the delivery details are checked here.
 *
 * TODO: nothing is stored or sent yet, because `lib/db` doesn't exist. Once
 * it does, save the order with the saved design and work the price out again
 * on the server from that design, rather than trusting the browser.
 */
export async function placeOrder(input: unknown): Promise<Result> {
  const parsed = CheckoutInput.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      errors: Object.fromEntries(
        parsed.error.issues.map((i) => [String(i.path[0]), i.message]),
      ),
    };
  }
  return {
    ok: true,
    reference: `OS-${randomUUID().slice(0, 8).toUpperCase()}`,
  };
}
