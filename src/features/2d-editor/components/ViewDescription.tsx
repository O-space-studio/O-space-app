"use client";

import { useMemo, type Dispatch, type ReactNode } from "react";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import { AIRCON_C, OUTDOOR_C, type Airflow } from "../airflow";
import { FEELS_MIN_C, hasHeat, type CoolMode, type Heat } from "../analysis";
import { STILL_MS } from "../fluid";
import { openingsMode, type OpeningsMode } from "../openings";
import type { Action } from "../state";
import type { Doc } from "../types";
import { Details } from "./check/Details";
import { CoolingReadings } from "./CoolingReadings";
import { OpeningsSwitch } from "./OpeningsSwitch";

/** One room's mean air temperature, and whether an aircon is in it. */
export interface RoomTemp {
  name: string;
  tempC: number;
  aircon: boolean;
}

export type View = Heat | "seen" | "none";

const NO_TEMPS = "Add an aircon to see temperatures.";

/** Each view's heading, scale ends and explanation, the same on every screen. */
const VIEWS: Record<
  Exclude<View, "none">,
  {
    title?: string;
    ends?: [string, string];
    /** The temperatures at the scale's ends. */
    scale?: [string, string];
    about?: string;
  }
> = {
  // Line of sight has no colour map: only the viewer's outline and its area,
  // explained by the tooltip beside it.
  seen: {},
  speed: {
    title: "Breeze",
    ends: ["Still", "Breezy"],
  },
  feels: {
    title: "Temperature",
    ends: ["Cool", "Warm"],
    scale: [`${FEELS_MIN_C} °C`, `${OUTDOOR_C} °C`],
    about: "A breeze makes a spot feel cooler than the air is.",
  },
  temp: {
    title: "Temperature",
    ends: ["Cool", "Warm"],
    scale: [`${AIRCON_C} °C`, `${OUTDOOR_C} °C`],
    about: "The air itself. Fans don’t cool it; only an aircon does.",
  },
};

/**
 * What the colours on show mean: the Feels like / Air temp switch, heading,
 * scale and, behind "Details", the explanation and that view's numbers.
 */
export function ViewDescription({
  view,
  onCoolMode,
  airflow,
  roomTemps,
  doc,
  dispatch,
  children,
}: {
  view: View;
  onCoolMode: (mode: CoolMode) => void;
  airflow: Airflow | null;
  /** Per room, aircon rooms first; null without an aircon. */
  roomTemps: RoomTemp[] | null;
  doc: Doc;
  dispatch: Dispatch<Action>;
  /** The screen's own lines, above "Details". */
  children?: ReactNode;
}) {
  const air = airflow?.current;
  const temperature = view === "feels" || view === "temp";
  const shown = view === "none" ? null : VIEWS[view];
  const missing =
    air && temperature && !hasHeat(air, view)
      ? view === "feels"
        ? "Add an aircon or fan to see how cool it feels."
        : NO_TEMPS
      : null;
  const mode = useMemo(() => openingsMode(doc), [doc]);
  return (
    <div className="flex flex-col gap-3">
      {temperature && (
        <div className="flex flex-col gap-1">
          <ToggleGroup
            value={[view === "feels" ? "feels" : "air"]}
            onValueChange={(v) => v[0] && onCoolMode(v[0] as CoolMode)}
            aria-label="Feels like or air temperature"
            variant="outline"
            className="w-full"
          >
            <ToggleGroupItem value="feels" size="sm" className="flex-1">
              Feels like
            </ToggleGroupItem>
            <ToggleGroupItem value="air" size="sm" className="flex-1">
              Air temp
            </ToggleGroupItem>
          </ToggleGroup>
          <p className="text-muted-foreground">{shown?.about}</p>
        </div>
      )}
      {shown?.ends && (
        <div className="flex flex-col gap-1">
          <p className="font-medium text-foreground">{shown.title}</p>
          {/* The message takes the scale's place, so the card keeps its shape. */}
          {missing ? (
            <p className="text-muted-foreground">{missing}</p>
          ) : (
            <>
              {/* The heatmap's colours, so the same in light and dark mode. */}
              <div
                className={
                  view === "speed"
                    ? "h-2.5 rounded-full bg-linear-to-r from-blue-200 via-blue-500 to-blue-950 opacity-80"
                    : "h-2.5 rounded-full bg-linear-to-r from-blue-600 via-green-500 to-red-600 opacity-80"
                }
              />
              <div className="flex justify-between gap-2 text-foreground">
                <span>{shown.ends[0]}</span>
                <span>{shown.ends[1]}</span>
              </div>
              {shown.scale && (
                <div className="flex justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                  <span>{shown.scale[0]}</span>
                  <span>{shown.scale[1]}</span>
                </div>
              )}
            </>
          )}
        </div>
      )}
      {(view === "speed" || temperature) && (
        <OpeningsSwitch mode={mode} dispatch={dispatch} />
      )}
      {children}
      {(view === "speed" || view === "none" || air?.temp) && (
        <Details key={view}>
          {view === "speed" && airflow && (
            <AirReadings airflow={airflow} mode={mode} />
          )}
          {(temperature || view === "none") && air?.temp && (
            <TempReadings airflow={airflow!} roomTemps={roomTemps} />
          )}
          {view === "none" && !air?.temp && (
            <p className="text-muted-foreground">{NO_TEMPS}</p>
          )}
        </Details>
      )}
    </div>
  );
}

/** How the walls the user drew change the airflow, over wind from every side. */
function AirReadings({
  airflow,
  mode,
}: {
  airflow: Airflow;
  mode: OpeningsMode;
}) {
  const { all, baseAch } = airflow;
  if (!all) {
    return (
      <p className="text-muted-foreground">Trying wind from every side…</p>
    );
  }
  const { ach, breezeMs, stillShare } = all;
  // The original plan is worked out with everything open, so closing doors and
  // windows would look like the walls' doing: no percentage then.
  const comparable = mode === "auto" || mode === "open";
  const change = comparable && baseAch ? (ach / baseAch - 1) * 100 : null;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-muted-foreground">
        Averaged over wind from every side.
      </p>
      <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
        <Row name="Fresh air" value={`${ach.toFixed(0)} changes / h`} />
        <Row
          name="Original plan"
          value={
            baseAch == null
              ? "…"
              : `${baseAch.toFixed(0)} / h${change == null ? "" : ` (${change >= 0 ? "+" : "−"}${Math.abs(change).toFixed(0)} %)`}`
          }
        />
        <Row name="Average breeze" value={`${breezeMs.toFixed(2)} m/s`} />
        <Row
          name={`Still air (under ${STILL_MS} m/s)`}
          value={`${Math.round(stillShare * 100)} % of floor`}
        />
      </dl>
    </div>
  );
}

/** Each room's temperature, and how far the aircons have got. */
function TempReadings({
  airflow,
  roomTemps,
}: {
  airflow: Airflow;
  roomTemps: RoomTemp[] | null;
}) {
  return (
    <div className="flex flex-col gap-2">
      {roomTemps && <p className="font-medium">Air, by room</p>}
      <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
        {roomTemps?.map((r, i) => (
          <Row
            key={i}
            name={r.aircon ? `${r.name} (aircon)` : r.name}
            value={`${r.tempC.toFixed(1)} °C`}
          />
        ))}
      </dl>
      <CoolingReadings air={airflow.current} />
    </div>
  );
}

function Row({ name, value }: { name: string; value: string }) {
  return (
    <>
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="text-right tabular-nums">{value}</dd>
    </>
  );
}
