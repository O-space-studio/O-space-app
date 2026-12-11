"use client";

import { Columns3, SquareSplitHorizontal, Trash2, X } from "lucide-react";
import { Button } from "@/lib/ui/button";

/**
 * A placed set of furniture picked on the plan: it moves as one, and its
 * dashed outline shows the floor it needs, to draw a zone divider or walls
 * along.
 */
export function SetCard({
  name,
  onBoundary,
  onWalls,
  onRemove,
  onClose,
}: {
  name: string;
  onBoundary: () => void;
  onWalls: () => void;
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
        Drag it to move it, any time. Move single pieces in 3D. The dashed
        outline is the floor it needs, with room in front to use it.
      </p>
      <div className="flex flex-col gap-1.5">
        <span className="font-medium">Make it a space of its own</span>
        <p className="text-xs text-muted-foreground">
          Draw a zone divider or ö.Walls along the outline.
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
      <Button
        variant="ghost"
        size="sm"
        className="self-start"
        onClick={onRemove}
      >
        <Trash2 />
        Remove
      </Button>
    </section>
  );
}
