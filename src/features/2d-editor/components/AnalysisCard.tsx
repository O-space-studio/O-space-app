"use client";

import Link from "next/link";
import { Button, buttonVariants } from "@/lib/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import { AIRCON_C, OUTDOOR_C, WINDS, type Wind } from "../airflow";
import type { RoomScore } from "../analysis";
import type { Isovist } from "../isovist";

export type Overlay = "visibility" | "breeze" | "temp" | "none";

const OVERLAYS: [Overlay, string][] = [
  ["visibility", "Visibility"],
  ["breeze", "Breeze"],
  ["temp", "Temperature"],
  ["none", "None"],
];

const m2 = (x: number) => `${x.toFixed(1)} m²`;

/**
 * The Analyse step: what can be seen from the eye, a heatmap across the
 * plan, and how each room scores on sight and air, rolled into one number
 * for comparing layouts.
 */
export function AnalysisCard({
  overlay,
  onOverlay,
  hasTemp,
  wind,
  onWind,
  isovist,
  scores,
  score,
}: {
  overlay: Overlay;
  onOverlay: (overlay: Overlay) => void;
  hasTemp: boolean;
  wind: Wind;
  onWind: (wind: Wind) => void;
  isovist: Isovist | null;
  scores: RoomScore[] | null;
  score: number | null;
}) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Analyse</CardTitle>
        <CardDescription>
          Click the floor to see what can be seen from there. Drag your own
          walls and watch the views and the air change.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">Show</span>
          <div className="flex flex-wrap rounded-lg border p-0.5">
            {OVERLAYS.map(([id, label]) => (
              <Button
                key={id}
                variant={overlay === id ? "secondary" : "ghost"}
                size="sm"
                aria-pressed={overlay === id}
                disabled={id === "temp" && !hasTemp}
                onClick={() => onOverlay(id)}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {overlay === "visibility"
            ? "Blue sees least of the home, red sees most."
            : overlay === "breeze"
              ? "Blue still to red fastest."
              : overlay === "temp"
                ? `Blue ${AIRCON_C} °C to red ${OUTDOOR_C} °C.`
                : "No heatmap."}
        </p>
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

        {isovist && (
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
            <dt className="text-muted-foreground">Seen from the eye</dt>
            <dd className="text-right font-medium tabular-nums">
              {m2(isovist.areaM2)}
            </dd>
            <dt className="text-muted-foreground">Furthest view</dt>
            <dd className="text-right tabular-nums">
              {isovist.maxRadialM.toFixed(1)} m
            </dd>
            <dt className="text-muted-foreground">Compactness</dt>
            <dd className="text-right tabular-nums">
              {isovist.compactness.toFixed(2)}
            </dd>
          </dl>
        )}

        {!scores ? (
          <p className="text-muted-foreground">Analysing…</p>
        ) : (
          <>
            <table className="w-full text-right tabular-nums">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="text-left font-normal">Room</th>
                  <th className="font-normal">Floor</th>
                  <th className="font-normal">Seen</th>
                  <th className="font-normal">Breeze</th>
                </tr>
              </thead>
              <tbody>
                {scores.map((s) => (
                  <tr key={s.room}>
                    <td className="text-left">{s.room + 1}</td>
                    <td>{m2(s.areaM2)}</td>
                    <td>{m2(s.visibleAreaM2)}</td>
                    <td>
                      {s.breezeMs == null ? "…" : `${s.breezeMs.toFixed(2)}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {score != null && (
              <dl className="grid grid-cols-[1fr_auto] gap-x-3">
                <dt className="text-muted-foreground">Layout score</dt>
                <dd className="text-right font-medium tabular-nums">
                  {Math.round(score * 100)} / 100
                </dd>
              </dl>
            )}
            <p className="text-xs text-muted-foreground">
              The score weighs how much of the home each room takes in, and how
              well its air moves. Use it to compare one layout with another.
            </p>
          </>
        )}
        <Link href="/quiz" className={buttonVariants()}>
          Next: style quiz
        </Link>
      </CardContent>
    </Card>
  );
}
