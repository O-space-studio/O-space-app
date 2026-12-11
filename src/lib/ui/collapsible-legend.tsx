"use client";

import type { ReactNode } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/lib/ui/collapsible";
import { cn } from "@/lib/utils";
import { GLASS } from "./glass";

/**
 * A card explaining what the marks on a drawing mean. Clicking its title
 * collapses it to just that title; it starts open.
 */
function CollapsibleLegend({
  title,
  defaultOpen = true,
  className,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Collapsible
      data-slot="collapsible-legend"
      defaultOpen={defaultOpen}
      render={<section aria-label={title} />}
      className={cn("rounded-xl text-xs", GLASS, className)}
    >
      <h2 className="text-h4">
        <CollapsibleTrigger className="justify-between rounded-xl p-3 data-panel-open:pb-2">
          {title}
        </CollapsibleTrigger>
      </h2>
      <CollapsibleContent className="px-3 pb-3">{children}</CollapsibleContent>
    </Collapsible>
  );
}

export { CollapsibleLegend };
