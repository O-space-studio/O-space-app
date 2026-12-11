import { LoaderCircle } from "lucide-react";

/**
 * A full-screen cover shown while a page loads (the app's `loading.tsx`,
 * and pages reading the saved plan). The cover is instant so nothing
 * half-loaded shows through; the spinner fades in after a moment, so a
 * quick page shows only a blank flash.
 */
export function PageLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      // Above every layer, including the tour (z-70).
      className="fixed inset-0 z-100 flex items-center justify-center bg-background"
    >
      <div className="flex items-center gap-2 text-sm text-muted-foreground animate-in fill-mode-backwards delay-300 duration-300 fade-in">
        <LoaderCircle className="size-4 motion-safe:animate-spin" />
        Loading…
      </div>
    </div>
  );
}
