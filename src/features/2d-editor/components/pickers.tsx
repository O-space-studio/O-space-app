"use client";

import { Pipette } from "lucide-react";
import { useEffect, useRef } from "react";
import { FLOORS } from "@/lib/looks";
import type { Floor } from "@/lib/schema";
import { cn } from "@/lib/utils";
import { WHITE_PAINT } from "../walls3d";

/** The quiz's floors, as the editor stores them. */
export const FLOOR_PRESETS = Object.entries(FLOORS)
  .filter(([id]) => id !== "none")
  .map(([id, f]) => ({
    id,
    name: f.name,
    floor: {
      color: f.front.toLowerCase(),
      pattern: f.lines ?? "plain",
    } satisfies Floor,
  }));

export const PAINTS = [{ name: "Warm white", color: WHITE_PAINT }];

/**
 * A colour picker that reports once, when the picker closes: React's onChange
 * fires on every step of a drag, which would flood the undo history.
 */
export function ColourInput({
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
    <label
      title={label}
      className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground"
    >
      {/* The rainbow ring is fixed in both modes: it stands for "any colour". */}
      <span className="relative flex size-8 items-center justify-center rounded-full bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)] p-[3px] has-focus-visible:ring-2 has-focus-visible:ring-ring">
        <span className="flex size-full items-center justify-center rounded-full bg-card text-foreground">
          <Pipette className="size-3.5" aria-hidden="true" />
        </span>
        <input
          ref={ref}
          type="color"
          defaultValue={value}
          aria-label={label}
          className="absolute inset-0 size-full cursor-pointer opacity-0"
        />
      </span>
      Custom
    </label>
  );
}

/** A round colour chip. */
export function Swatch({
  name,
  color,
  on,
  onClick,
  size = "size-8",
}: {
  name: string;
  color: string;
  on: boolean;
  onClick: () => void;
  size?: string;
}) {
  return (
    <button
      type="button"
      title={name}
      aria-label={name}
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        size,
        "rounded-full ring-1 ring-foreground/15 outline-none hover:ring-2 hover:ring-foreground/40 focus-visible:ring-2 focus-visible:ring-ring",
        on && "ring-[3px] ring-primary ring-offset-2 ring-offset-card",
      )}
      style={{ backgroundColor: color }}
    />
  );
}
