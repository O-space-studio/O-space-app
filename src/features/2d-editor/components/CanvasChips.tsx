"use client";

import { Check, ChevronDown, Layers } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { GLASS } from "@/lib/ui/glass";
import { CollapsibleLegend } from "@/lib/ui/collapsible-legend";
import { Popover, PopoverContent, PopoverTrigger } from "@/lib/ui/popover";
import { Label } from "@/lib/ui/label";
import { Separator } from "@/lib/ui/separator";
import { Slider } from "@/lib/ui/slider";
import { Switch } from "@/lib/ui/switch";

const CHIP = `inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-xs whitespace-nowrap transition-colors ${GLASS} outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4`;

/** The legend card's look, shared with the 3D view's. */
export const LEGEND =
  "data-open:w-64 [&_h2]:font-sans [&_h2]:text-xs [&_h2]:font-normal";

/** One line of the key: a small drawing of the thing, then what it is. */
export function KeyRow({
  swatch,
  children,
}: {
  swatch: ReactNode;
  children: string;
}) {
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
function KeyLegend({ hasSpaces }: { hasSpaces: boolean }) {
  return (
    <ul className="flex flex-col gap-2 text-sm text-muted-foreground">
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
          <path
            d="M1 7h28"
            strokeWidth="2"
            strokeDasharray="5 3"
            strokeLinecap="round"
            className="stroke-violet-500"
          />
        }
      >
        Zone divider (not built)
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
          <path
            d="M1 3.5v7M18 3.5v7M29 3.5v7M1 6h28M1 8h28"
            strokeWidth="1"
            fill="none"
            className="stroke-ring"
          />
        }
      >
        Glass panel (ö.Wall)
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
      {hasSpaces && (
        <KeyRow
          swatch={
            <rect
              x="1"
              y="2"
              width="28"
              height="10"
              rx="1"
              fill="none"
              strokeWidth="1.5"
              strokeDasharray="4 3"
              className="stroke-primary"
            />
          }
        >
          Space outline (draw along it)
        </KeyRow>
      )}
    </ul>
  );
}

/**
 * What the lines on the plan mean, under the canvas switches. Open until the
 * user collapses it to the word "Legend".
 */
export function Legend({ hasSpaces }: { hasSpaces: boolean }) {
  // The title is styled like the "Floor plan image" switch above it.
  return (
    <CollapsibleLegend title="Legend" className={LEGEND}>
      <KeyLegend hasSpaces={hasSpaces} />
    </CollapsibleLegend>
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
  showWalls,
  onShowWalls,
  wallOpacity,
  onWallOpacity,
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
  showWalls: boolean;
  onShowWalls: (on: boolean) => void;
  /** How strongly the walls and openings show, from 0.05 to 1. */
  wallOpacity: number;
  onWallOpacity: (opacity: number) => void;
}) {
  const lengthsOn = showLengths && canShowLengths;
  return (
    <div className="pointer-events-none flex flex-wrap items-start justify-end gap-2 *:pointer-events-auto">
      <button
        type="button"
        aria-pressed={lengthsOn}
        disabled={!canShowLengths}
        title={canShowLengths ? undefined : "Set the scale to see lengths"}
        onClick={() => onShowLengths(!lengthsOn)}
        className={cn(
          CHIP,
          "aria-pressed:bg-secondary aria-pressed:text-secondary-foreground",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "flex size-3.5 items-center justify-center rounded-sm border",
            lengthsOn && "border-primary bg-primary text-primary-foreground",
          )}
        >
          {lengthsOn && <Check strokeWidth={3} className="size-2.5!" />}
        </span>
        Show wall lengths
      </button>

      <Popover>
        <PopoverTrigger className={cn(CHIP, "group data-popup-open:bg-muted")}>
          <Layers />
          Layers
          <ChevronDown className="transition-transform group-data-popup-open:rotate-180" />
        </PopoverTrigger>
        <PopoverContent align="end" className="flex w-64 flex-col gap-4">
          {hasUnderlay && (
            <>
              <LayerControls
                name="Floor plan image"
                id="underlay"
                showLabel="Show it"
                show={showUnderlay}
                onShow={onShowUnderlay}
                opacity={opacity}
                onOpacity={onOpacity}
              />
              <Separator />
            </>
          )}
          <LayerControls
            name="Walls"
            id="walls"
            showLabel="Show them"
            show={showWalls}
            onShow={onShowWalls}
            opacity={wallOpacity}
            onOpacity={onWallOpacity}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

/** One layer in the Layers popover: a switch to show it and its opacity. */
function LayerControls({
  name,
  id,
  showLabel,
  show,
  onShow,
  opacity,
  onOpacity,
}: {
  name: string;
  id: string;
  showLabel: string;
  show: boolean;
  onShow: (on: boolean) => void;
  /** From 0.05 to 1. */
  opacity: number;
  onOpacity: (opacity: number) => void;
}) {
  return (
    <section className="flex flex-col gap-4" aria-label={name}>
      <h4 className="font-sans text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {name}
      </h4>
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={`${id}-switch`}>{showLabel}</Label>
        <Switch id={`${id}-switch`} checked={show} onCheckedChange={onShow} />
      </div>
      <div className="flex flex-col gap-2.5">
        <Label htmlFor={`${id}-opacity`}>Opacity</Label>
        <Slider
          id={`${id}-opacity`}
          min={0.05}
          max={1}
          step={0.05}
          value={[opacity]}
          disabled={!show}
          onValueChange={(v) => onOpacity(typeof v === "number" ? v : v[0])}
        />
      </div>
    </section>
  );
}
