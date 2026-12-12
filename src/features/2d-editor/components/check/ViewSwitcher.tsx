"use client";

import { GLASS } from "@/lib/ui/glass";
import { Label } from "@/lib/ui/label";
import { Switch } from "@/lib/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import { WINDS, type Wind } from "../../airflow";

export type Overlay = "footfall" | "seen" | "airflow" | "coolness" | "none";

export const OVERLAYS: {
  id: Overlay;
  label: string;
}[] = [
  // Foot traffic is off: its walking routes ignore furniture.
  // { id: "footfall", label: "Footfall" },
  { id: "seen", label: "Line of sight" },
  { id: "airflow", label: "Airflow" },
  { id: "coolness", label: "Temperature" },
  // No button of its own: clicking the lens that's on turns it off.
  { id: "none", label: "Off" },
];

const WIND_NAME: Record<Wind, string> = {
  N: "North",
  E: "East",
  S: "South",
  W: "West",
};

/** The slim floating pill the 3D view's and the plan's view buttons sit in. */
export const STAGE_BAR =
  // The chosen button stands out in the olive of the primary buttons.
  `rounded-xl p-1 ${GLASS} [&_[aria-pressed=true]]:bg-secondary [&_[aria-pressed=true]]:text-secondary-foreground`;

/** What to show on the plan, as one pill of buttons. */
export function ViewButtons({
  overlay,
  onOverlay,
}: {
  overlay: Overlay;
  onOverlay: (overlay: Overlay) => void;
}) {
  return (
    <ToggleGroup
      value={[overlay]}
      // Clicking the lens that's on turns it off. Only the lens on is
      // worked out.
      onValueChange={(v) => onOverlay((v[0] as Overlay | undefined) ?? "none")}
      aria-label="Show on the plan"
      className={STAGE_BAR}
    >
      {OVERLAYS.filter((o) => o.id !== "none").map((o) => (
        <ToggleGroupItem key={o.id} value={o.id} size="sm">
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** The options of the view on show; nothing for one without any. */
export function ViewOptions({
  overlay,
  wind,
  onWind,
  arrows,
  onArrows,
}: {
  overlay: Overlay;
  wind: Wind;
  onWind: (wind: Wind) => void;
  arrows: boolean;
  onArrows: (on: boolean) => void;
}) {
  return (
    <div className="flex flex-col gap-2 empty:hidden">
      {overlay === "airflow" && (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Show breeze from</span>
            <ToggleGroup
              value={[wind]}
              onValueChange={(v) => v[0] && onWind(v[0] as Wind)}
              aria-label="Show the breeze from"
            >
              {(Object.keys(WINDS) as Wind[]).map((id) => (
                <ToggleGroupItem
                  key={id}
                  value={id}
                  size="sm"
                  aria-label={WIND_NAME[id]}
                >
                  {id}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          <p className="text-muted-foreground">
            Changes only the view: checks and suggestions use wind from every
            side.
          </p>
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="wind-arrows">Arrows</Label>
            <Switch
              id="wind-arrows"
              checked={arrows}
              onCheckedChange={onArrows}
            />
          </div>
        </>
      )}
    </div>
  );
}
