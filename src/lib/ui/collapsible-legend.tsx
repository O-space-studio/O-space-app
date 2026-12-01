"use client";

import { Collapsible } from "@base-ui/react/collapsible";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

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
    <Collapsible.Root
      data-slot="collapsible-legend"
      defaultOpen={defaultOpen}
      render={<section aria-label={title} />}
      className={cn("rounded-xl border bg-card text-xs shadow-xs", className)}
    >
      <h2 className="text-xs font-medium">
        <Collapsible.Trigger className="group flex w-full items-center justify-between gap-2 rounded-xl p-3 text-left font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          {title}
          <ChevronDown
            aria-hidden="true"
            className="size-4 shrink-0 transition-transform group-data-panel-open:rotate-180"
          />
        </Collapsible.Trigger>
      </h2>
      <Collapsible.Panel className="px-3 pb-3">{children}</Collapsible.Panel>
    </Collapsible.Root>
  );
}

export { CollapsibleLegend };
