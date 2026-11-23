"use client";

import { Check, ChevronDown, Image as ImageIcon, Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "cn";
import { Popover, PopoverContent, PopoverTrigger } from "@/lib/ui/popover";
import { Label } from "@/lib/ui/label";
import { Slider } from "@/lib/ui/slider";
import { Switch } from "@/lib/ui/switch";

const CHIP =
  "inline-flex h-9 shrink-0 items-center gap-2 rounded-full border bg-card px-3.5 text-xs whitespace-nowrap shadow-xs transition-colors outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4";

/** One line of the key: a small drawing of the thing, then what it is. */
function KeyRow({ swatch, children }: { swatch: ReactNode; children: string }) {
  return (
    <li className="flex items-center gap-3">
      <svg
        viewBox="0 0 30 14"
        className="h-3.5 w-7.5 shrink-0 overflow-visible"
        aria-hidden="true"
      >
        {swatch}
      </svg>
      {children}
    </li>
  );
}

/** What the lines on the plan mean. */
function KeyLegend() {
  return (
    <ul className="flex flex-col gap-3 text-xs text-muted-foreground">
      <KeyRow
        swatch={
          <rect y="4" width="30" height="6" className="fill-foreground" />
        }
      >
        Structural wall (from your plan)
      </KeyRow>
      <KeyRow
        swatch={
          <rect
            x="0.75"
            y="4"
            width="28.5"
            height="6"
            strokeWidth="1.5"
            className="fill-background stroke-foreground"
          />
        }
      >
        Non-structural wall (from your plan)
      </KeyRow>
      <KeyRow
        swatch={
          <>
            <rect
              x="0.75"
              y="3.5"
              width="28.5"
              height="7"
              strokeWidth="1.5"
              className="fill-accent stroke-ring"
            />
            <path d="M15 3.5v7" strokeWidth="1" className="stroke-ring" />
          </>
        }
      >
        Partition wall (ö.Wall)
      </KeyRow>
      <KeyRow
        swatch={
          <rect
            x="0.75"
            y="3.5"
            width="28.5"
            height="7"
            strokeWidth="1.5"
            className="fill-secondary/60 stroke-primary"
          />
        }
      >
        Selected
      </KeyRow>
      <KeyRow
        swatch={
          <path
            d="M1 4v6M29 4v6M1 6h28M1 8h28"
            strokeWidth="1"
            fill="none"
            className="stroke-foreground"
          />
        }
      >
        Window
      </KeyRow>
      <KeyRow
        swatch={
          <>
            <path d="M2 14V1" strokeWidth="1.5" className="stroke-foreground" />
            <path
              d="M2 1a13 13 0 0 1 13 13"
              fill="none"
              strokeWidth="1"
              strokeDasharray="2 2"
              className="stroke-muted-foreground"
            />
          </>
        }
      >
        Door
      </KeyRow>
      <KeyRow
        swatch={
          <rect
            x="0.75"
            y="1"
            width="28.5"
            height="12"
            rx="3"
            strokeWidth="1.5"
            strokeDasharray="3 2"
            className="fill-ring/15 stroke-ring"
          />
        }
      >
        Door slot (an ö.Wall door fits)
      </KeyRow>
    </ul>
  );
}

/** What the lines on the plan mean, always open under the canvas switches. */
export function Legend() {
  return (
    <section
      aria-label="Legend"
      className="w-56 rounded-xl border bg-card p-3 shadow-xs"
    >
      <h2 className="mb-2.5 text-xs font-medium">Legend</h2>
      <KeyLegend />
    </section>
  );
}

/** The switches along the top right of the canvas. */
export function CanvasChips({
  showLengths,
  canShowLengths,
  onShowLengths,
  hasUnderlay,
  showUnderlay,
  onShowUnderlay,
  opacity,
  onOpacity,
}: {
  showLengths: boolean;
  canShowLengths: boolean;
  onShowLengths: (on: boolean) => void;
  hasUnderlay: boolean;
  showUnderlay: boolean;
  onShowUnderlay: (on: boolean) => void;
  /** How strongly the floor plan image shows, from 0.05 to 1. */
  opacity: number;
  onOpacity: (opacity: number) => void;
}) {
  const lengthsOn = showLengths && canShowLengths;
  return (
    <div className="flex flex-wrap items-start justify-end gap-2">
      {/* Placeholder: the backend team wires this up to suggest partitions and doors. */}
      <button
        type="button"
        className={CHIP}
        title="Suggest where partition walls and doors could go"
      >
        <Sparkles />
        Suggest layout
      </button>

      <button
        type="button"
        aria-pressed={lengthsOn}
        disabled={!canShowLengths}
        title={canShowLengths ? undefined : "Set the scale to see lengths"}
        onClick={() => onShowLengths(!lengthsOn)}
        className={cn(CHIP, "aria-pressed:bg-accent")}
      >
        <span
          aria-hidden="true"
          className={cn(
            "flex size-3.5 items-center justify-center rounded-sm border",
            lengthsOn && "border-ring bg-ring text-background",
          )}
        >
          {lengthsOn && <Check strokeWidth={3} className="size-2.5!" />}
        </span>
        Show wall lengths
      </button>

      {hasUnderlay && (
        <Popover>
          <PopoverTrigger className={cn(CHIP, "data-popup-open:bg-accent")}>
            <ImageIcon />
            Floor plan image
            <ChevronDown />
          </PopoverTrigger>
          <PopoverContent align="end" className="flex w-64 flex-col gap-4">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="underlay-switch">Show it</Label>
              <Switch
                id="underlay-switch"
                checked={showUnderlay}
                onCheckedChange={onShowUnderlay}
              />
            </div>
            <div className="flex flex-col gap-2.5">
              <Label htmlFor="underlay-opacity">Opacity</Label>
              <Slider
                id="underlay-opacity"
                min={0.05}
                max={1}
                step={0.05}
                value={[opacity]}
                disabled={!showUnderlay}
                onValueChange={(v) =>
                  onOpacity(typeof v === "number" ? v : v[0])
                }
              />
            </div>
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
