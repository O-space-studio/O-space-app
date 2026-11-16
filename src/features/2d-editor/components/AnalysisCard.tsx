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
import type { Isovist } from "../isovist";
import { PRESETS, type PresetId } from "../roomTypes";

export type Overlay = "visibility" | "exposure" | "breeze" | "temp" | "none";

const OVERLAYS: [Overlay, string][] = [
  ["visibility", "Views"],
  ["exposure", "Seen from living"],
  ["breeze", "Breeze"],
  ["temp", "Temperature"],
  ["none", "None"],
];

const LEGEND: Record<Overlay, string> = {
  visibility: "Blue sees least of the home, red sees most.",
  exposure:
    "Red can be seen from the front door or the living room; blue can't.",
  breeze: "Blue still to red fastest.",
  temp: `Blue ${AIRCON_C} °C to red ${OUTDOOR_C} °C.`,
  none: "No heatmap.",
};

/**
 * The Analyse step: what can be seen from the eye, a heatmap across the
 * plan, and the layout score for what the user wants.
 */
export function AnalysisCard({
  overlay,
  onOverlay,
  hasTemp,
  wind,
  onWind,
  isovist,
  score,
  preset,
}: {
  overlay: Overlay;
  onOverlay: (overlay: Overlay) => void;
  hasTemp: boolean;
  wind: Wind;
  onWind: (wind: Wind) => void;
  isovist: Isovist | null;
  score: number | null;
  preset: PresetId;
}) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Analyse</CardTitle>
        <CardDescription>
          Click the floor to see what can be seen from there. Click a
          room&rsquo;s name to say what it&rsquo;s for. Drag your own walls and
          watch the score change.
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
        <p className="text-xs text-muted-foreground">{LEGEND[overlay]}</p>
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
              {isovist.areaM2.toFixed(1)} m²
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

        {score == null ? (
          <p className="text-muted-foreground">Analysing…</p>
        ) : (
          <dl className="grid grid-cols-[1fr_auto] gap-x-3">
            <dt className="text-muted-foreground">
              Layout score{" "}
              <span className="text-xs">for {PRESETS[preset].label}</span>
            </dt>
            <dd className="text-right font-medium tabular-nums">
              {Math.round(score * 100)} / 100
            </dd>
          </dl>
        )}
        <Link href="/quiz" className={buttonVariants()}>
          Next: style quiz
        </Link>
      </CardContent>
    </Card>
  );
}
