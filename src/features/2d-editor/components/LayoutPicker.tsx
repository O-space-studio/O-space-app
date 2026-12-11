"use client";

import { BedDouble, Laptop, RotateCw, Sofa, SquareDashed } from "lucide-react";
import type { CSSProperties } from "react";
import { Button } from "@/lib/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import { cn } from "@/lib/utils";
import {
  AREAS,
  AREA_SIZES,
  GROUPS,
  LAYOUTS,
  SIZES,
  outlineOf,
  sizable,
  slotsFor,
  type LayoutGroup,
  type LayoutSize,
  type Slot,
} from "../layoutTemplates";
import { FURNITURE_ICON } from "./icons";

const GROUP_ICON = {
  work: Laptop,
  sleep: BedDouble,
  relax: Sofa,
} satisfies Record<LayoutGroup, unknown>;

/** A layout being placed, as the panel shows it. */
export interface DraftState {
  id: string;
  following: boolean;
  /** Some piece crosses a wall, so it can't go there. */
  blocked: boolean;
}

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

/**
 * Ready-made layouts to drop on the plan, by what they're for, and the
 * controls for the one being placed.
 */
export function LayoutPicker({
  draft,
  size,
  onSize,
  onPick,
  onTurn,
  onPlace,
  onCancel,
}: {
  draft: DraftState | null;
  size: LayoutSize;
  onSize: (size: LayoutSize) => void;
  onPick: (id: string) => void;
  onTurn: () => void;
  onPlace: () => void;
  onCancel: () => void;
}) {
  return (
    <section className="flex flex-col gap-3" aria-label="Add a space">
      <div>
        <h3 className="text-h4">Add a space</h3>
        <p className="text-sm text-muted-foreground">
          Pick a layout, then click the plan to drop it.
        </p>
      </div>

      <div className="flex items-center gap-2 text-sm">
        <span className="text-muted-foreground">Size</span>
        <ToggleGroup
          value={[size]}
          onValueChange={(v) => v[0] && onSize(v[0] as LayoutSize)}
          aria-label="Layout size"
        >
          {SIZES.map((s) => (
            <ToggleGroupItem key={s} value={s} size="sm" className="w-9">
              {s}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      {draft && (
        <div className="flex flex-col gap-3 rounded-xl bg-muted p-3">
          <p className="text-sm">
            {draft.following
              ? "Click the plan to drop it."
              : draft.blocked
                ? "It runs into a wall. Drag it clear."
                : "Drag it to move it."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={onTurn}>
              <RotateCw />
              Turn
              <kbd className="text-xs text-muted-foreground">R</kbd>
            </Button>
            <Button
              size="sm"
              disabled={draft.following || draft.blocked}
              onClick={onPlace}
            >
              Place
            </Button>
            <Button variant="ghost" size="sm" onClick={onCancel}>
              Cancel
            </Button>
          </div>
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
                const slots = slotsFor(l, sizable(l) ? size : "M");
                return (
                  <button
                    key={l.id}
                    type="button"
                    aria-pressed={draft?.id === l.id}
                    onClick={() => onPick(l.id)}
                    className={cn(
                      "flex flex-col gap-1 rounded-xl border border-transparent bg-card p-2 text-left text-xs outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50",
                      draft?.id === l.id && "border-primary bg-muted",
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
          A box that becomes its own named space. Add furniture in 3D.
        </p>
        <div className="grid grid-cols-2 gap-2">
          {AREAS.map((name, i) => {
            const id = `area:${i}`;
            const [w, d] = AREA_SIZES[size];
            return (
              <button
                key={id}
                type="button"
                aria-pressed={draft?.id === id}
                onClick={() => onPick(id)}
                className={cn(
                  "flex flex-col gap-1 rounded-xl border border-transparent bg-card p-2 text-left text-xs outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50",
                  draft?.id === id && "border-primary bg-muted",
                )}
              >
                <div
                  className="flex h-16 items-center justify-center"
                  aria-hidden="true"
                >
                  <span
                    className="aspect-(--ratio) h-full rounded-sm border-2 border-dashed border-primary/50 bg-secondary/30"
                    style={{ "--ratio": `${w} / ${d}` } as CSSProperties}
                  />
                </div>
                <span className="font-medium">{name}</span>
                <span className="text-muted-foreground">
                  {w} × {d} m
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
