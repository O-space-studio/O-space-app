"use client";

import { ChevronsLeftRight, Download, Sparkles } from "lucide-react";
import Image from "next/image";
import { Button, buttonVariants } from "@/lib/ui/button";
import { Spinner } from "@/lib/ui/link-pending";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import { cn } from "@/lib/utils";
import {
  downloadAll,
  compareWith,
  pickVersion,
  realFiles,
  versionFile,
  versionsOf,
  type Render,
  type WalkPhoto,
  type Which,
} from "./useWalkPhotos";

/** A render's state in a word or two, with a spinner while the AI works. */
function Status({ render }: { render: Render }) {
  if (render.making) {
    return (
      <span className="flex items-center gap-1 text-muted-foreground [&_svg]:size-3">
        <Spinner /> Making it realistic…
      </span>
    );
  }
  if (render.error) return <span className="text-destructive">Failed</span>;
  return render.real ? (
    <span className="text-muted-foreground">Realistic</span>
  ) : null;
}

/**
 * The walk-through's photos: pick one to see it large over the 3D view,
 * make it realistic, try it in the quiz's three looks, and download them.
 */
export function PhotosTab({
  photos,
  viewing,
  shown,
  against,
  onView,
  onShow,
  onAgainst,
  onMakeReal,
  onTryLooks,
  canTry,
}: {
  photos: WalkPhoto[];
  /** The photo shown large, if any, and which version of it. */
  viewing: number | null;
  shown: string;
  /** The version it's compared with, or null for none. */
  against: string | null;
  onView: (id: number) => void;
  onShow: (key: string) => void;
  onAgainst: (key: string | null) => void;
  onMakeReal: (photo: WalkPhoto, which: Which, render: Render) => void;
  onTryLooks: (photo: WalkPhoto) => void;
  /** Looks can be tried only while walking: they're taken from the photo's spot. */
  canTry: boolean;
}) {
  const at = photos.findIndex((p) => p.id === viewing);
  const photo = at >= 0 ? photos[at] : undefined;
  const versions = photo ? versionsOf(photo) : [];
  const version = photo && pickVersion(photo, shown);
  const reals = realFiles(photos);
  const compared =
    photo && version ? compareWith(photo, version, against) : null;
  const busy = !!photo?.trying || !!photo?.looks?.some((l) => l.making);

  return (
    <div className="flex flex-col gap-3">
      <div>
        <h3 className="mb-1 text-h4">Photos</h3>
        <p className="text-sm text-muted-foreground">
          {photos.length === 0
            ? "Walk through your home and press P to take a photo. Then make it realistic with AI, or try it in your three looks."
            : "Pick a photo to see it large. The AI carries on while you walk."}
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
                {(p.making || p.trying || p.real) && (
                  <span className="absolute right-1 bottom-1 flex size-5 items-center justify-center rounded-full bg-background/90 text-foreground [&_svg]:size-3">
                    {p.making || p.trying ? <Spinner /> : <Sparkles />}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}

      {photo && version && (
        <div className="flex flex-col gap-3 rounded-xl border bg-card p-3 text-sm">
          <div className="flex flex-col gap-1.5">
            <p className="font-medium">Photo {at + 1}</p>
            {versions.length > 1 && (
              <ToggleGroup
                value={[version.key]}
                onValueChange={(v) => v[0] && onShow(v[0])}
                aria-label={compared ? "Left of the slider" : "Version to show"}
                variant="outline"
                size="sm"
                className="flex-wrap"
              >
                {versions.map((v) => (
                  <ToggleGroupItem key={v.key} value={v.key}>
                    {v.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            )}
            {compared && (
              <>
                <p className="text-muted-foreground">Compare with</p>
                <ToggleGroup
                  value={[compared.key]}
                  onValueChange={(v) => v[0] && onAgainst(v[0])}
                  aria-label="Right of the slider"
                  variant="outline"
                  size="sm"
                  className="flex-wrap"
                >
                  {versions
                    .filter((v) => v.key !== version.key)
                    .map((v) => (
                      <ToggleGroupItem key={v.key} value={v.key}>
                        {v.label}
                      </ToggleGroupItem>
                    ))}
                </ToggleGroup>
              </>
            )}
            {versions.length > 1 && (
              <Button
                size="sm"
                variant="outline"
                className="self-start"
                aria-pressed={!!compared}
                onClick={() =>
                  onAgainst(
                    compared
                      ? null
                      : versions.find((v) => v.key !== version.key)!.key,
                  )
                }
              >
                <ChevronsLeftRight />
                {compared ? "Stop comparing" : "Compare with a slider"}
              </Button>
            )}
            {version.key !== "3d" && (
              <p className="text-muted-foreground">
                {version.key === "real"
                  ? "An AI impression: finishes and layout may differ from your design."
                  : "Your home in this look, with its AI style. An AI impression: it may differ from the real thing."}
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant={photo.real ? "outline" : "default"}
              disabled={photo.making}
              onClick={() => onMakeReal(photo, "own", photo)}
            >
              {photo.making ? <Spinner /> : <Sparkles />}
              {photo.making
                ? "Making it realistic…"
                : photo.real
                  ? "Make realistic again"
                  : "Make it realistic"}
            </Button>
            <a
              href={version.url}
              download={versionFile(version, at + 1).name}
              className={buttonVariants({ size: "sm", variant: "outline" })}
            >
              <Download />
              Download
            </a>
          </div>
          {photo.error && (
            <p role="alert" className="text-destructive">
              {photo.error}
            </p>
          )}

          <div className="flex flex-col gap-1.5 border-t pt-3">
            <p className="font-medium">Your 3 looks</p>
            {photo.looks ? (
              <ul className="flex flex-col gap-1">
                {photo.looks.map((l) => (
                  <li key={l.lookId} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{l.name}</span>
                    <Status render={l} />
                    {l.error && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          onMakeReal(photo, { lookId: l.lookId }, l)
                        }
                      >
                        Try again
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">
                See this spot in each of your quiz&apos;s looks, fully styled by
                the AI, then made realistic. Your own design stays as it is.
              </p>
            )}
            {photo.trying && (
              <p
                role="status"
                className="flex items-center gap-1.5 text-muted-foreground"
              >
                <Spinner />
                {photo.trying}
              </p>
            )}
            {photo.tryError && (
              <p role="alert" className="text-destructive">
                {photo.tryError}
              </p>
            )}
            <Button
              size="sm"
              variant="outline"
              className="self-start"
              disabled={!canTry || busy}
              title={
                canTry
                  ? undefined
                  : "Walk through to try your looks: they're taken from where you stood"
              }
              onClick={() => onTryLooks(photo)}
            >
              <Sparkles />
              {photo.looks ? "Try your looks again" : "Try in your 3 looks"}
            </Button>
            {!canTry && (
              <p className="text-muted-foreground">
                Walk through to try your looks.
              </p>
            )}
          </div>
        </div>
      )}

      {reals.length > 0 && (
        <Button variant="outline" onClick={() => downloadAll(reals)}>
          <Download />
          Download all realistic ({reals.length})
        </Button>
      )}
    </div>
  );
}
