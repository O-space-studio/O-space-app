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
    about:
      "Where the breeze goes when the windows are open. A room with its aircon on keeps its doors and windows shut.",
    ends: ["Still air", "Strong breeze"],
  },
  {
    id: "coolness",
    label: "Coolness",
    about:
      "How cool each spot feels with your aircons and fans on: the breeze cools your skin, so moving air feels cooler than the air is. Click a room’s name for its numbers.",
    ends: ["Feels cool", "Feels warm"],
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

/** The Coolness map's other reading: the air's own temperature, with no breeze. */
export const AIR_TEMP_ABOUT =
  "The air’s actual temperature, before any breeze: fans move air but don’t cool it, so only an aircon changes this. Click a room’s name for its numbers.";
export const AIR_TEMP_ENDS: [string, string] = ["Cool air", "Warm air"];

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
          <p className="flex-1">
            <span className="font-medium">Your coolness map is ready.</span> See
            how cool each spot feels with your aircons and fans on.
          </p>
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
          View coolness map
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
        {OVERLAYS.map((o) => {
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
