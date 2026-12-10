"use client";

import { ChevronsLeftRight } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import type { Version } from "./useWalkPhotos";

/**
 * Two versions of a photo on top of each other, `left` cut off where the
 * handle is: drag it, or use the arrow keys, to wipe from one to the other.
 */
export function CompareSlider({
  left,
  right,
}: {
  left: Version;
  right: Version;
}) {
  /** How much of the width shows `left`, %. */
  const [at, setAt] = useState(50);

  return (
    <div className="absolute inset-0">
      {/* Data URLs, made in the browser or by the AI: nothing to optimise. */}
      <Image
        src={right.url}
        alt={right.label}
        fill
        unoptimized
        className="object-contain"
      />
      <div
        className="absolute inset-0"
        // Where the handle is: a value, so not a class.
        style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }}
      >
        <Image
          src={left.url}
          alt={left.label}
          fill
          unoptimized
          className="object-contain"
        />
      </div>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={at}
        onChange={(e) => setAt(Number(e.target.value))}
        aria-label={`Compare ${left.label} with ${right.label}`}
        aria-valuetext={`${at}% ${left.label}`}
        className="peer absolute inset-0 z-10 size-full cursor-ew-resize opacity-0"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-background shadow-xs peer-focus-visible:bg-ring"
        // The handle follows the value.
        style={{ left: `${at}%` }}
      >
        <span className="absolute top-1/2 left-1/2 flex size-8 -translate-1/2 items-center justify-center rounded-full border bg-background text-foreground shadow-xs">
          <ChevronsLeftRight className="size-4" />
        </span>
      </div>
      <span className="pointer-events-none absolute bottom-3 left-3 rounded-full border bg-card px-3 py-1 text-xs text-muted-foreground shadow-xs">
        {left.label}
      </span>
      <span className="pointer-events-none absolute right-3 bottom-3 rounded-full border bg-card px-3 py-1 text-xs text-muted-foreground shadow-xs">
        {right.label}
      </span>
    </div>
  );
}
