"use client";

import { LoaderCircle } from "lucide-react";
import { useLoadingCover } from "@/lib/ui/loading-cover";

/**
 * Says the 3D view is working something out. `cover` hides a scene that isn't
 * ready to be seen and keeps the full-screen loading overlay up meanwhile;
 * without it the scene stays visible and usable underneath, and the message
 * fades in after a moment, so a quick load shows nothing.
 */
export function ViewBusy({ label, cover }: { label: string; cover?: boolean }) {
  if (cover) return <ViewCover />;
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center bg-background/50 animate-in fill-mode-backwards delay-300 duration-300 fade-in"
    >
      <div className="flex items-center gap-2 rounded-xl bg-background/95 px-3 py-2 text-sm shadow-sm ring-1 ring-foreground/10">
        <LoaderCircle className="size-4 text-muted-foreground motion-safe:animate-spin" />
        {label}
      </div>
    </div>
  );
}

/** A plain sheet over the unready scene, under the loading overlay. */
function ViewCover() {
  useLoadingCover(true);
  return <div className="absolute inset-0 z-[5] bg-card" />;
}
