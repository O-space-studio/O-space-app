"use client";

import { DoorOpen, SquareDashed, Trash2, X } from "lucide-react";
import { Button } from "@/lib/ui/button";

/**
 * A placed set of furniture picked on the plan: it moves as one, and can be
 * made a space of its own, marked out or walled in with a door.
 */
export function SetCard({
  name,
  onOpen,
  onWalls,
  onRemove,
  onClose,
}: {
  name: string;
  onOpen: () => void;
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
        Drag it to move it, any time. Move single pieces in 3D.
      </p>
      <div className="flex flex-col gap-1.5">
        <span className="font-medium">Make it a space of its own</span>
        <div className="flex flex-wrap gap-1.5">
          <Button variant="outline" size="sm" onClick={onOpen}>
            <SquareDashed />
            Open space
          </Button>
          <Button variant="outline" size="sm" onClick={onWalls}>
            <DoorOpen />
            With walls + door
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Push it into a corner or against a wall first: only the open sides are
          marked.
        </p>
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
