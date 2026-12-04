"use client";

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
      ) : null}
      {hint && <p className="text-muted-foreground">{hint}</p>}
    </>
  );
}
