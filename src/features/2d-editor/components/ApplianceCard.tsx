"use client";

import { RotateCcw, RotateCw, Trash2 } from "lucide-react";
import type { Dispatch } from "react";
import type { Appliance } from "@/lib/schema";
import { Button } from "@/lib/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import { Switch } from "@/lib/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import {
  nearestSpeed,
  pointing,
  rotate,
  SPEEDS,
  turnOf,
} from "../applianceSettings";
import type { Action } from "../state";
import type { Doc, Picked } from "../types";

export const APPLIANCE_NAMES = {
  aircon: "Aircon",
  "ceiling-fan": "Ceiling fan",
  "floor-fan": "Standing fan",
} as const;

/**
 * Switch, turn or remove the aircon or fan clicked on the plan or in the 3D
 * view. Each press is one undo step.
 */
export function ApplianceCard({
  doc,
  picked,
  dispatch,
  onRemoved,
}: {
  doc: Doc;
  picked: Picked;
  dispatch: Dispatch<Action>;
  onRemoved: () => void;
}) {
  const a =
    picked?.kind === "appliance"
      ? doc.appliances?.find((x) => x.id === picked.id)
      : undefined;
  if (!a) return null;
  const name = APPLIANCE_NAMES[a.type];
  const on = a.on !== false;
  const turn = turnOf(a);
  const keep = (change: Partial<Appliance>) =>
    dispatch({ type: "set-appliance", id: a.id, change });

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{name}</CardTitle>
        <CardAction>
          <Switch
            aria-label={`${name} on`}
            checked={on}
            onCheckedChange={(checked) => keep({ on: checked })}
          />
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {a.type === "floor-fan" && (
          <>
            <ToggleGroup
              value={[String(nearestSpeed(a.speed))]}
              onValueChange={(v) => v[0] && keep({ speed: Number(v[0]) })}
              aria-label="Fan speed"
              variant="outline"
              size="sm"
              disabled={!on}
              className="w-full"
            >
              {SPEEDS.map((s) => (
                <ToggleGroupItem
                  key={s.label}
                  value={String(s.value)}
                  className="flex-1"
                >
                  {s.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <div className="flex items-center justify-between gap-2">
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Turn fan anticlockwise"
                disabled={!on}
                onClick={() => keep({ turnDeg: rotate(turn, -1) })}
              >
                <RotateCcw />
              </Button>
              <span aria-live="polite">
                Blows {pointing(turn).toLowerCase()}
              </span>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Turn fan clockwise"
                disabled={!on}
                onClick={() => keep({ turnDeg: rotate(turn, 1) })}
              >
                <RotateCw />
              </Button>
            </div>
          </>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="self-end text-muted-foreground"
          onClick={() => {
            dispatch({ type: "delete-appliance", id: a.id });
            onRemoved();
          }}
        >
          <Trash2 data-icon="inline-start" />
          Remove
        </Button>
      </CardContent>
    </Card>
  );
}
