"use client";

import { X } from "lucide-react";
import Image from "next/image";
import { useEffect } from "react";
import { Button } from "@/lib/ui/button";
import { CompareSlider } from "./CompareSlider";
import { ViewBusy } from "./ViewBusy";
import type { Version } from "./useWalkPhotos";

/**
 * A walk-through photo shown large, in place of the 3D view. Its buttons are
 * in the Photos tab beside it. Esc or the X goes back to the view.
 */
export function PhotoViewer({
  version,
  against,
  making,
  n,
  of,
  onClose,
}: {
  /** The version of the photo to show. */
  version: Version;
  /** Another version to compare it with, side by side with a slider. */
  against?: Version;
  /** The AI is making it realistic. */
  making: boolean;
  /** Its number, and how many photos there are. */
  n: number;
  of: number;
  onClose: () => void;
}) {
  // While it's open, keys don't walk, take photos or end the walk behind
  // it: Esc closes it instead. Caught first, before the 3D view's listeners.
  // Arrows on a focused control (the panel's tabs) are still its own.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const free =
        !(e.target instanceof HTMLElement) || e.target === document.body;
      if (e.key.startsWith("Arrow") && !free) return;
      e.stopPropagation();
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <div
      role="region"
      aria-label={`Photo ${n} of ${of}`}
      className="absolute inset-0 z-30 flex flex-col bg-card"
    >
      {against ? (
        <CompareSlider left={version} right={against} />
      ) : (
        // Data URLs, made in the browser or by the AI: nothing to optimise.
        <Image
          src={version.url}
          alt={`Photo ${n}: ${version.label}`}
          fill
          unoptimized
          className="object-contain"
        />
      )}
      {making && <ViewBusy label="Making it realistic…" />}
      <div className="absolute top-3 right-3 left-3 flex items-center gap-2">
        <p className="rounded-full border bg-card px-3 py-1 text-xs text-muted-foreground shadow-xs">
          Photo {n} of {of}
          {" · "}
          {version.label}
          {against && ` and ${against.label}`}
        </p>
        <Button
          className="ml-auto shadow-xs"
          variant="outline"
          size="icon-sm"
          aria-label="Close the photo"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
    </div>
  );
}
