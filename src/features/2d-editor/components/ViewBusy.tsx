import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Says the 3D view is working something out. `cover` hides a scene that isn't
 * ready to be seen; without it the scene stays visible and usable underneath.
 * Fades in after a moment, so a quick load shows nothing.
 */
export function ViewBusy({ label, cover }: { label: string; cover?: boolean }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "absolute inset-0 z-[5] flex items-center justify-center animate-in fill-mode-backwards delay-300 duration-300 fade-in",
        cover ? "bg-card" : "pointer-events-none bg-background/50",
      )}
    >
      <div className="flex items-center gap-2 rounded-xl bg-background/95 px-3 py-2 text-sm shadow-sm ring-1 ring-foreground/10">
        <LoaderCircle className="size-4 text-muted-foreground motion-safe:animate-spin" />
        {label}
      </div>
    </div>
  );
}
