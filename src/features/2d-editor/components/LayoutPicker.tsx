"use client";

import { RotateCw } from "lucide-react";
import { Button } from "@/lib/ui/button";
import { Label } from "@/lib/ui/label";
import { Switch } from "@/lib/ui/switch";
import { cn } from "@/lib/utils";
import { FURNITURE } from "../furniture3d";
import { LAYOUTS, USES, type LayoutTemplate } from "../layoutTemplates";

/** A layout being placed, as the panel shows it. */
export interface DraftState {
  id: string;
  following: boolean;
  screen: boolean;
  /** Some piece crosses a wall, so it can't go there. */
  blocked: boolean;
}

/** A layout from above: its pieces as boxes. */
function Thumb({ layout }: { layout: LayoutTemplate }) {
  return (
    <svg
      viewBox={`-0.1 -0.1 ${layout.w + 0.2} ${layout.d + 0.2}`}
      className="h-12 w-full"
      aria-hidden="true"
    >
      {layout.slots.map((s, i) => (
        <rect
          key={i}
          x={s.left}
          y={s.back}
          width={FURNITURE[s.type].w}
          height={FURNITURE[s.type].d}
          rx={0.05}
          strokeWidth={0.03}
          className={
            s.type === "rug"
              ? "fill-muted stroke-border"
              : "fill-secondary stroke-primary/60"
          }
        />
      ))}
    </svg>
  );
}

/**
 * Ready-made layouts to drop on the plan, by what they're for, and the
 * controls for the one being placed.
 */
export function LayoutPicker({
  draft,
  onPick,
  onTurn,
  onScreen,
  onPlace,
  onCancel,
}: {
  draft: DraftState | null;
  onPick: (id: string) => void;
  onTurn: () => void;
  onScreen: (on: boolean) => void;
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

      {draft && (
        <div className="flex flex-col gap-3 rounded-xl bg-muted p-3">
          <p className="text-sm">
            {draft.following
              ? "Click the plan to drop it."
              : draft.blocked
                ? "It runs into a wall. Drag it clear."
                : "Drag it to move it."}
          </p>
          <div className="flex items-center gap-2">
            <Switch
              id="layout-screen"
              size="sm"
              checked={draft.screen}
              onCheckedChange={onScreen}
            />
            <Label htmlFor="layout-screen" className="font-normal">
              Add a screen in front
            </Label>
          </div>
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

      {USES.map((use) => (
        <div key={use.id} className="flex flex-col gap-1.5">
          <h4 className="text-xs font-medium text-muted-foreground">
            {use.name}
          </h4>
          <div className="grid grid-cols-2 gap-2">
            {LAYOUTS.filter((l) => l.use === use.id).map((l) => (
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
                <Thumb layout={l} />
                <span className="font-medium">{l.name}</span>
                <span className="text-muted-foreground">
                  {l.w.toFixed(1)} × {l.d.toFixed(1)} m
                </span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
