"use client";

import { CircleDot, X } from "lucide-react";
import { Button } from "@/lib/ui/button";
import { Card, CardContent } from "@/lib/ui/card";
import { dist, formatMetres, toMetres, type Vec } from "../geometry";
import { computeFaces, describeLine, lineThrough } from "../faces";
import { addNode } from "../ops";
import type { Doc, Ruler } from "../types";

/** The result of a measurement, with a way to drop points where it started or ended. */
export function MeasureCard({
  doc,
  ruler,
  onDrop,
  onClear,
}: {
  doc: Doc;
  ruler: Ruler;
  onDrop: (p: Vec) => void;
  onClear: () => void;
}) {
  const { a, b } = ruler;
  if (!b || !doc.scale) return null;

  const ends: { label: string; at: Vec }[] = [
    { label: "Add point at start", at: a },
    { label: "Add point at end", at: b },
  ];

  return (
    <Card className="w-64 gap-2 py-3 shadow-sm">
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
        <p className="text-xs text-muted-foreground">
          {describeLine(lineThrough(doc, computeFaces(doc), a, b))}
        </p>
        {ends.map(({ label, at }) => (
          <Button
            key={label}
            variant="outline"
            size="sm"
            disabled={!addNode(doc, at).ok}
            onClick={() => onDrop(at)}
          >
            <CircleDot />
            {label}
          </Button>
        ))}
      </CardContent>
    </Card>
  );
}
