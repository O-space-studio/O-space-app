"use client";

import { Button } from "@/lib/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import { cn } from "@/lib/utils";
import {
  KIND_LABEL,
  PURPOSE_LABEL,
  PURPOSES,
  SPACE_KINDS,
  SPACE_SIZES,
  fitsLine,
  spaceName,
  type Space,
} from "../../spaces";
import { Switch } from "@/lib/ui/switch";
import { useEffect, useRef } from "react";
import { Details } from "./Details";

/**
 * Describe a space to add, in the user's words: a room with a door, a nook
 * behind a screen or an open area; S, M or L, each with what it fits; and
 * what it's for. Then find the best spots, or point at one.
 */
export function SpaceCard({
  space,
  onSpace,
  others,
  onAdd,
  onRemove,
  hack,
  onHack,
  highlightHack = false,
  onFind,
  onPick,
  picking,
  busy,
}: {
  space: Space;
  onSpace: (change: Partial<Space>) => void;
  /** Spaces already added, to fit together with this one. */
  others: Space[];
  /** Keep this space and describe another. */
  onAdd: () => void;
  onRemove: (index: number) => void;
  /** Whether non-structural walls may be knocked down to make room. */
  hack: boolean;
  onHack: (on: boolean) => void;
  /** Point out the knock-down switch, and scroll to it. */
  highlightHack?: boolean;
  /** Look for spots everywhere it could go. */
  onFind: () => void;
  /** Let the user click roughly where on the plan. */
  onPick: () => void;
  picking: boolean;
  busy: boolean;
}) {
  const knockRow = useRef<HTMLLabelElement>(null);
  useEffect(() => {
    if (highlightHack) knockRow.current?.scrollIntoView({ block: "center" });
  }, [highlightHack]);
  return (
    <div className="flex flex-col gap-2.5">
      {others.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-sm text-muted-foreground">
            Fitting together with
          </span>
          <ul className="flex flex-wrap gap-1">
            {others.map((s, i) => (
              <li key={i}>
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={`Remove ${spaceName(s)}`}
                  onClick={() => onRemove(i)}
                >
                  {s.size} {spaceName(s).toLowerCase()} (
                  {KIND_LABEL[s.kind].label.toLowerCase()}) ✕
                </Button>
              </li>
            ))}
          </ul>
          <span className="text-sm text-muted-foreground">And this one:</span>
        </div>
      )}
      <div className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">What kind</span>
        <ToggleGroup
          value={[space.kind]}
          onValueChange={(v) =>
            v[0] && onSpace({ kind: v[0] as Space["kind"] })
          }
          className="w-full"
          aria-label="What kind of space"
        >
          {SPACE_KINDS.map((k) => (
            <ToggleGroupItem
              key={k}
              value={k}
              size="sm"
              className="flex-1"
              title={KIND_LABEL[k].about}
            >
              {KIND_LABEL[k].label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Details>
          <p className="text-muted-foreground">
            {KIND_LABEL[space.kind].about}.
          </p>
        </Details>
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">What for</span>
        <div className="flex flex-wrap gap-1">
          {PURPOSES.map((p) => (
            <Button
              key={p}
              size="sm"
              variant={space.purpose === p ? "secondary" : "outline"}
              aria-pressed={space.purpose === p}
              onClick={() => onSpace({ purpose: p })}
            >
              {PURPOSE_LABEL[p]}
            </Button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">How big</span>
        <div className="flex flex-col gap-1">
          {SPACE_SIZES.map((size) => {
            const on = space.size === size;
            return (
              <button
                key={size}
                type="button"
                aria-pressed={on}
                onClick={() => onSpace({ size })}
                className={cn(
                  "flex items-baseline gap-2 rounded-md border px-2 py-1.5 text-left text-sm hover:bg-muted",
                  on && "border-primary bg-muted",
                )}
              >
                <span className="w-4 text-sm font-semibold">{size}</span>
                <span className="text-muted-foreground">
                  {fitsLine({ ...space, size })}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <label
        ref={knockRow}
        className={cn(
          "flex items-center justify-between gap-2 rounded-md text-sm",
          highlightHack && "p-2 ring-2 ring-primary",
        )}
      >
        <span>
          Allow knocking down walls
          <span className="block text-muted-foreground">
            Non-structural walls only
          </span>
        </span>
        <Switch size="sm" checked={hack} onCheckedChange={onHack} />
      </label>
      <Details>
        <p className="text-muted-foreground">
          Only walls your plan marks non-structural, never a bathroom&rsquo;s or
          the kitchen&rsquo;s.
        </p>
      </Details>

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={busy} onClick={onFind}>
          {others.length
            ? `Find spots for all ${others.length + 1}`
            : "Find spots"}
        </Button>
        <Button
          size="sm"
          variant={picking ? "secondary" : "outline"}
          aria-pressed={picking}
          disabled={busy}
          onClick={onPick}
        >
          {picking ? "Click on the plan…" : "I'll pick where"}
        </Button>
        {others.length < 2 && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={onAdd}>
            + Add another space
          </Button>
        )}
      </div>
    </div>
  );
}
