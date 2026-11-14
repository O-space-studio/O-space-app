"use client";

import { Button } from "@/lib/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import { Label } from "@/lib/ui/label";
import { Switch } from "@/lib/ui/switch";
import { WINDS, type Wind } from "../airflow";
import type { Isovist } from "../isovist";

export type Overlay = "privacy" | "openness" | "airflow" | "coolness" | "none";

const OVERLAYS: {
  id: Overlay;
  label: string;
  about: string;
  /** What blue and red mean. */
  ends: [string, string] | null;
}[] = [
  {
    id: "privacy",
    label: "Privacy",
    about: "What visitors can see from the front door and the living room.",
    ends: ["Out of sight", "In view"],
  },
  {
    id: "openness",
    label: "Openness",
    about: "Where you can see the most of your home. Red spots feel spacious.",
    ends: ["Tucked away", "Feels spacious"],
  },
  {
    id: "airflow",
    label: "Airflow",
    about: "Where the breeze goes when the windows are open.",
    ends: ["Still air", "Strong breeze"],
  },
  {
    id: "coolness",
    label: "Coolness",
    about: "How cool each spot stays with the aircon on.",
    ends: ["Cool", "Warm"],
  },
  { id: "none", label: "Off", about: "Just the plan.", ends: null },
];

const WIND_NAME: Record<Wind, string> = {
  N: "North",
  E: "East",
  S: "South",
  W: "West",
};

/**
 * What to show on the plan, in plain words: what visitors can see, where it
 * feels open, where the breeze goes. Plus what can be seen from where the
 * user clicked.
 */
export function PlanViewCard({
  overlay,
  onOverlay,
  hasCool,
  wind,
  onWind,
  arrows,
  onArrows,
  isovist,
  homeM2,
}: {
  overlay: Overlay;
  onOverlay: (overlay: Overlay) => void;
  hasCool: boolean;
  wind: Wind;
  onWind: (wind: Wind) => void;
  arrows: boolean;
  onArrows: (on: boolean) => void;
  isovist: Isovist | null;
  /** The home's floor area, for "about 40 % of your home". */
  homeM2: number;
}) {
  const shown = OVERLAYS.find((o) => o.id === overlay)!;
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>See it on your plan</CardTitle>
        <CardDescription>
          Click anywhere on the plan to see what you&rsquo;d see standing there.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {isovist && (
          <p>
            From here you can see{" "}
            <span className="font-medium tabular-nums">
              {isovist.areaM2.toFixed(0)} m²
            </span>
            {homeM2 > 0 && (
              <>
                , about{" "}
                <span className="font-medium tabular-nums">
                  {Math.min(100, Math.round((isovist.areaM2 / homeM2) * 100))} %
                </span>{" "}
                of your home
              </>
            )}
            . Furthest view{" "}
            <span className="tabular-nums">
              {isovist.maxRadialM.toFixed(1)} m
            </span>
            .
          </p>
        )}
        <div className="flex flex-wrap gap-1.5">
          {OVERLAYS.map((o) => (
            <Button
              key={o.id}
              size="sm"
              variant={overlay === o.id ? "secondary" : "outline"}
              aria-pressed={overlay === o.id}
              disabled={o.id === "coolness" && !hasCool}
              title={
                o.id === "coolness" && !hasCool
                  ? "Add an aircon in 3D to see this"
                  : undefined
              }
              onClick={() => onOverlay(o.id)}
            >
              {o.label}
            </Button>
          ))}
        </div>
        <p className="text-muted-foreground">{shown.about}</p>
        {shown.ends && (
          <div className="flex flex-col gap-1">
            <div className="h-2 rounded-full bg-linear-to-r from-blue-600 via-green-500 to-red-600 opacity-80" />
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{shown.ends[0]}</span>
              <span>{shown.ends[1]}</span>
            </div>
          </div>
        )}
        {overlay === "airflow" && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">Breeze comes from</span>
              <div className="flex rounded-lg border p-0.5">
                {(Object.keys(WINDS) as Wind[]).map((id) => (
                  <Button
                    key={id}
                    variant={wind === id ? "secondary" : "ghost"}
                    size="sm"
                    aria-pressed={wind === id}
                    aria-label={WIND_NAME[id]}
                    onClick={() => onWind(id)}
                  >
                    {id}
                  </Button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id="wind-arrows"
                checked={arrows}
                onCheckedChange={onArrows}
              />
              <Label htmlFor="wind-arrows">Show wind arrows</Label>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
