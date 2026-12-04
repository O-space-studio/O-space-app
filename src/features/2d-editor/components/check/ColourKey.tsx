"use client";

import type { CoolMode } from "../../analysis";
import type { Isovist } from "../../isovist";
import {
  AIR_TEMP_ABOUT,
  AIR_TEMP_ENDS,
  OVERLAYS,
  type Overlay,
} from "./ViewSwitcher";
import { Details } from "./Details";

/**
 * The map's name and colour scale, and what the viewer can see. Sits in the
 * plan's bottom-right corner, next to the Check panel.
 */
export function ColourKey({
  overlay,
  isovist,
  homeM2,
  hint,
  coolMode,
  coolRange,
  nothingCooling,
}: {
  overlay: Overlay;
  /** On Coolness: feels like or air temperature, and the scale's ends in °C. */
  coolMode: CoolMode;
  coolRange: [number, number];
  /** No aircon or fan is cooling, so there's no Coolness map yet. */
  nothingCooling: boolean;
  isovist: Isovist | null;
  homeM2: number;
  /** What to do on the canvas, for a drawing or picking mode; else empty. */
  hint: string;
}) {
  const lens = OVERLAYS.find((o) => o.id === overlay)!;
  const cool = overlay === "coolness";
  // Line of sight has no colour map: only the viewer's outline and its area.
  const shown =
    overlay === "seen"
      ? { ...lens, ends: null }
      : cool && coolMode === "air"
        ? { ...lens, about: AIR_TEMP_ABOUT, ends: AIR_TEMP_ENDS }
        : lens;
  if (cool && nothingCooling) {
    return (
      <p className="rounded-xl bg-background/95 px-3 py-2 text-sm shadow-sm backdrop-blur">
        Place an aircon to see it
      </p>
    );
  }
  if (!shown.ends && !hint && !isovist) return null;
  return (
    <div className="pointer-events-none flex w-72 max-w-full flex-col gap-1.5 rounded-xl bg-background/95 px-3 py-2 text-sm shadow-sm backdrop-blur">
      {shown.ends && (
        <div className="flex flex-col gap-1">
          <p className="font-medium text-foreground">
            {cool && coolMode === "air" ? "Air temperature" : shown.title}
          </p>
          <div className="h-2.5 rounded-full bg-linear-to-r from-blue-600 via-green-500 to-red-600 opacity-80" />
          <div className="flex justify-between text-foreground">
            <span>
              {shown.ends[0]}
              {cool && ` ${coolRange[0]} °C`}
            </span>
            <span>
              {shown.ends[1]}
              {cool && ` ${coolRange[1]} °C`}
            </span>
          </div>
        </div>
      )}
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
      {shown.ends && (
        <div className="pointer-events-auto">
          <Details key={overlay}>
            <p className="text-muted-foreground">{shown.about}</p>
          </Details>
        </div>
      )}
    </div>
  );
}
