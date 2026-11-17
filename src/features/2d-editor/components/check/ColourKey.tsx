"use client";

import type { Isovist } from "../../isovist";
import { OVERLAYS, type Overlay } from "./ViewSwitcher";

/**
 * What the colours mean, in words, and what can be seen from where the user
 * clicked. Sits in the plan's bottom-right corner, next to the Check panel.
 */
export function ColourKey({
  overlay,
  isovist,
  homeM2,
  hint,
}: {
  overlay: Overlay;
  isovist: Isovist | null;
  homeM2: number;
  /** What to do on the canvas right now. */
  hint: string;
}) {
  const shown = OVERLAYS.find((o) => o.id === overlay)!;
  return (
    <div className="pointer-events-none flex w-72 max-w-full flex-col gap-1.5 rounded-xl bg-background/95 px-3 py-2 text-xs shadow-sm ring-1 ring-foreground/10 backdrop-blur">
      <p className="text-foreground">{shown.about}</p>
      {shown.ends && (
        <div className="flex flex-col gap-0.5">
          <div className="h-1.5 rounded-full bg-linear-to-r from-blue-600 via-green-500 to-red-600 opacity-80" />
          <div className="flex justify-between text-muted-foreground">
            <span>{shown.ends[0]}</span>
            <span>{shown.ends[1]}</span>
          </div>
        </div>
      )}
      {isovist ? (
        <p>
          From the dot you can see{" "}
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
      ) : null}
      <p className="text-muted-foreground">{hint}</p>
    </div>
  );
}
