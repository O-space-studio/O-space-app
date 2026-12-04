"use client";

import { Label } from "@/lib/ui/label";
import { Switch } from "@/lib/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import { WINDS, type Wind } from "../../airflow";
import type { CoolMode } from "../../analysis";

export type Overlay = "footfall" | "seen" | "airflow" | "coolness" | "none";

export const OVERLAYS: {
  id: Overlay;
  label: string;
  /** The map key's heading. */
  title: string;
  about: string;
  /** What blue and red mean. */
  ends: [string, string] | null;
}[] = [
  // Foot traffic is off: its walking routes ignore furniture.
  // {
  //   id: "footfall",
  //   label: "Footfall",
  //   about:
  //     "How many trips a day pass each spot, walking a typical day at home: bed to bathroom, front door to the bedrooms, kitchen to the table. Quiet spots suit bedrooms and desks.",
  //   ends: ["Quiet", "Busy"],
  // },
  {
    id: "seen",
    label: "Line of sight",
    title: "Line of sight",
    about:
      "What can be seen from the sofa, dining table and kitchen. Click the floor to move the viewer.",
    ends: ["Hidden", "In view"],
  },
  {
    id: "airflow",
    label: "Airflow",
    title: "Breeze",
    about: "Where air moves with the windows open. Aircon rooms stay shut.",
    ends: ["Still", "Breezy"],
  },
  {
    id: "coolness",
    label: "Coolness",
    title: "How cool it feels",
    about: "A breeze makes a spot feel cooler than the air is.",
    ends: ["Cool", "Warm"],
  },
  // No button of its own: clicking the lens that's on turns it off.
  { id: "none", label: "Off", title: "", about: "", ends: null },
];

const WIND_NAME: Record<Wind, string> = {
  N: "North",
  E: "East",
  S: "South",
  W: "West",
};

const BAR = "rounded-xl bg-background/95 p-1 shadow-sm backdrop-blur";

/** The Coolness map's other reading: the air's own temperature, with no breeze. */
export const AIR_TEMP_ABOUT =
  "The air itself. Fans don’t cool it; only an aircon does.";
export const AIR_TEMP_ENDS: [string, string] = ["Cool", "Warm"];

/** What to show on the plan, floating over it like a map's layer switcher. */
export function ViewSwitcher({
  overlay,
  onOverlay,
  hasCool,
  coolMode,
  onCoolMode,
  wind,
  onWind,
  arrows,
  onArrows,
}: {
  overlay: Overlay;
  onOverlay: (overlay: Overlay) => void;
  hasCool: boolean;
  /** How the Coolness map reads: how warm it feels, or the air itself. */
  coolMode: CoolMode;
  onCoolMode: (mode: CoolMode) => void;
  wind: Wind;
  onWind: (wind: Wind) => void;
  arrows: boolean;
  onArrows: (on: boolean) => void;
}) {
  return (
    <div className="flex flex-col items-center gap-1.5">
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
      {overlay === "coolness" && hasCool && (
        <ToggleGroup
          value={[coolMode]}
          onValueChange={(v) => v[0] && onCoolMode(v[0] as CoolMode)}
          aria-label="Feels like or air temperature"
          className={BAR}
        >
          <ToggleGroupItem value="feels" size="sm">
            Feels like
          </ToggleGroupItem>
          <ToggleGroupItem value="air" size="sm">
            Air temp
          </ToggleGroupItem>
        </ToggleGroup>
      )}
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
        {OVERLAYS.filter((o) => o.id !== "none").map((o) => (
          <ToggleGroupItem key={o.id} value={o.id} size="sm" title={o.about}>
            {o.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}
