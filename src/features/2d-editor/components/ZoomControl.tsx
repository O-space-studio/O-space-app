"use client";

import { Maximize, Minus, Plus } from "lucide-react";
import { GLASS } from "@/lib/ui/glass";
import { Slider } from "@/lib/ui/slider";
import { cn } from "@/lib/utils";

/** Zoom levels the slider spans, as a share of "the whole plan in view". */
export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 8;
/** How much one press of + or − zooms by. */
export const ZOOM_STEP = 1.25;

const BUTTON =
  "flex size-9 items-center justify-center rounded-full hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring";

/**
 * The zoom bar the plan, Check & improve and the 3D view share: + over a
 * slider over −, then a button to fit the whole home. The slider moves in
 * powers of two, so each stretch of it zooms by the same amount.
 *
 * `level` is 1 when the whole plan fits; `onLevel` asks for a new level.
 */
export function ZoomControl({
  level,
  onLevel,
  onFit,
  fitLabel,
}: {
  level: number;
  onLevel: (level: number) => void;
  onFit: () => void;
  fitLabel: string;
}) {
  const clamp = (l: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, l));
  const pct = `${Math.round(level * 100)}%`;
  return (
    <div
      role="group"
      aria-label="Zoom"
      className={cn(
        "pointer-events-auto flex w-9 flex-col items-center rounded-full",
        GLASS,
      )}
    >
      <button
        type="button"
        aria-label="Zoom in"
        title="Zoom in"
        onClick={() => onLevel(clamp(level * ZOOM_STEP))}
        className={BUTTON}
      >
        <Plus className="size-4" />
      </button>
      <div className="flex h-32 justify-center py-1.5" title={pct}>
        <Slider
          orientation="vertical"
          aria-label="Zoom level"
          min={Math.log2(ZOOM_MIN)}
          max={Math.log2(ZOOM_MAX)}
          step={0.05}
          value={Math.log2(clamp(level))}
          onValueChange={(v) =>
            onLevel(2 ** (Array.isArray(v) ? (v[0] ?? 0) : v))
          }
          className="[&>div]:min-h-0!"
        />
      </div>
      <button
        type="button"
        aria-label="Zoom out"
        title="Zoom out"
        onClick={() => onLevel(clamp(level / ZOOM_STEP))}
        className={BUTTON}
      >
        <Minus className="size-4" />
      </button>
      <div aria-hidden className="h-px w-5 bg-border" />
      <button
        type="button"
        aria-label={fitLabel}
        title={fitLabel}
        onClick={onFit}
        className={BUTTON}
      >
        <Maximize className="size-3.5" />
      </button>
    </div>
  );
}
