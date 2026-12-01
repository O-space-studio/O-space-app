"use client";

import { RotateCcw, RotateCw, Trash2 } from "lucide-react";
import { useRef, useState, type Dispatch } from "react";
import { Button } from "@/lib/ui/button";
import { Slider } from "@/lib/ui/slider";
import { cn } from "@/lib/utils";
import {
  FURNITURE,
  FURNITURE_COLOURS,
  FURNITURE_TYPES,
  placeSpot,
  turnSpot,
} from "../furniture3d";
import { roomAtPoint, type Rooms } from "../rooms";
import { newFurnitureId, type Action } from "../state";
import type { Doc, Picked } from "../types";
import { fromFloor } from "../walls3d";
import { FURNITURE_ICON } from "./icons";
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
  // The slider's drag, so it makes one undo step.
  const turning = useRef(false);
  const first = (v: number | readonly number[]) =>
    typeof v === "number" ? v : v[0];
  const turned = (deg: number) =>
    chosen ? (((chosen.turnDeg + deg) % 360) + 360) % 360 : 0;
  // Turning next to a wall nudges the piece off it, staying in its room.
  const sameRoom = (at: { x: number; y: number }) => {
    if (!found || !chosen) return true;
    const home = roomAtPoint(doc, found, chosen);
    return home < 0 || roomAtPoint(doc, found, at) === home;
  };
  const turnTo = (turnDeg: number) =>
    chosen ? turnSpot(doc, chosen, turnDeg, sameRoom) : null;
  const canTurn = (deg: number) => !!turnTo(turned(deg));
  const turnBy = (deg: number) => {
    const at = turnTo(turned(deg));
    if (!chosen || !at) return;
    dispatch({
      type: "set-furniture",
      id: chosen.id,
      change: { turnDeg: turned(deg), ...at },
    });
  };
  const [noRoom, setNoRoom] = useState<string | null>(null);
  const add = (kind: (typeof FURNITURE_TYPES)[number]) => {
    const index = found ? Math.min(room, found.rooms.length - 1) : -1;
    const target = found?.rooms[index];
    const centre = target && fromFloor(doc, target.centre);
    if (!found || !target || !centre) return;
    // Near the middle of the room, clear of the walls.
    const spot = placeSpot(
      doc,
      kind,
      centre,
      (at) => roomAtPoint(doc, found, at) === index,
    );
    if (!spot) {
      setNoRoom(
        `There's no room for a ${FURNITURE[kind].name.toLowerCase()} in ${target.name}.`,
      );
      return;
    }
    setNoRoom(null);
    const id = newFurnitureId(doc);
    dispatch({
      type: "add-furniture",
      id,
      kind,
      at: { x: spot.x, y: spot.y },
      turnDeg: spot.turnDeg,
    });
    onPick({ kind: "furniture", id });
  };

  return (
    <>
      <h3 className="mb-2.5 text-h4">Furniture</h3>
      <p className="mb-3 text-sm text-muted-foreground">
        {found
          ? `Tap a piece to add it to ${found.rooms[Math.min(room, found.rooms.length - 1)].name}. Drag it in the 3D view to move it, and use Rotate to turn it any angle (next to a wall, it moves off the wall to turn).`
          : "Add walls that close a room first, then furniture can go in it."}{" "}
        Furniture is for visualising only and isn&apos;t priced.
      </p>
      {noRoom && (
        <p role="status" className="mb-3 text-sm text-destructive">
          {noRoom}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto pr-2">
        <div className="grid grid-cols-2 gap-2">
          {FURNITURE_TYPES.map((kind) => {
            const Icon = FURNITURE_ICON[kind];
            return (
              <button
                key={kind}
                type="button"
                disabled={!found}
                onClick={() => add(kind)}
                className="flex items-center gap-2.5 rounded-xl border bg-card px-3 py-2.5 text-left text-sm disabled:opacity-50"
              >
                <Icon className="size-6 shrink-0" aria-hidden="true" />
                <span>
                  {FURNITURE[kind].name}
                  <small className="block text-sm text-muted-foreground">
                    {FURNITURE[kind].w} × {FURNITURE[kind].d} m
                  </small>
                </span>
              </button>
            );
          })}
        </div>

        <p className="mt-4 mb-2 text-sm font-medium text-muted-foreground">
          In your home · {pieces.length}
        </p>
        {pieces.length === 0 && (
          <p className="text-sm text-muted-foreground">Nothing added yet.</p>
        )}
        {pieces.map((f) => {
          const Icon = FURNITURE_ICON[f.type];
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={chosen?.id === f.id}
              onClick={() => onPick({ kind: "furniture", id: f.id })}
              className={cn(
                "mb-2 flex w-full items-center justify-between gap-2.5 rounded-xl border bg-card px-3.5 py-2.5 text-left",
                chosen?.id === f.id && "border-2 border-primary",
              )}
            >
              <span className="flex items-center gap-2.5">
                <Icon className="size-5 shrink-0" aria-hidden="true" />
                <span>
                  {FURNITURE[f.type].name}
                  <small className="block text-muted-foreground">
                    {roomName(f.x, f.y)}
                  </small>
                </span>
              </span>
              <span
                aria-hidden="true"
                className="size-[22px] rounded-full border"
                style={{ backgroundColor: f.color }}
              />
            </button>
          );
        })}

        {chosen && (
          <div className="mt-3 border-t pt-3 pb-4">
            <p className="mb-2 text-sm text-muted-foreground">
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
            <p className="mb-2 text-sm text-muted-foreground">
              Rotate · {chosen.turnDeg}°
            </p>
            <div className="mb-3 flex items-center gap-2">
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Turn 15° anticlockwise"
                disabled={!canTurn(-15)}
                onClick={() => turnBy(-15)}
              >
                <RotateCcw />
              </Button>
              <Slider
                aria-label="Rotate"
                min={0}
                max={355}
                step={5}
                value={[chosen.turnDeg]}
                onValueChange={(v) => {
                  // One undo step for the whole drag.
                  if (!turning.current) {
                    dispatch({ type: "checkpoint" });
                    turning.current = true;
                  }
                  const at = turnTo(first(v));
                  if (!at) return;
                  dispatch({
                    type: "set-furniture",
                    id: chosen.id,
                    change: { turnDeg: first(v), ...at },
                    live: true,
                  });
                }}
                onValueCommitted={() => {
                  turning.current = false;
                }}
              />
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Turn 15° clockwise"
                disabled={!canTurn(15)}
                onClick={() => turnBy(15)}
              >
                <RotateCw />
              </Button>
            </div>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={!canTurn(90)}
                title={canTurn(90) ? undefined : "It would hit a wall here"}
                onClick={() => turnBy(90)}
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
                <Trash2 /> Remove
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
