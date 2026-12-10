"use client";

import { X } from "lucide-react";
import Image from "next/image";
import { useState, useTransition } from "react";
import { Button, buttonVariants } from "@/lib/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import { Spinner } from "@/lib/ui/link-pending";
import type { Lighting } from "../lighting";
import { makePhotoReal } from "../server/photo";
import type { Doc } from "../types";

/**
 * A photo taken while walking through, and the AI's realistic version of it.
 * Taking one is free; only "Make it realistic" calls the AI.
 */
export function WalkPhotoCard({
  shot,
  doc,
  lighting,
  onClose,
}: {
  /** The photo, a JPEG data URL. */
  shot: string;
  doc: Doc;
  lighting: Lighting;
  onClose: () => void;
}) {
  const [real, setReal] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const makeReal = () =>
    start(async () => {
      setError(null);
      const finishes = doc.surfaces.flatMap((s) =>
        s.finishes.map((f) => f.material),
      );
      try {
        const result = await makePhotoReal({ shot, finishes, lighting });
        if (result.ok) setReal(result.image);
        else setError(result.error);
      } catch {
        // Offline, or the server didn't answer.
        setError(
          "Couldn't reach the server. Check your connection and try again.",
        );
      }
    });

  return (
    <Card size="sm" className="w-96 max-w-full border shadow-xs ring-0">
      <CardHeader>
        <CardTitle>{real ? "Realistic photo" : "Photo"}</CardTitle>
        <CardAction>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close the photo"
            onClick={onClose}
          >
            <X />
          </Button>
        </CardAction>
        {real && (
          <CardDescription>
            An AI impression: finishes and layout may differ from your design.
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <div className="relative aspect-video overflow-hidden rounded-lg bg-muted">
          {/* Data URLs, made in the browser or by the AI: nothing to optimise. */}
          <Image
            src={real ?? shot}
            alt={real ? "Realistic photo of the room" : "Photo of the 3D view"}
            fill
            unoptimized
            className="object-contain"
          />
        </div>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-1.5">
          {real ? (
            <>
              <a
                href={real}
                download={`o-space-photo.${real.startsWith("data:image/png") ? "png" : "jpg"}`}
                className={buttonVariants({ size: "sm" })}
              >
                Download
              </a>
              <Button
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={makeReal}
              >
                {pending ? (
                  <>
                    Making it realistic… <Spinner />
                  </>
                ) : (
                  "Try again"
                )}
              </Button>
            </>
          ) : (
            <Button size="sm" disabled={pending} onClick={makeReal}>
              {pending ? (
                <>
                  Making it realistic… <Spinner />
                </>
              ) : (
                "Make it realistic"
              )}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
