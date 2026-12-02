"use client";

import { AirVent, Fan } from "lucide-react";
import type { ReactNode } from "react";
import type { Appliance } from "@/lib/schema";
import { Button } from "@/lib/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import { AIRCON_C, COOL_C, type AirField } from "../../airflow";
import { APPLIANCE_NAMES } from "../ApplianceCard";
import { Details } from "./Details";

/** An aircon or fan on the plan, and the room it's in. */
export interface PlacedAppliance {
  id: string;
  type: Appliance["type"];
  on: boolean;
  room: string | null;
}

const pct = (share: number) => `${Math.round(share * 100)} %`;

/**
 * Add an aircon or fan on the plan, at the top of Check & improve. An aircon
 * turns on the Coolness map; fans change the Airflow one. Click one on the
 * plan (or in the list) to switch, turn or remove it, in `selectedCard`.
 */
export function CoolingCard({
  placing,
  onPlacing,
  appliances,
  selected,
  onSelect,
  selectedCard,
  air,
  suggested,
}: {
  placing: Appliance["type"] | null;
  onPlacing: (type: Appliance["type"] | null) => void;
  appliances: PlacedAppliance[];
  selected: string | null;
  onSelect: (id: string) => void;
  selectedCard: ReactNode;
  air: AirField | null;
  /** Faded suggestions are on the plan. */
  suggested: boolean;
}) {
  const fan = placing === "floor-fan" || placing === "ceiling-fan";
  const temp = air?.meanTempC;
  const cool = air?.coolShare;
  return (
    <section className="flex flex-col gap-2" aria-label="Aircon and fans">
      <h3 className="text-h4">Aircon and fans</h3>
      <p className="text-sm text-muted-foreground">
        {suggested ? "Tap a faded icon to add it" : "See how cool it feels"}
      </p>
      <div className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          variant={placing === "aircon" ? "secondary" : "outline"}
          aria-pressed={placing === "aircon"}
          onClick={() => onPlacing(placing === "aircon" ? null : "aircon")}
        >
          <AirVent data-icon="inline-start" />
          Add aircon
        </Button>
        <Button
          size="sm"
          variant={fan ? "secondary" : "outline"}
          aria-pressed={fan}
          onClick={() => onPlacing(fan ? null : "floor-fan")}
        >
          <Fan data-icon="inline-start" />
          Add fan
        </Button>
      </div>
      {fan && (
        <ToggleGroup
          value={[placing]}
          onValueChange={(v) => v[0] && onPlacing(v[0] as Appliance["type"])}
          aria-label="Which fan"
          variant="outline"
          size="sm"
        >
          <ToggleGroupItem value="floor-fan">Floor fan</ToggleGroupItem>
          <ToggleGroupItem value="ceiling-fan">Ceiling fan</ToggleGroupItem>
        </ToggleGroup>
      )}
      {placing && (
        <p className="text-sm text-muted-foreground">
          {placing === "aircon" ? "Click a wall" : "Click the floor"} (Esc
          cancels)
        </p>
      )}
      {appliances.length > 0 && (
        <ul className="flex flex-col gap-1">
          {appliances.map((a) => {
            const Icon = a.type === "aircon" ? AirVent : Fan;
            return (
              <li key={a.id}>
                <Button
                  size="sm"
                  variant={selected === a.id ? "secondary" : "ghost"}
                  aria-pressed={selected === a.id}
                  className="w-full justify-start"
                  onClick={() => onSelect(a.id)}
                >
                  <Icon data-icon="inline-start" />
                  {APPLIANCE_NAMES[a.type]}
                  <span className="truncate font-normal text-muted-foreground">
                    {[a.room && `in ${a.room}`, !a.on && "off"]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {selectedCard}
      <Details>
        <p className="text-muted-foreground">
          Aircons are set to {AIRCON_C} °C. Drag one on the plan to move it. An
          aircon slides along the walls.
        </p>
        {temp != null && cool != null && (
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
            <dt className="text-muted-foreground">
              {air?.tempSettled ? "Settled after" : "Cooling for"}
            </dt>
            <dd className="text-right tabular-nums">
              {air?.tempSettled ? "~" : ""}
              {Math.max(1, Math.round(air?.elapsedMin ?? 0))} min
              {air?.tempSettled ? "" : "…"}
            </dd>
            <dt className="text-muted-foreground">Whole-home average</dt>
            <dd className="text-right tabular-nums">{temp.toFixed(1)} °C</dd>
            <dt className="text-muted-foreground">At or below {COOL_C} °C</dt>
            <dd className="text-right tabular-nums">{pct(cool)}</dd>
          </dl>
        )}
      </Details>
    </section>
  );
}
