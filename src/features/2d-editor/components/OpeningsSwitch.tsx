"use client";

import type { Dispatch } from "react";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import type { OpeningsMode } from "../openings";
import type { Action } from "../state";

const CHOICES = {
  auto: { label: "Auto", open: null },
  open: { label: "All open", open: 1 },
  closed: { label: "All closed", open: 0 },
};

const MODE_NOTES: Record<OpeningsMode, string> = {
  auto: "Closed in rooms with an aircon that is turned on, and opened otherwise.",
  open: "Every door and window is open.",
  closed: "Every door and window is closed.",
  custom: "Custom: some were set one by one.",
};

/** Open or close every door and window at once. */
export function OpeningsSwitch({
  mode,
  dispatch,
}: {
  mode: OpeningsMode;
  dispatch: Dispatch<Action>;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="font-medium">Doors and windows</p>
      <ToggleGroup
        value={mode === "custom" ? [] : [mode]}
        onValueChange={(v) => {
          const next = v[0] as keyof typeof CHOICES | undefined;
          if (next) {
            dispatch({ type: "set-all-openings", open: CHOICES[next].open });
          }
        }}
        aria-label="Doors and windows"
        variant="outline"
        className="w-full"
      >
        {Object.entries(CHOICES).map(([id, choice]) => (
          <ToggleGroupItem key={id} value={id} size="sm" className="flex-1">
            {choice.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <p className="text-muted-foreground">{MODE_NOTES[mode]}</p>
    </div>
  );
}
