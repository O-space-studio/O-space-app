"use client";

import {
  Columns3,
  RotateCw,
  SquareSplitHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/lib/ui/button";

/**
 * A suggested space picked on the plan: its dashed outline shows the floor it
 * needs, to draw a zone divider or ö.Walls along.
 */
export function SpaceCard({
  name,
  onBoundary,
  onWalls,
  onRotate,
  onRemove,
  onClose,
}: {
  name: string;
  onBoundary: () => void;
  onWalls: () => void;
  onRotate: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  return (
    <section
      aria-label={name}
      className="flex flex-col gap-3 rounded-xl bg-muted p-3 text-sm"
    >
      <div className="flex items-center gap-1">
        <h3 className="font-medium">{name}</h3>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Close"
          className="ml-auto"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <p className="text-muted-foreground">
        Drag it to move it, any time. The dashed outline is the floor it needs.
      </p>
      <div className="flex flex-col gap-1.5">
        <span className="font-medium">Make it a room</span>
        <p className="text-xs text-muted-foreground">
          Draw a zone divider or ö.Walls along the outline. Once it&rsquo;s a
          room, set its type and we can suggest furniture for it.
        </p>
        <div className="flex flex-wrap gap-1.5">
          <Button variant="outline" size="sm" onClick={onBoundary}>
            <SquareSplitHorizontal />
            Draw a zone divider
          </Button>
          <Button variant="outline" size="sm" onClick={onWalls}>
            <Columns3 />
            Draw ö.Walls
          </Button>
        </div>
      </div>
      <div className="flex gap-1.5">
        <Button variant="outline" size="sm" onClick={onRotate}>
          <RotateCw />
          Rotate
          <kbd className="text-xs text-muted-foreground">R</kbd>
        </Button>
        <Button variant="ghost" size="sm" onClick={onRemove}>
          <Trash2 />
          Remove
        </Button>
      </div>
    </section>
  );
}
