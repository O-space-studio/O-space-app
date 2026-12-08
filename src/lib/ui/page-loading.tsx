import { LoaderCircle } from "lucide-react";

/**
 * Shown in place of a page while it loads, for a route's `loading.tsx`.
 * Fades in after a moment, so a quick page shows nothing.
 */
export function PageLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-dvh items-center justify-center bg-background animate-in fill-mode-backwards delay-300 duration-300 fade-in"
    >
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle className="size-4 motion-safe:animate-spin" />
        Loading…
      </div>
    </div>
  );
}
