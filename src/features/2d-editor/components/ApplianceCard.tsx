"use client";

import type { Dispatch } from "react";
import type { Appliance } from "@/lib/schema";
import { Button } from "@/lib/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import { Label } from "@/lib/ui/label";
import { Slider } from "@/lib/ui/slider";
import { Switch } from "@/lib/ui/switch";
import { AIRCON_C } from "../airflow";
import type { Action } from "../state";
import type { Doc, Picked } from "../types";

export const APPLIANCE_NAMES = {
  aircon: "Aircon",
  "ceiling-fan": "Ceiling fan",
  "floor-fan": "Floor fan",
} as const;

/** A floor fan's settings that sliders drag live, before they're kept. */
export type Tuning = Pick<Appliance, "id" | "turnDeg" | "speed">;

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const first = (v: number | readonly number[]) =>
  typeof v === "number" ? v : v[0];

/**
 * Switch, turn or remove the aircon or fan clicked in the 3D view. Dragging a
 * floor fan's sliders reports `onTune` on every step, so the airflow follows,
 * and keeps the value (one undo step) on release.
 */
export function ApplianceCard({
  doc,
  picked,
  dispatch,
  onTune,
  onRemoved,
}: {
  /** With any slider being dragged already applied. */
  doc: Doc;
  picked: Picked;
  dispatch: Dispatch<Action>;
  onTune: (tuning: Tuning | null) => void;
  onRemoved: () => void;
}) {
  const a =
    picked?.kind === "appliance"
      ? doc.appliances?.find((x) => x.id === picked.id)
      : undefined;
  if (!a) return null;
  const on = a.on !== false;
  const turnDeg = a.turnDeg ?? 180;
  const speed = a.speed ?? 1;
  const keep = (change: Partial<Appliance>) => {
    dispatch({ type: "set-appliance", id: a.id, change });
    onTune(null);
  };

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{APPLIANCE_NAMES[a.type]}</CardTitle>
        <CardDescription>
          {!on
            ? "Off."
            : a.type === "aircon"
              ? `Set to ${AIRCON_C} °C, blowing ${a.facing} into the room.`
              : a.type === "ceiling-fan"
                ? "Pushes air out all round beneath it."
                : `Blowing ${COMPASS[Math.round(turnDeg / 45) % 8]} (${turnDeg}°) at ${Math.round(speed * 100)} %.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <Label htmlFor={`on-${a.id}`}>On</Label>
          <Switch
            id={`on-${a.id}`}
            checked={on}
            onCheckedChange={(checked) => keep({ on: checked })}
          />
        </div>
        {a.type === "floor-fan" && (
          <>
            <div className="flex flex-col gap-1.5">
              <Label>Direction</Label>
              <Slider
                aria-label="Fan direction"
                min={0}
                max={360}
                step={5}
                value={[turnDeg]}
                disabled={!on}
                onValueChange={(v) => onTune({ id: a.id, turnDeg: first(v) })}
                onValueCommitted={(v) => keep({ turnDeg: first(v) })}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Speed</Label>
              <Slider
                aria-label="Fan speed"
                min={0}
                max={1}
                step={0.05}
                value={[speed]}
                disabled={!on}
                onValueChange={(v) => onTune({ id: a.id, speed: first(v) })}
                onValueCommitted={(v) => keep({ speed: first(v) })}
              />
            </div>
          </>
        )}
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            dispatch({ type: "delete-appliance", id: a.id });
            onRemoved();
          }}
        >
          Remove
        </Button>
      </CardContent>
    </Card>
  );
}
