"use client";

import type { Dispatch } from "react";
import type { Appliance } from "@/lib/schema";
import { Card, CardContent } from "@/lib/ui/card";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import { WINDS, type Airflow, type Wind } from "../airflow";
import type { CoolMode, Heat } from "../analysis";
import type { Action } from "../state";
import type { Doc } from "../types";
import { ApplianceBar, placingHint } from "./ApplianceBar";
import { ViewDescription, type RoomTemp } from "./ViewDescription";

/**
 * The 3D view's Airflow or Temperature pop-up (`heat`): what the colours mean,
 * adding aircons and fans, and that view's readings. Wind is Airflow's.
 */
export function AirflowCard({
  airflow,
  wind,
  onWind,
  placing,
  onPlacing,
  heat,
  onCoolMode,
  roomTemps,
  doc,
  dispatch,
}: {
  doc: Doc;
  dispatch: Dispatch<Action>;
  airflow: Airflow | null;
  wind: Wind;
  onWind: (wind: Wind) => void;
  placing: Appliance["type"] | null;
  onPlacing: (type: Appliance["type"] | null) => void;
  heat: Heat;
  onCoolMode: (mode: CoolMode) => void;
  /** Per room, aircon rooms first; null without an aircon. */
  roomTemps: RoomTemp[] | null;
}) {
  const speed = heat === "speed";
  const hint = !airflow ? "Simulating…" : placingHint(placing);
  return (
    <Card size="sm" className="border shadow-xs ring-0">
      <CardContent className="flex flex-col gap-3 text-sm">
        {speed && (
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Show wind from</span>
              <ToggleGroup
                value={[wind]}
                onValueChange={(v) => v[0] && onWind(v[0] as Wind)}
                aria-label="Show the wind from"
              >
                {Object.keys(WINDS).map((id) => (
                  <ToggleGroupItem key={id} value={id} size="sm">
                    {id}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
            <p className="text-muted-foreground">
              Changes only the view: the numbers use wind from every side.
            </p>
          </div>
        )}
        <ViewDescription
          view={heat}
          onCoolMode={onCoolMode}
          airflow={airflow}
          roomTemps={roomTemps}
          doc={doc}
          dispatch={dispatch}
        />
        <ApplianceBar placing={placing} onPlacing={onPlacing} />
        {hint && (
          <p role="status" className="text-muted-foreground">
            {hint}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
