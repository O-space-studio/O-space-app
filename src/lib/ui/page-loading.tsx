import Image from "next/image";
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
      {/* Unoptimized: the optimiser would flatten the animation. Its colour,
          Olive/100 (#E4E6D6, `accent`), is baked in: an image can't take a
          theme colour. */}
      <Image
        src="/loading/spinner.svg"
        alt=""
        width={96}
        height={96}
        unoptimized
        className="size-24"
      />
      <span className="text-sm text-accent">Loading…</span>
    </div>
  );
}
