"use client";

import { Button } from "@/lib/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import type { Appliance } from "@/lib/schema";
import {
  AIRCON_C,
  COOL_C,
  OUTDOOR_C,
  WINDS,
  type Airflow,
  type Wind,
} from "../airflow";
import { STILL_MS, WIND_MS } from "../fluid";
import { APPLIANCE_NAMES } from "./ApplianceCard";
import type { Heat } from "../scene3d";

const pct = (share: number) => `${Math.round(share * 100)} %`;

/** One room's mean air temperature, and whether an aircon is in it. */
export interface RoomTemp {
  name: string;
  tempC: number;
  aircon: boolean;
}

/**
 * Wind direction, aircons and fans, and how the walls the user drew change
 * the airflow and, with an aircon, the temperature.
 */
export function AirflowCard({
  airflow,
  wind,
  onWind,
  placing,
  onPlacing,
  heat,
  onHeat,
  roomTemps,
}: {
  airflow: Airflow | null;
  wind: Wind;
  onWind: (wind: Wind) => void;
  placing: Appliance["type"] | null;
  onPlacing: (type: Appliance["type"] | null) => void;
  heat: Heat;
  onHeat: (heat: Heat) => void;
  /** Per room, aircon rooms first; null without an aircon. */
  roomTemps: RoomTemp[] | null;
}) {
  const ach = airflow?.current.ach;
  const baseAch = airflow?.baseAch;
  const change = ach != null && baseAch ? (ach / baseAch - 1) * 100 : null;
  const temp = airflow?.current.meanTempC;
  const cool = airflow?.current.coolShare;
  const minutes = airflow?.current.elapsedMin;
  const cooled = airflow?.current.tempSettled;
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Airflow</CardTitle>
        <CardDescription>
          Air simulated as a fluid at 1.2 m height, with a {WIND_MS} m/s wind.
          Click a door or window to open or shut it; ones in a room with an
          aircon start shut, to keep the cool in. Aircons are set to {AIRCON_C}{" "}
          °C, with {OUTDOOR_C} °C outside.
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
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted-foreground">Add</span>
          {(Object.keys(APPLIANCE_NAMES) as Appliance["type"][]).map((t) => (
            <Button
              key={t}
              variant={placing === t ? "secondary" : "outline"}
              size="sm"
              aria-pressed={placing === t}
              onClick={() => onPlacing(placing === t ? null : t)}
            >
              {APPLIANCE_NAMES[t]}
            </Button>
          ))}
        </div>
        {placing && (
          <p className="text-muted-foreground">
            {placing === "aircon"
              ? "Click a wall to hang the aircon on it."
              : "Click the floor to put the fan there."}
          </p>
        )}
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground">Show</span>
          <div className="flex rounded-lg border p-0.5">
            {(
              [
                ["speed", "Speed"],
                ["temp", "Temperature"],
              ] as const
            ).map(([id, label]) => (
              <Button
                key={id}
                variant={heat === id ? "secondary" : "ghost"}
                size="sm"
                aria-pressed={heat === id}
                disabled={id === "temp" && temp == null}
                onClick={() => onHeat(id)}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          {heat === "temp" && temp != null
            ? `Blue ${AIRCON_C} °C to red ${OUTDOOR_C} °C.`
            : "Blue still to red at 1.5 m/s or more."}
        </p>
        {!airflow ? (
          <p className="text-muted-foreground">Simulating…</p>
        ) : (
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
            <dt className="text-muted-foreground">Fresh air</dt>
            <dd className="text-right font-medium tabular-nums">
              {airflow.current.ach.toFixed(0)} changes / h
            </dd>
            <dt className="text-muted-foreground">Original plan</dt>
            <dd className="text-right tabular-nums">
              {baseAch == null
                ? "…"
                : `${baseAch.toFixed(0)} / h${change == null ? "" : ` (${change >= 0 ? "+" : "−"}${Math.abs(change).toFixed(0)} %)`}`}
            </dd>
            <dt className="text-muted-foreground">Average breeze</dt>
            <dd className="text-right tabular-nums">
              {airflow.current.breezeMs.toFixed(2)} m/s
            </dd>
            <dt className="text-muted-foreground">
              Still air (under {STILL_MS} m/s)
            </dt>
            <dd className="text-right tabular-nums">
              {pct(airflow.current.stillShare)} of floor
            </dd>
            {temp != null && cool != null && (
              <>
                <dt className="text-muted-foreground">
                  {cooled ? "Settled after" : "Cooling for"}
                </dt>
                <dd className="text-right tabular-nums">
                  {cooled ? "~" : ""}
                  {Math.max(1, Math.round(minutes ?? 0))} min
                  {cooled ? "" : "…"}
                </dd>
                {roomTemps?.map((r, i) => (
                  <RoomTempRow key={i} room={r} />
                ))}
                <dt className="text-muted-foreground">Whole-home average</dt>
                <dd className="text-right tabular-nums">
                  {temp.toFixed(1)} °C
                </dd>
                <dt className="text-muted-foreground">
                  At or below {COOL_C} °C
                </dt>
                <dd className="text-right tabular-nums">{pct(cool)}</dd>
              </>
            )}
          </dl>
        )}
        {airflow && (
          <p className="text-sm text-muted-foreground">
            {airflow.settling && "Settling… "}Fresh air is how many times an
            hour outdoor air replaces the air indoors. More is fresher; an
            aircon room wants it low.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function RoomTempRow({ room }: { room: RoomTemp }) {
  return (
    <>
      <dt className="text-muted-foreground">
        {room.name}
        {room.aircon && " (aircon)"}
      </dt>
      <dd
        className={
          room.aircon
            ? "text-right font-medium tabular-nums"
            : "text-right tabular-nums"
        }
      >
        {room.tempC.toFixed(1)} °C
      </dd>
    </>
  );
}
