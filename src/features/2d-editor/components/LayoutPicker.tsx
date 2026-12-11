"use client";

import { BedDouble, Laptop, RotateCw, Sofa, SquareDashed } from "lucide-react";
import type { CSSProperties } from "react";
import { Button } from "@/lib/ui/button";
import { cn } from "@/lib/utils";
import {
  AREA_SIDE,
  GROUPS,
  LAYOUTS,
  outlineOf,
  slotsFor,
  type LayoutGroup,
  type Slot,
} from "../layoutTemplates";
import { FURNITURE_ICON } from "./icons";

const GROUP_ICON = {
  work: Laptop,
  sleep: BedDouble,
  relax: Sofa,
} satisfies Record<LayoutGroup, unknown>;

/** A layout from above: each piece a box with its icon. */
function Thumb({ slots }: { slots: Slot[] }) {
  const box = outlineOf(slots);
  const pc = (v: number, of: number) => `${(v / of) * 100}%`;
  return (
    <div className="flex h-16 items-center justify-center" aria-hidden="true">
      <div
        className={cn(
          "relative aspect-(--ratio) max-h-full max-w-full",
          // Wide layouts fill the width, deep ones the height.
          box.w / box.d > 2.5 ? "w-full" : "h-full",
        )}
        style={{ "--ratio": `${box.w} / ${box.d}` } as CSSProperties}
      >
        {slots.map((s, i) => {
          const Icon = FURNITURE_ICON[s.type];
          return (
            <span
              key={i}
              className={cn(
                "absolute top-(--top) left-(--left) flex h-(--h) w-(--w) items-center justify-center rounded-sm border",
                s.type === "rug"
                  ? "border-border bg-muted"
                  : "border-primary/40 bg-secondary/70 text-primary",
              )}
              style={
                {
                  "--left": pc(s.left, box.w),
                  "--top": pc(s.back, box.d),
                  "--w": pc(s.w, box.w),
                  "--h": pc(s.d, box.d),
                } as CSSProperties
              }
            >
              {s.type !== "rug" && <Icon className="size-3.5 shrink-0" />}
            </span>
          );
        })}
      </div>
    </div>
  );
}

const CARD =
  "flex flex-col gap-1 rounded-xl border border-transparent bg-card p-2 text-left text-xs outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50";

/**
 * Ready-made layouts to drop on the plan, by what they're for; `picked` is
 * the one following the cursor ("area" for a marked-out space).
 */
export function LayoutPicker({
  picked,
  onPick,
  onTurn,
}: {
  picked: string | null;
  onPick: (id: string) => void;
  onTurn: () => void;
}) {
  return (
    <section className="flex flex-col gap-3" aria-label="Add a space">
      <div>
        <h3 className="text-h4">Add a space</h3>
        <p className="text-sm text-muted-foreground">
          Pick a layout, then click the plan to drop it.
        </p>
      </div>

      {picked && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-muted p-3 text-sm">
          <span>Click the plan to put it there. Esc cancels.</span>
          <Button variant="outline" size="sm" onClick={onTurn}>
            <RotateCw />
            Turn
            <kbd className="text-xs text-muted-foreground">R</kbd>
          </Button>
        </div>
      )}

      {GROUPS.map((group) => {
        const GroupIcon = GROUP_ICON[group.id];
        return (
          <div key={group.id} className="flex flex-col gap-1.5">
            <h4 className="flex items-center gap-1.5 text-sm font-medium">
              <GroupIcon className="size-4 text-muted-foreground" />
              {group.name}
            </h4>
            <div className="grid grid-cols-2 gap-2">
              {LAYOUTS.filter((l) => l.group === group.id).map((l) => {
                const slots = slotsFor(l);
                return (
                  <button
                    key={l.id}
                    type="button"
                    aria-pressed={picked === l.id}
                    onClick={() => onPick(l.id)}
                    className={cn(
                      CARD,
                      picked === l.id && "border-primary bg-muted",
                    )}
                  >
                    <Thumb slots={slots} />
                    <span className="font-medium">{l.name}</span>
                    <span className="text-muted-foreground">
                      Needs {outlineOf(slots).w.toFixed(1)} m of wall
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}

      <div className="flex flex-col gap-1.5">
        <h4 className="flex items-center gap-1.5 text-sm font-medium">
          <SquareDashed className="size-4 text-muted-foreground" />
          Mark an area
        </h4>
        <p className="text-xs text-muted-foreground">
          A space of its own, like an exercise space or a play corner. Its edges
          are room boundaries you can change.
        </p>
        <button
          type="button"
          aria-pressed={picked === "area"}
          onClick={() => onPick("area")}
          className={cn(
            CARD,
            "w-[calc(50%-0.25rem)]",
            picked === "area" && "border-primary bg-muted",
          )}
        >
          <div
            className="flex h-16 items-center justify-center"
            aria-hidden="true"
          >
            <span className="aspect-square h-full rounded-sm border-2 border-dashed border-primary/50 bg-secondary/30" />
          </div>
          <span className="font-medium">New space</span>
          <span className="text-muted-foreground">
            {AREA_SIDE} × {AREA_SIDE} m
          </span>
        </button>
      </div>
    </section>
  );
}
