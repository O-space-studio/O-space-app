"use client";

import { Button } from "@/lib/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import { WINDS, type Airflow, type Wind } from "../airflow";

const pct = (share: number) => `${Math.round(share * 100)} %`;

/** Wind direction, and how the walls the user drew change the airflow. */
export function AirflowCard({
  airflow,
  wind,
  onWind,
}: {
  airflow: Airflow | null;
  wind: Wind;
  onWind: (wind: Wind) => void;
}) {
  const change = airflow?.flowPct;
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Airflow</CardTitle>
        <CardDescription>
          A simple cross-ventilation model at 1.2 m height, with plan windows
          and doors open. Colours run from blue (still) to red (fast).
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground">Wind from</span>
          <div className="flex rounded-lg border p-0.5">
            {Object.keys(WINDS).map((id) => (
              <Button
                key={id}
                variant={wind === id ? "secondary" : "ghost"}
                size="sm"
                aria-pressed={wind === id}
                onClick={() => onWind(id as Wind)}
              >
                {id}
              </Button>
            ))}
          </div>
        </div>
        {!airflow ? (
          <p className="text-muted-foreground">No walls to simulate yet.</p>
        ) : (
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
            <dt className="text-muted-foreground">Airflow vs. original plan</dt>
            <dd className="text-right font-medium tabular-nums">
              {change == null
                ? airflow.current.flow > 0
                  ? "new"
                  : "none"
                : `${change >= 0 ? "+" : "−"}${Math.abs(change).toFixed(0)} %`}
            </dd>
            <dt className="text-muted-foreground">Still-air area</dt>
            <dd className="text-right tabular-nums">
              {pct(airflow.base.stillShare)} → {pct(airflow.current.stillShare)}
            </dd>
          </dl>
        )}
      </CardContent>
    </Card>
  );
}
