"use client";

import { Download, Sparkles } from "lucide-react";
import Image from "next/image";
import { Button, buttonVariants } from "@/lib/ui/button";
import { Spinner } from "@/lib/ui/link-pending";
import { cn } from "@/lib/utils";
import { downloadAll, photoFile, type WalkPhoto } from "./useWalkPhotos";

/**
 * The walk-through's photos: pick one to see it large over the 3D view,
 * make it realistic with the AI, and download one or all of them.
 */
export function PhotosTab({
  photos,
  viewing,
  onView,
  onMakeReal,
}: {
  photos: WalkPhoto[];
  /** The photo shown large, if any. */
  viewing: number | null;
  onView: (id: number) => void;
  onMakeReal: (photo: WalkPhoto) => void;
}) {
  const at = photos.findIndex((p) => p.id === viewing);
  const photo = at >= 0 ? photos[at] : undefined;
  const realOnes = photos.flatMap((p, i) =>
    p.real ? [photoFile(p, i + 1, true)] : [],
  );
  const shown = photo && photoFile(photo, at + 1, !!photo.real);

  return (
    <div className="flex flex-col gap-3">
      <div>
        <h3 className="mb-1 text-h4">Photos</h3>
        <p className="text-sm text-muted-foreground">
          {photos.length === 0
            ? "Walk through your home and press P to take a photo. Then make it realistic with AI."
            : "Pick a photo to see it large. Making one realistic carries on while you walk."}
        </p>
      </div>

      {photos.length > 0 && (
        <ul aria-label="Your photos" className="grid grid-cols-2 gap-2">
          {photos.map((p, i) => (
            <li key={p.id}>
              <button
                type="button"
                aria-label={`Photo ${i + 1}${p.real ? ", realistic" : ""}`}
                aria-pressed={p.id === viewing}
                onClick={() => onView(p.id)}
                className={cn(
                  "relative block aspect-video w-full overflow-hidden rounded-lg bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  p.id === viewing && "ring-2 ring-primary",
                )}
              >
                {/* Data URLs, made in the browser or by the AI: nothing to optimise. */}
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

      {photo && shown && (
        <div className="flex flex-col gap-2 rounded-xl border bg-card p-3">
          <p className="text-sm font-medium">Photo {at + 1}</p>
          {photo.real && (
            <p className="text-sm text-muted-foreground">
              An AI impression: finishes and layout may differ from your design.
            </p>
          )}
          {photo.error && (
            <p role="alert" className="text-sm text-destructive">
              {photo.error}
            </p>
          )}
          <div className="flex flex-wrap gap-1.5">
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
          </div>
        </div>
      )}

      {realOnes.length > 0 && (
        <Button variant="outline" onClick={() => downloadAll(realOnes)}>
          <Download />
          Download all realistic ({realOnes.length})
        </Button>
      )}
    </div>
  );
}
