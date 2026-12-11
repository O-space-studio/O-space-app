"use client";

import { BedDouble, Laptop, RotateCw, Sofa, SquareDashed } from "lucide-react";
import type { CSSProperties } from "react";
import { Button } from "@/lib/ui/button";
import { cn } from "@/lib/utils";
import {
  AREA_ID,
  AREA_SIDE,
  GROUPS,
  LAYOUTS,
  fits,
  slotsFor,
  spaceSize,
  type LayoutGroup,
  type LayoutTemplate,
} from "../layoutTemplates";
import { FURNITURE_ICON } from "./icons";

const GROUP_ICON = {
  work: Laptop,
  sleep: BedDouble,
  relax: Sofa,
} satisfies Record<LayoutGroup, unknown>;

const CARD =
  "flex flex-col gap-1 rounded-xl border border-transparent bg-card p-2 text-left text-xs outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50";

/** A space from above: a dashed box in its shape, with what it fits as icons. */
function Thumb({
  w,
  d,
  layout,
}: {
  w: number;
  d: number;
  layout?: LayoutTemplate;
}) {
  const pc = (v: number, of: number) => `${(v / of) * 100}%`;
  return (
    <div className="flex h-16 items-center justify-center" aria-hidden="true">
      <span
        className={cn(
          "relative aspect-(--ratio) max-h-full max-w-full rounded-sm border-2 border-dashed border-primary/50 bg-secondary/30",
          // Wide spaces fill the width, deep ones the height.
          w / d > 2.5 ? "w-full" : "h-full",
        )}
        style={{ "--ratio": `${w} / ${d}` } as CSSProperties}
      >
        {layout &&
          slotsFor(layout).map((s, i) => {
            const Icon = FURNITURE_ICON[s.type];
            return (
              <span
                key={i}
                className={cn(
                  "absolute top-(--top) left-(--left) flex h-(--h) w-(--w) items-center justify-center rounded-sm border",
                  s.type === "rug"
                    ? "border-border bg-muted"
                    : "border-muted-foreground/40 bg-muted/80 text-muted-foreground",
                )}
                style={
                  {
                    "--left": pc(s.left, w),
                    "--top": pc(s.back, d),
                    "--w": pc(s.w, w),
                    "--h": pc(s.d, d),
                  } as CSSProperties
                }
              >
                {s.type !== "rug" && <Icon className="size-3.5 shrink-0" />}
              </span>
            );
          })}
      </span>
    </div>
  );
}

/**
 * Spaces to drop on the plan, by what they're for: each an outline to draw
 * a zone divider or walls along. `picked` is the one following the cursor.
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
          Pick one, then click the plan to drop it. Draw a zone divider or walls
          along it to make it a room.
        </p>
      </div>

      {picked && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-muted p-3 text-sm">
          <span>Click the plan to put it there. Esc cancels.</span>
          <Button variant="outline" size="sm" onClick={onTurn}>
            <RotateCw />
            Rotate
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
                const { w, d } = spaceSize(l.id);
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
                    <Thumb w={w} d={d} layout={l} />
                    <span className="font-medium">{l.name}</span>
                    <span className="text-muted-foreground">
                      {w.toFixed(1)} × {d.toFixed(1)} m
                    </span>
                    <span className="text-muted-foreground">
                      Suggests {fits(l)}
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
          A space of its own, like an exercise space or a play corner.
        </p>
        <button
          type="button"
          aria-pressed={picked === AREA_ID}
          onClick={() => onPick(AREA_ID)}
          className={cn(
            CARD,
            "w-[calc(50%-0.25rem)]",
            picked === AREA_ID && "border-primary bg-muted",
          )}
        >
          <Thumb w={AREA_SIDE} d={AREA_SIDE} />
          <span className="font-medium">New space</span>
          <span className="text-muted-foreground">
            {AREA_SIDE} × {AREA_SIDE} m
          </span>
        </button>
      </div>
    </section>
  );
}
