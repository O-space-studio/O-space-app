"use client";

import { Label } from "@/lib/ui/label";
import { Switch } from "@/lib/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import { WINDS, type Wind } from "../../airflow";

export type Overlay = "footfall" | "seen" | "airflow" | "coolness" | "none";

export const OVERLAYS: {
  id: Overlay;
  label: string;
  about: string;
  /** What blue and red mean. */
  ends: [string, string] | null;
}[] = [
  {
    id: "footfall",
    label: "Footfall",
    about:
      "How many trips a day pass each spot, walking a typical day at home: bed to bathroom, front door to the bedrooms, kitchen to the table. Quiet spots suit bedrooms and desks.",
    ends: ["Quiet", "Busy"],
  },
  {
    id: "seen",
    label: "Seen from where you sit",
    about:
      "What you can see from the sofa, the dining table and the kitchen. Good for a kids' corner; a bedroom wants the opposite. Click a spot to see from there.",
    ends: ["Out of view", "Seen from all"],
  },
  {
    id: "airflow",
    label: "Airflow",
    about: "Where the breeze goes when the windows are open.",
    ends: ["Still air", "Strong breeze"],
  },
  {
    id: "coolness",
    label: "Coolness",
    about: "How cool each spot stays with the aircon on.",
    ends: ["Cool", "Warm"],
  },
  { id: "none", label: "Off", about: "Just the plan.", ends: null },
];

const WIND_NAME: Record<Wind, string> = {
  N: "North",
  E: "East",
  S: "South",
  W: "West",
};

const BAR =
  "rounded-xl bg-background/95 p-1 shadow-sm ring-1 ring-foreground/10 backdrop-blur";

/** What to show on the plan, floating over it like a map's layer switcher. */
export function ViewSwitcher({
  overlay,
  onOverlay,
  hasCool,
  wind,
  onWind,
  arrows,
  onArrows,
}: {
  overlay: Overlay;
  onOverlay: (overlay: Overlay) => void;
  hasCool: boolean;
  wind: Wind;
  onWind: (wind: Wind) => void;
  arrows: boolean;
  onArrows: (on: boolean) => void;
}) {
  return (
    <div className="flex flex-col items-center gap-1.5">
      <ToggleGroup
        value={[overlay]}
        // Clicking the lens that's on turns it off. Only the lens on is
        // worked out.
        onValueChange={(v) =>
          onOverlay((v[0] as Overlay | undefined) ?? "none")
        }
        aria-label="Show on the plan"
        className={BAR}
      >
        {OVERLAYS.map((o) => (
          <ToggleGroupItem
            key={o.id}
            value={o.id}
            size="sm"
            disabled={o.id === "coolness" && !hasCool}
            title={
              o.id === "coolness" && !hasCool
                ? "Add an aircon in 3D to see this"
                : o.about
            }
          >
            {o.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {overlay === "airflow" && (
        <div className={`flex items-center gap-3 px-2 text-sm ${BAR}`}>
          <span className="pl-1 text-muted-foreground">Breeze from</span>
          <ToggleGroup
            value={[wind]}
            onValueChange={(v) => v[0] && onWind(v[0] as Wind)}
            aria-label="Where the breeze comes from"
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
          <div className="flex items-center gap-1.5 pr-1">
            <Switch
              id="wind-arrows"
              checked={arrows}
              onCheckedChange={onArrows}
            />
            <Label htmlFor="wind-arrows">Arrows</Label>
          </div>
        </div>
      )}
    </div>
  );
}
