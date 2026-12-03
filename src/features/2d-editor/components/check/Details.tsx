"use client";

import type { ReactNode } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/lib/ui/collapsible";

/** The longer explanation, shown only when asked for. */
export function Details({ children }: { children: ReactNode }) {
  return (
    <Collapsible>
      <CollapsibleTrigger className="w-auto rounded-sm text-sm text-muted-foreground hover:text-foreground">
        Details
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-2 pt-2 text-sm">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}
