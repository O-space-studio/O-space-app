"use client";

import type { CoolMode } from "../../analysis";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import { Details } from "./Details";

/**
 * How the Coolness map reads, in the Check panel just above what to fix:
 * how warm it feels (with the breeze cooling your skin), or the air's
 * actual temperature. Picking one shows the Coolness map.
 */
export function CoolModeCard({
  mode,
  onMode,
  enabled,
}: {
  mode: CoolMode;
  onMode: (mode: CoolMode) => void;
  /** Off until an aircon or fan is on. */
  enabled: boolean;
}) {
  return (
    <section className="flex flex-col gap-2" aria-label="Coolness map">
      <h3 className="text-h4">Coolness map</h3>
      <ToggleGroup
        value={[mode]}
        onValueChange={(v) => v[0] && onMode(v[0] as CoolMode)}
        aria-label="Feels like or air temperature"
        variant="outline"
        size="sm"
        disabled={!enabled}
      >
        <ToggleGroupItem value="feels">Feels like</ToggleGroupItem>
        <ToggleGroupItem value="air">Air temp</ToggleGroupItem>
      </ToggleGroup>
      {!enabled ? (
        <p className="text-sm text-muted-foreground">
          Add a fan or aircon first
        </p>
      ) : (
        <Details>
          <p className="text-muted-foreground">
            {mode === "feels"
              ? "How warm each spot feels: a breeze cools your skin, so moving air feels cooler than it is."
              : "The air’s actual temperature: fans move air but don’t cool it, so only an aircon changes this."}
          </p>
        </Details>
      )}
    </section>
  );
}
