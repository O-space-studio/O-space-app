"use client";

import { useEffect, useRef, type Dispatch } from "react";
import { FLOORS } from "@/lib/looks";
import type { Floor } from "@/lib/schema";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import { cn } from "@/lib/utils";
import type { Action } from "../state";
import type { Doc } from "../types";
import { DEFAULT_FLOOR, WHITE_PAINT } from "../walls3d";

/** The quiz's floors, as the editor stores them. */
const FLOOR_PRESETS = Object.entries(FLOORS)
  .filter(([id]) => id !== "none")
  .map(([id, f]) => ({
    id,
    name: f.name,
    floor: {
      color: f.front.toLowerCase(),
      pattern: f.lines ?? "plain",
    } satisfies Floor,
  }));

const PAINTS = [
  { name: "Warm white", color: WHITE_PAINT },
  { name: "Pure white", color: "#ffffff" },
  { name: "Cream", color: "#ece6da" },
  { name: "Cool white", color: "#e4e5e2" },
];

/**
 * A colour picker that reports once, when the picker closes: React's onChange
 * fires on every step of a drag, which would flood the undo history.
 */
function ColourInput({
  value,
  label,
  onPick,
}: {
  value: string;
  label: string;
  onPick: (color: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const latest = useRef(onPick);
  useEffect(() => {
    latest.current = onPick;
  });
  useEffect(() => {
    const el = ref.current!;
    const changed = () => latest.current(el.value.toLowerCase());
    el.addEventListener("change", changed);
    return () => el.removeEventListener("change", changed);
  }, []);
  return (
    <input
      ref={ref}
      type="color"
      defaultValue={value}
      aria-label={label}
      title={label}
      className="h-8 w-10 cursor-pointer rounded-md border bg-transparent p-0.5"
    />
  );
}

function Swatch({
  name,
  color,
  on,
  onClick,
}: {
  name: string;
  color: string;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={name}
      aria-label={name}
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "size-8 rounded-md ring-1 ring-foreground/15 outline-none hover:ring-2 hover:ring-foreground/40 focus-visible:ring-2 focus-visible:ring-ring",
        on && "ring-2 ring-primary",
      )}
      style={{ backgroundColor: color }}
    />
  );
}

/** The floor and the wall paint, for the whole plan. */
export function RoomCard({
  doc,
  dispatch,
}: {
  doc: Doc;
  dispatch: Dispatch<Action>;
}) {
  const floor = doc.floor ?? DEFAULT_FLOOR;
  const paint = doc.wallPaint ?? WHITE_PAINT;
  const setFloor = (f: Floor) => dispatch({ type: "set-floor", floor: f });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Room</CardTitle>
        <CardDescription>
          The floor and the paint on bare walls.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-medium text-muted-foreground">Floor</p>
          <div className="flex flex-wrap items-center gap-1.5">
            {FLOOR_PRESETS.map((p) => (
              <Swatch
                key={p.id}
                name={p.name}
                color={p.floor.color}
                on={
                  floor.color === p.floor.color &&
                  floor.pattern === p.floor.pattern
                }
                onClick={() => setFloor(p.floor)}
              />
            ))}
            <ColourInput
              key={floor.color}
              value={floor.color}
              label="Floor colour"
              // Keeps the boards or tiles; only the colour changes.
              onPick={(color) => setFloor({ ...floor, color })}
            />
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-medium text-muted-foreground">
            Wall paint
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {PAINTS.map((p) => (
              <Swatch
                key={p.color}
                name={p.name}
                color={p.color}
                on={paint === p.color}
                onClick={() =>
                  dispatch({ type: "set-wall-paint", color: p.color })
                }
              />
            ))}
            <ColourInput
              key={paint}
              value={paint}
              label="Wall paint colour"
              onPick={(color) => dispatch({ type: "set-wall-paint", color })}
            />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
