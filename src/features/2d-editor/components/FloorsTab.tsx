"use client";

import type { Dispatch } from "react";
import type { Floor } from "@/lib/schema";
import { cn } from "@/lib/utils";
import { roomFloors, roomSeed, type Rooms } from "../rooms";
import type { RoomDivider } from "../roomTypes";
import type { Action } from "../state";
import type { Doc } from "../types";
import { ColourInput, FLOOR_PRESETS } from "./pickers";

export type FloorRoom = number | "all";

/** Floors: one for every room, or one room at a time. Not priced yet. */
export function FloorsTab({
  doc,
  found,
  dividers,
  room,
  onRoom,
  dispatch,
}: {
  doc: Doc;
  found: Rooms | null;
  /** The user's room boundaries, so a floor goes in the right half. */
  dividers: RoomDivider[];
  room: FloorRoom;
  onRoom: (room: FloorRoom) => void;
  dispatch: Dispatch<Action>;
}) {
  const floors = found ? roomFloors(doc, found) : [];
  const shown = room === "all" ? floors : [floors[room]];
  const same = (a: Floor, b: Floor) =>
    a.color === b.color && a.pattern === b.pattern;
  const on = (f: Floor) =>
    shown.length > 0 && shown.every((x) => x && same(x, f));
  const set = (floor: Floor) => {
    if (room === "all" || !found)
      return dispatch({ type: "set-all-floors", floor });
    const point = roomSeed(doc, found, room);
    if (point) dispatch({ type: "set-room-floor", point, floor, dividers });
  };
  const own =
    room !== "all" &&
    found &&
    (doc.roomFloors ?? []).some((rf) => {
      const seed = roomSeed(doc, found, room);
      return seed && floors[room] === rf.floor;
    });

  return (
    <>
      <p className="mb-3 text-sm text-muted-foreground">
        {room === "all" ? "Every room" : "This room only"}. Not priced yet.
      </p>
      <div className="mb-4 flex flex-wrap gap-1.5">
        {[
          { key: "all" as const, label: "All rooms", color: null },
          ...(found?.rooms.map((r, i) => ({
            key: i,
            label: r.name,
            color: floors[i]?.color ?? null,
          })) ?? []),
        ].map(({ key, label, color }) => (
          <button
            key={key}
            type="button"
            aria-pressed={room === key}
            onClick={() => onRoom(key)}
            className={cn(
              "flex items-center gap-1.5 rounded-full border border-transparent bg-muted/50 px-3 py-1.5 text-sm hover:bg-muted",
              room === key && "border-primary bg-muted",
            )}
          >
            {color && (
              <u
                className="block size-2.5 rounded-full border border-foreground/20"
                style={{ backgroundColor: color }}
              />
            )}
            {label}
          </button>
        ))}
      </div>
      <div>
        <div className="grid grid-cols-2 gap-2.5">
          {FLOOR_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={on(p.floor)}
              onClick={() => set(p.floor)}
              className={cn(
                "relative flex flex-col overflow-hidden rounded-xl border border-transparent bg-muted/50 pb-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                on(p.floor)
                  ? "border-primary ring-1 ring-primary"
                  : "hover:bg-muted",
              )}
            >
              <span
                className="m-1.5 mb-2 block h-[74px] rounded-lg ring-1 ring-foreground/5"
                style={{ backgroundColor: p.floor.color }}
              />
              <b className="px-2.5 text-sm font-medium">{p.name}</b>
              {on(p.floor) && (
                <span className="absolute top-2.5 right-2.5 flex size-5 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground">
                  ✓
                </span>
              )}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
          <ColourInput
            key={`${room}-${shown[0]?.color}`}
            value={shown[0]?.color ?? "#d9d2c6"}
            label="Floor colour"
            // Keeps the boards or tiles; only the colour changes.
            onPick={(color) =>
              set({ ...(shown[0] ?? { pattern: "plain" }), color })
            }
          />
          <button
            type="button"
            className="ml-auto underline disabled:no-underline disabled:opacity-50"
            disabled={!own}
            onClick={() => {
              const point = found && roomSeed(doc, found, room as number);
              if (point)
                dispatch({
                  type: "set-room-floor",
                  point,
                  floor: null,
                  dividers,
                });
            }}
          >
            Use the plan&apos;s floor
          </button>
        </div>
      </div>
    </>
  );
}
