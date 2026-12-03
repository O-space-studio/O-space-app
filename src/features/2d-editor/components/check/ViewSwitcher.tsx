"use client";

import { X } from "lucide-react";
import { Button } from "@/lib/ui/button";
import { Label } from "@/lib/ui/label";
import { Switch } from "@/lib/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import { WINDS, type Wind } from "../../airflow";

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

/**
 * Over the Coolness button, once an aircon or fan has been added: the map is ready
 * to look at. Editor2D closes it after a while; ✕ closes it now.
 */
function CoolHint({
  onView,
  onClose,
}: {
  onView: () => void;
  onClose: () => void;
}) {
  return (
    <>
      <span
        aria-hidden
        className="absolute bottom-full left-1/2 z-20 mb-[7px] size-2.5 -translate-x-1/2 rotate-45 bg-foreground"
      />
      <div
        role="status"
        className="absolute right-0 bottom-full z-20 mb-2.5 flex w-60 flex-col gap-2 rounded-lg bg-foreground p-3 text-sm text-background shadow-md"
      >
        <div className="flex items-start gap-2">
          <p className="flex-1 font-medium">Coolness map ready</p>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Close"
            className="-mt-0.5 -mr-1 text-background/70 hover:bg-background/15 hover:text-background"
            onClick={onClose}
          >
            <X />
          </Button>
        </div>
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          onClick={onView}
        >
          View
        </Button>
      </div>
    </>
  );
}

/** What to show on the plan, floating over it like a map's layer switcher. */
export function ViewSwitcher({
  overlay,
  onOverlay,
  hasCool,
  coolHint,
  onCoolHintClose,
  wind,
  onWind,
  arrows,
  onArrows,
}: {
  overlay: Overlay;
  onOverlay: (overlay: Overlay) => void;
  hasCool: boolean;
  /** Point out the Coolness map, just unlocked by an aircon or fan. */
  coolHint: boolean;
  onCoolHintClose: () => void;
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
        {OVERLAYS.filter((o) => o.id !== "none").map((o) => {
          const item = (
            <ToggleGroupItem
              key={o.id}
              value={o.id}
              size="sm"
              disabled={o.id === "coolness" && !hasCool}
              title={
                o.id === "coolness" && !hasCool
                  ? "Add an aircon or fan to see this"
                  : o.about
              }
            >
              {o.label}
            </ToggleGroupItem>
          );
          if (o.id !== "coolness") return item;
          // Wrapped so the hint can sit above this button.
          return (
            <span key={o.id} className="relative flex">
              {item}
              {coolHint && hasCool && (
                <CoolHint
                  onView={() => {
                    onOverlay("coolness");
                    onCoolHintClose();
                  }}
                  onClose={onCoolHintClose}
                />
              )}
            </span>
          );
        })}
      </ToggleGroup>
    </div>
  );
}
