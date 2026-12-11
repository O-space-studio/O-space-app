import { cn } from "@/lib/utils";

/**
 * The loading overlay: dims the whole screen and plays the spinner. Always
 * mounted, so it fades out as well as in. It waits a moment before fading
 * in, so quick work shows nothing. Shown by `LoadingCover`.
 */
export function PageLoading({ show }: { show: boolean }) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-hidden={!show}
      className={cn(
        // Dark in both modes on purpose, like the dialog overlay.
        "fixed inset-0 z-100 flex flex-col items-center justify-center gap-3 bg-black/50 transition-opacity duration-300 supports-backdrop-filter:backdrop-blur-xs motion-reduce:transition-none",
        show ? "opacity-100 delay-300" : "pointer-events-none opacity-0",
      )}
    >
      <video
        src="/loading/spinner.webm"
        autoPlay
        loop
        muted
        playsInline
        aria-hidden="true"
        // Recolours the animation to Olive/100 (#E4E6D6, `accent`): CSS
        // can't tint a video with a theme variable. Filters run off the
        // main thread, so it keeps playing while the page is busy.
        className="size-24 [filter:brightness(0)_invert(1)_sepia(1)_brightness(0.9)]"
      />
      <span className="text-sm text-accent">Loading…</span>
    </div>
  );
}
