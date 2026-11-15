"use client";

import type { Dispatch } from "react";
import { Button } from "@/lib/ui/button";
import { cn } from "@/lib/utils";
import { FURNITURE, FURNITURE_COLOURS, FURNITURE_TYPES } from "../furniture";
import { roomAtPoint, type Rooms } from "../rooms";
import { newFurnitureId, type Action } from "../state";
import type { Doc, Picked } from "../types";
import { fromFloor } from "../walls3d";
import { Swatch } from "./pickers";

/**
 * Furniture. Add a piece to the room chosen on the map, drag it in the 3D
 * view, and change its colour here. Furniture is for visualising only and
 * isn't priced.
 */
export function FurnitureTab({
  doc,
  found,
  room,
  picked,
  onPick,
  dispatch,
}: {
  doc: Doc;
  found: Rooms | null;
  /** The room new pieces go in. */
  room: number;
  picked: Picked;
  onPick: (picked: Picked) => void;
  dispatch: Dispatch<Action>;
}) {
  const pieces = doc.furniture ?? [];
  const chosen =
    picked?.kind === "furniture"
      ? pieces.find((f) => f.id === picked.id)
      : undefined;
  const roomName = (x: number, y: number) => {
    const r = found ? roomAtPoint(doc, found, { x, y }) : -1;
    return r >= 0 ? found!.rooms[r].name : "Outside the rooms";
  };
  const add = (kind: (typeof FURNITURE_TYPES)[number]) => {
    const target = found?.rooms[Math.min(room, found.rooms.length - 1)];
    const at = target && fromFloor(doc, target.centre);
    if (!at) return;
    const id = newFurnitureId(doc);
    dispatch({ type: "add-furniture", id, kind, at });
    onPick({ kind: "furniture", id });
  };

  return (
    <>
      <h3 className="mb-2.5 text-[17px] font-semibold">Furniture</h3>
      <p className="mb-3 text-[13px] text-muted-foreground">
        {found
          ? `Tap a piece to add it to ${found.rooms[Math.min(room, found.rooms.length - 1)].name}. Drag it in the 3D view to move it.`
          : "Add walls that close a room first, then furniture can go in it."}{" "}
        Furniture is for visualising only and isn&apos;t priced.
      </p>
      <div className="min-h-0 flex-1 overflow-y-auto pr-2">
        <div className="grid grid-cols-2 gap-2">
          {FURNITURE_TYPES.map((kind) => (
            <button
              key={kind}
              type="button"
              disabled={!found}
              onClick={() => add(kind)}
              className="flex items-center justify-between gap-2 rounded-xl border bg-card px-3 py-2.5 text-left text-sm disabled:opacity-50"
            >
              <span>
                {FURNITURE[kind].name}
                <small className="block text-xs text-muted-foreground">
                  {FURNITURE[kind].w} × {FURNITURE[kind].d} m
                </small>
              </span>
              <span
                aria-hidden="true"
                className="size-5 rounded-full border"
                style={{ backgroundColor: FURNITURE[kind].color }}
              />
            </button>
          ))}
        </div>

        <p className="mt-4 mb-2 text-xs font-medium text-muted-foreground">
          In your home · {pieces.length}
        </p>
        {pieces.length === 0 && (
          <p className="text-[13px] text-muted-foreground">
            Nothing added yet.
          </p>
        )}
        {pieces.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={chosen?.id === f.id}
            onClick={() => onPick({ kind: "furniture", id: f.id })}
            className={cn(
              "mb-2 flex w-full items-center justify-between gap-2.5 rounded-xl border bg-card px-3.5 py-2.5 text-left",
              chosen?.id === f.id && "border-2 border-ring",
            )}
          >
            <span>
              {FURNITURE[f.type].name}
              <small className="block text-muted-foreground">
                {roomName(f.x, f.y)}
              </small>
            </span>
            <span
              aria-hidden="true"
              className="size-[22px] rounded-full border"
              style={{ backgroundColor: f.color }}
            />
          </button>
        ))}

        {chosen && (
          <div className="mt-3 border-t pt-3 pb-4">
            <p className="mb-2 text-[13px] text-muted-foreground">
              Colour · {FURNITURE[chosen.type].name}
            </p>
            <div className="mb-3 flex flex-wrap gap-1.5">
              {FURNITURE_COLOURS.map((c) => (
                <Swatch
                  key={c}
                  name={`Colour ${c}`}
                  color={c}
                  on={chosen.color === c}
                  size="size-[30px]"
                  onClick={() =>
                    dispatch({
                      type: "set-furniture",
                      id: chosen.id,
                      change: { color: c },
                    })
                  }
                />
              ))}
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  dispatch({
                    type: "set-furniture",
                    id: chosen.id,
                    change: { turnDeg: (chosen.turnDeg + 90) % 360 },
                  })
                }
              >
                Turn 90°
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  dispatch({ type: "delete-furniture", id: chosen.id });
                  onPick(null);
                }}
              >
                Remove
              </Button>
            </div>
          </div>
        )}
        {pieces.length > 1 && (
          <Button
            variant="ghost"
            size="sm"
            className="mb-4"
            onClick={() => {
              dispatch({ type: "clear-furniture" });
              onPick(null);
            }}
          >
            Clear all
          </Button>
        )}
      </div>
    </>
  );
}
