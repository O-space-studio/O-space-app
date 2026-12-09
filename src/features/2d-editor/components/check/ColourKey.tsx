"use client";

import { Info, PersonStanding } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/lib/ui/tooltip";
import type { Isovist } from "../../isovist";

/** The plan's own lines on the map: what the viewer can see, and what to do. */
export function ColourKey({
  isovist,
  homeM2,
  hint,
}: {
  isovist: Isovist | null;
  homeM2: number;
  /** What to do on the canvas, for a drawing or picking mode; else empty. */
  hint: string;
}) {
  return (
    <>
      {isovist ? (
        <div className="flex items-start gap-1.5">
          <p>
            The viewer can see{" "}
            <span className="font-medium tabular-nums">
              {isovist.areaM2.toFixed(0)} m²
            </span>
            {homeM2 > 0 && (
              <>
                , about{" "}
                <span className="font-medium tabular-nums">
                  {Math.min(100, Math.round((isovist.areaM2 / homeM2) * 100))} %
                </span>{" "}
                of your home
              </>
            )}
            .
          </p>
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label="About line of sight"
                  className="mt-0.5 shrink-0 rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                />
              }
            >
              <Info aria-hidden="true" className="size-4" />
            </TooltipTrigger>
            <TooltipContent className="max-w-64">
              {/* One paragraph, so the icon flows inline with the words
                  instead of becoming a column of the tooltip's flex row. */}
              <p>
                The areas in the house seen by the viewer depending on their
                position. Click on the floor or drag the{" "}
                {/* The viewer's marker on the plan, so it's recognised there. */}
                <span className="inline-flex size-4 translate-y-0.5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <PersonStanding aria-label="viewer" className="size-3" />
                </span>{" "}
                to move the viewer.
              </p>
            </TooltipContent>
          </Tooltip>
        </div>
      ) : null}
      {hint && <p className="text-muted-foreground">{hint}</p>}
    </>
  );
}
