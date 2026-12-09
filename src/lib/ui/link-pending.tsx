"use client";

import { LoaderCircle } from "lucide-react";
import { useLinkStatus } from "next/link";
import type { ReactNode } from "react";

/** A spinning icon, for a button whose work is under way. */
export function Spinner() {
  return <LoaderCircle className="motion-safe:animate-spin" />;
}

/**
 * A link's icon, swapped for a spinner while the page it goes to is on its
 * way, so a slow page still answers the click. Same size, so nothing moves.
 * Use inside a `Link`.
 */
export function LinkPending({ icon }: { icon: ReactNode }) {
  return useLinkStatus().pending ? <Spinner /> : icon;
}
