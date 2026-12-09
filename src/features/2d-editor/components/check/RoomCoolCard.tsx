"use client";

import { X } from "lucide-react";
import { Button } from "@/lib/ui/button";
import { OUTDOOR_C } from "../../airflow";
import type { CoolMode, RoomComfort } from "../../analysis";
import { COMFORT } from "../../comfort";
import { Details } from "./Details";

/**
 * A room's numbers on the Temperature lens, under its label on the plan: how
 * warm it feels, and the air's actual temperature, said plainly so the two
 * aren't mixed up.
 */
export function RoomCoolCard({
  name,
  comfort,
  aircon,
  mode,
  onClose,
}: {
  name: string;
  /** Null until there's an aircon or fan to work it out from. */
  comfort: RoomComfort | null;
  /** Whether any aircon is on: without one, the air is as warm as outside. */
  aircon: boolean;
  mode: CoolMode;
  onClose: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-label={`${name}: how cool it is`}
      className="flex w-64 flex-col gap-2 rounded-lg bg-popover p-3 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{name}</span>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Close"
          className="-mr-1"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      {!comfort ? (
        <p className="text-muted-foreground">Add a fan or aircon first</p>
      ) : (
        <>
          <p className="font-medium tabular-nums">
            {mode === "feels"
              ? `Feels like ${comfort.feelsC.toFixed(1)} °C`
              : `Real air temperature ${comfort.airC.toFixed(1)} °C`}
          </p>
          <Details>
            <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-muted-foreground">
              <dt>
                {mode === "feels" ? "Real air temperature" : "Feels like"}
              </dt>
              <dd className="text-right tabular-nums">
                {(mode === "feels" ? comfort.airC : comfort.feelsC).toFixed(1)}{" "}
                °C
              </dd>
              <dt>Average breeze</dt>
              <dd className="text-right tabular-nums">
                {comfort.breezeMs.toFixed(1)} m/s
              </dd>
              {comfort.comfortUpC !== null && (
                <>
                  <dt>Comfortable up to</dt>
                  <dd className="text-right tabular-nums">
                    {comfort.comfortUpC.toFixed(1)} °C
                  </dd>
                </>
              )}
            </dl>
            <p className="text-xs text-muted-foreground">
              “Feels like” isn’t the air’s temperature: it’s how warm the room
              feels sitting down in light clothes, with the breeze cooling your
              skin (the ASHRAE 55 cooling effect, at{" "}
              {comfort.aircon ? COMFORT.rhAircon : COMFORT.rhNoAircon} %
              humidity
              {comfort.aircon ? ", as the aircon dries the air" : ""}).
              {aircon
                ? ""
                : ` With no aircon, the air itself stays ${OUTDOOR_C} °C, as outside.`}
              {comfort.comfortUpC !== null &&
                ` Without its aircon on, ASHRAE 55’s model for homes cooled by open windows and fans counts air up to ${comfort.comfortUpC.toFixed(1)} °C as comfortable with this breeze.`}
            </p>
          </Details>
        </>
      )}
    </div>
  );
}
