"use client";

import { ArrowLeftRight, PenLine, X } from "lucide-react";
import { Button } from "@/lib/ui/button";
import { Card, CardContent } from "@/lib/ui/card";
import { Kbd } from "@/lib/ui/kbd";
import { computeFaces, describeLine, lineThrough } from "../faces";
import { dist, formatMetres, toMetres } from "../geometry";
import type { Placement } from "../partition";
import type { Doc, Ruler } from "../types";

/**
 * The result of a measurement. When it ran along a wall face, a new wall can
 * be started from it: its near face goes exactly at the end of the
 * measurement, so the measured length is the clear room size.
 */
export function MeasureCard({
  doc,
  ruler,
  placement,
  onFlip,
  onStartWall,
  onClear,
}: {
  doc: Doc;
  ruler: Ruler;
  placement: Placement | null;
  onFlip: () => void;
  onStartWall: () => void;
  onClear: () => void;
}) {
  const { a, b } = ruler;
  if (!b || !doc.scale) return null;
  const line = lineThrough(doc, computeFaces(doc), a, b);
  const onFace = !!line && line.along !== "centre";

  return (
    <Card className="w-72 gap-2 py-3 shadow-sm">
      <CardContent className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">Distance</span>
          <span className="flex items-center gap-1 font-medium">
            {formatMetres(toMetres(doc.scale, dist(a, b)))}
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Clear measurement"
              onClick={onClear}
            >
              <X />
            </Button>
          </span>
        </div>
        <p className="text-xs text-muted-foreground">{describeLine(line)}.</p>

        {placement ? (
          <>
            <p className="text-xs text-muted-foreground">
              A new wall here would start with its near face at the end of this
              measurement (shown dashed), so the space you measured stays
              exactly this size.
            </p>
            <div className="flex gap-2">
              <Button size="sm" className="flex-1" onClick={onStartWall}>
                <PenLine />
                Start a wall here
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={onFlip}
                aria-label="Put the wall on the other side of the mark"
              >
                <ArrowLeftRight />
                <Kbd>X</Kbd>
              </Button>
            </div>
          </>
        ) : (
          onFace && (
            <p className="text-xs text-muted-foreground">
              A wall can&apos;t start here: it would run off the end of the wall
              or into a door or window.
            </p>
          )
        )}
      </CardContent>
    </Card>
  );
}
