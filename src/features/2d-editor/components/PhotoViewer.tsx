"use client";

import { Download, Sparkles, X } from "lucide-react";
import Image from "next/image";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Button, buttonVariants } from "@/lib/ui/button";
import { Spinner } from "@/lib/ui/link-pending";
import { cn } from "@/lib/utils";
import { ViewBusy } from "./ViewBusy";
import { downloadAll, photoFile, type WalkPhoto } from "./useWalkPhotos";

/**
 * The walk-through's photos over the whole window: one large, the rest to
 * pick from below. Taking a photo is free; only "Make it realistic" calls
 * the AI. Esc or Close goes back to the walk.
 */
export function PhotoViewer({
  photos,
  current,
  onCurrent,
  onMakeReal,
  onClose,
}: {
  photos: WalkPhoto[];
  /** The id of the photo shown large. */
  current: number;
  onCurrent: (id: number) => void;
  onMakeReal: (photo: WalkPhoto) => void;
  onClose: () => void;
}) {
  // While it's open, keys are the viewer's: none walk, take photos or end
  // the walk behind it. Caught first, before the 3D view's listeners.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const at = Math.max(
    0,
    photos.findIndex((p) => p.id === current),
  );
  const photo = photos[at];
  if (!photo) return null;
  const shown = photoFile(photo, at + 1, !!photo.real);
  const realOnes = photos.flatMap((p, i) =>
    p.real ? [photoFile(p, i + 1, true)] : [],
  );

  // On the page itself, so nothing around the 3D view can clip it.
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Your photos"
      className="fixed inset-0 z-50 flex flex-col gap-3 bg-background/95 p-4 backdrop-blur-sm"
    >
      <div className="flex items-center gap-3">
        <p className="font-medium">
          Photo {at + 1} of {photos.length}
          {photo.real && (
            <span className="ml-2 text-sm font-normal text-muted-foreground">
              Realistic: an AI impression, finishes and layout may differ from
              your design.
            </span>
          )}
        </p>
        <Button
          className="ml-auto"
          variant="outline"
          size="sm"
          onClick={onClose}
          autoFocus
        >
          <X />
          Back to the walk
        </Button>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden rounded-xl bg-muted">
        {/* Data URLs, made in the browser or by the AI: nothing to optimise. */}
        <Image
          src={shown.url}
          alt={
            photo.real
              ? `Realistic photo ${at + 1}`
              : `Photo ${at + 1} of the 3D view`
          }
          fill
          unoptimized
          className="object-contain"
        />
        {photo.making && <ViewBusy label="Making it realistic…" />}
      </div>

      {photo.error && (
        <p role="alert" className="text-sm text-destructive">
          {photo.error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant={photo.real ? "outline" : "default"}
          disabled={photo.making}
          onClick={() => onMakeReal(photo)}
        >
          {photo.making ? <Spinner /> : <Sparkles />}
          {photo.making
            ? "Making it realistic…"
            : photo.real
              ? "Try again"
              : "Make it realistic"}
        </Button>
        <a
          href={shown.url}
          download={shown.name}
          className={buttonVariants({ size: "sm", variant: "outline" })}
        >
          <Download />
          Download
        </a>
        {realOnes.length > 0 && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => downloadAll(realOnes)}
          >
            <Download />
            Download all realistic ({realOnes.length})
          </Button>
        )}
      </div>

      {photos.length > 1 && (
        <ul aria-label="All photos" className="flex gap-2 overflow-x-auto pb-1">
          {photos.map((p, i) => (
            <li key={p.id} className="shrink-0">
              <button
                type="button"
                aria-label={`Photo ${i + 1}${p.real ? ", realistic" : ""}`}
                aria-current={p.id === photo.id}
                onClick={() => onCurrent(p.id)}
                className={cn(
                  "relative block h-16 w-28 overflow-hidden rounded-lg bg-muted ring-offset-2 ring-offset-background outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  p.id === photo.id && "ring-2 ring-primary",
                )}
              >
                <Image
                  src={p.real ?? p.shot}
                  alt=""
                  fill
                  unoptimized
                  className="object-cover"
                />
                {(p.making || p.real) && (
                  <span className="absolute right-1 bottom-1 flex size-5 items-center justify-center rounded-full bg-background/90 text-foreground [&_svg]:size-3">
                    {p.making ? <Spinner /> : <Sparkles />}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>,
    document.body,
  );
}
