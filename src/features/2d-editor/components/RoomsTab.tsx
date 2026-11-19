"use client";

import { X } from "lucide-react";
import { Button } from "@/lib/ui/button";
import { cn } from "@/lib/utils";
import type { Rooms } from "../rooms";
import type { RoomChange, RoomInfo } from "../roomTypes";
import { RoomFields } from "./RoomFields";

/**
 * Rooms: name them and say what they're for, and draw boundaries where the
 * plan runs two rooms together. The same names and boundaries as Check &
 * improve; they're shared, so a change here shows there too.
 */
export function RoomsTab({
  found,
  infoOf,
  room,
  onRoom,
  onChange,
  onReset,
  dividers,
  drawing,
  onDraw,
  onRemoveDivider,
}: {
  /** The rooms, already named. */
  found: Rooms | null;
  /** Each room's name and type, as Check & improve sees it. */
  infoOf: (RoomInfo | null)[];
  /** The room opened up, or null. */
  room: number | null;
  onRoom: (room: number | null) => void;
  onChange: (room: number, change: RoomChange) => void;
  onReset: (room: number) => void;
  dividers: number;
  /** Drawing a boundary: whether its first point is down yet. */
  drawing: { started: boolean } | null;
  onDraw: () => void;
  onRemoveDivider: (i: number) => void;
}) {
  return (
    <>
      <h3 className="mb-2.5 text-[17px] font-semibold">Rooms</h3>
      <div className="min-h-0 flex-1 overflow-y-auto pr-2">
        {!found && (
          <p className="text-[13px] text-muted-foreground">
            No rooms yet. Rooms appear once walls close a space.
          </p>
        )}
        <ul className="flex flex-col gap-1.5">
          {found?.rooms.map((r, i) => {
            const info = infoOf[i];
            const open = room === i;
            return (
              <li key={i} className="rounded-xl border bg-card">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => onRoom(open ? null : i)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-xl px-3.5 py-2.5 text-left",
                    open && "bg-muted",
                  )}
                >
                  <span className="font-medium">{r.name}</span>
                  <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                    {r.areaM2.toFixed(1)} m²
                  </span>
                </button>
                {open && info && (
                  <div className="flex flex-col gap-2 border-t px-3.5 py-3 text-sm">
                    <RoomFields
                      info={info}
                      onChange={(change) => onChange(i, change)}
                    />
                    {info.tagged && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="self-start"
                        onClick={() => onReset(i)}
                      >
                        Reset room
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>

        <section
          className="mt-4 flex flex-col gap-2 border-t pt-4 pb-2"
          aria-label="Missing a room"
        >
          <h4 className="font-sans text-sm font-semibold">Missing a room?</h4>
          <p className="text-[13px] text-muted-foreground">
            {drawing
              ? drawing.started
                ? "Now click on the floor where the boundary ends."
                : "Click on the floor where the boundary starts."
              : "If two spaces show as one (like a bedroom open to the living room), draw a line across the opening. It only marks the room; it isn’t a wall."}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant={drawing ? "secondary" : "outline"}
              aria-pressed={!!drawing}
              onClick={onDraw}
            >
              {drawing ? "Cancel" : "Draw a room boundary"}
            </Button>
            {Array.from({ length: dividers }, (_, i) => (
              <Button
                key={i}
                size="sm"
                variant="ghost"
                aria-label={`Remove boundary ${i + 1}`}
                onClick={() => onRemoveDivider(i)}
              >
                Boundary {i + 1} <X />
              </Button>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
