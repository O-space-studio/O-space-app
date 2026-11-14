"use client";

import type { ReactNode } from "react";
import { Separator } from "@/lib/ui/separator";
import { Slider } from "@/lib/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import {
  PRESET_IDS,
  PRESETS,
  type PresetId,
  type Priorities,
} from "../../roomTypes";

const first = (v: number | readonly number[]) =>
  typeof v === "number" ? v : v[0];

const CONCERNS = [
  {
    key: "visibility",
    label: "Privacy & openness",
    hint: "Rooms as private, or as open to the living room, as you want.",
  },
  {
    key: "breeze",
    label: "Fresh air",
    hint: "The breeze reaches every room, with few stuffy corners.",
  },
  {
    key: "cool",
    label: "Staying cool",
    hint: "With the aircon on, rooms stay comfortably cool.",
  },
] as const;

/**
 * What matters to the user: a lifestyle to start from, and how much each
 * concern counts. The score on the plan moves as these change.
 */
export function PrefsTab({
  priorities,
  onPriorities,
  panels,
}: {
  priorities: Priorities;
  onPriorities: (next: Priorities) => void;
  /** The panel count card, shown underneath. */
  panels: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 text-sm">
      <section className="flex flex-col gap-2">
        <h3 className="font-medium">Your lifestyle</h3>
        <ToggleGroup
          value={[priorities.preset]}
          onValueChange={(v) =>
            v[0] && onPriorities(PRESETS[v[0] as PresetId].priorities)
          }
          aria-label="Your lifestyle"
          className="flex-wrap"
        >
          {PRESET_IDS.map((id) => (
            <ToggleGroupItem key={id} value={id} size="sm">
              {PRESETS[id].label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <p className="text-xs text-muted-foreground">
          {PRESETS[priorities.preset].note}
        </p>
      </section>
      <Separator />
      <section className="flex flex-col gap-3">
        <h3 className="font-medium">How much each matters</h3>
        {CONCERNS.map((c) => (
          <div key={c.key} className="flex flex-col gap-1.5">
            <span>{c.label}</span>
            <Slider
              aria-label={`How much ${c.label.toLowerCase()} matters`}
              min={0}
              max={1}
              step={0.05}
              value={[priorities[c.key]]}
              onValueChange={(v) =>
                onPriorities({ ...priorities, [c.key]: first(v) })
              }
            />
            <p className="text-xs text-muted-foreground">{c.hint}</p>
          </div>
        ))}
      </section>
      <Separator />
      {panels}
    </div>
  );
}
