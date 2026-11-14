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
import { Slider } from "@/lib/ui/slider";
import { PRESET_IDS, PRESETS, type Priorities } from "../roomTypes";

const first = (v: number | readonly number[]) =>
  typeof v === "number" ? v : v[0];

const SLIDERS: [Exclude<keyof Priorities, "preset">, string][] = [
  ["visibility", "Privacy and views"],
  ["breeze", "Fresh air"],
  ["cool", "Staying cool"],
];

/**
 * What the user wants from the home overall: a preset to start from, and
 * how much each concern counts. Per-room wishes are set on the rooms.
 */
export function PreferencesCard({
  priorities,
  onChange,
}: {
  priorities: Priorities;
  onChange: (next: Priorities) => void;
}) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>What matters to you</CardTitle>
        <CardDescription>
          A starting point for every room. Rooms you set yourself keep your
          choice.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <div className="flex flex-wrap gap-1.5">
          {PRESET_IDS.map((id) => (
            <Button
              key={id}
              variant={priorities.preset === id ? "secondary" : "outline"}
              size="sm"
              aria-pressed={priorities.preset === id}
              onClick={() => onChange(PRESETS[id].priorities)}
            >
              {PRESETS[id].label}
            </Button>
          ))}
        </div>
        {SLIDERS.map(([key, label]) => (
          <div key={key} className="flex flex-col gap-1.5">
            <Label>{label}</Label>
            <Slider
              aria-label={label}
              min={0}
              max={1}
              step={0.05}
              value={[priorities[key]]}
              onValueChange={(v) =>
                onChange({ ...priorities, [key]: first(v) })
              }
            />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
