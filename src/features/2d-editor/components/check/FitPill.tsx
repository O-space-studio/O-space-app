"use client";

import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/lib/ui/popover";
import { Progress, ProgressLabel, ProgressValue } from "@/lib/ui/progress";
import { PRESETS, type PresetId } from "../../roomTypes";

export const band = (score: number) =>
  score >= 0.75 ? "Great fit" : score >= 0.55 ? "Good fit" : "Could be better";

const PARTS = [
  { key: "privacy", label: "Privacy & openness", missing: "" },
  { key: "air", label: "Fresh air", missing: "Working out the airflow…" },
  {
    key: "cool",
    label: "Staying cool",
    missing: "Add an aircon in 3D to see this",
  },
] as const;

/**
 * The home's fit score, floating on the plan. Clicking it shows what it's
 * made of; what to do about it is in the Improve tab.
 */
export function FitPill({
  score,
  parts,
  preset,
}: {
  score: number | null;
  parts: { privacy: number | null; air: number | null; cool: number | null };
  preset: PresetId;
}) {
  return (
    <Popover>
      <PopoverTrigger
        className="flex items-baseline gap-2 rounded-full bg-background/95 px-3.5 py-1.5 text-sm shadow-sm ring-1 ring-foreground/10 backdrop-blur hover:bg-background"
        aria-label="How well your home fits you"
      >
        <span className="text-muted-foreground">Home fit</span>
        {score == null ? (
          <span className="text-muted-foreground">…</span>
        ) : (
          <>
            <span className="text-base font-semibold tabular-nums">
              {Math.round(score * 100)}
            </span>
            <span className="text-muted-foreground">/ 100 · {band(score)}</span>
          </>
        )}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80">
        <PopoverHeader>
          <PopoverTitle>How well your home fits you</PopoverTitle>
          <PopoverDescription>
            For &ldquo;{PRESETS[preset].label}&rdquo;. See the Improve tab for
            what to change, and Preferences for what matters to you.
          </PopoverDescription>
        </PopoverHeader>
        <div className="flex flex-col gap-3">
          {PARTS.map((p) => {
            const value = parts[p.key];
            return value == null ? (
              <div key={p.key} className="flex flex-col gap-0.5 text-sm">
                <span className="font-medium">{p.label}</span>
                <span className="text-xs text-muted-foreground">
                  {p.missing}
                </span>
              </div>
            ) : (
              <Progress key={p.key} value={Math.round(value * 100)}>
                <ProgressLabel>{p.label}</ProgressLabel>
                <ProgressValue className="ml-auto" />
              </Progress>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
