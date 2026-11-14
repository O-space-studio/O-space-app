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
import { Slider } from "@/lib/ui/slider";
import { PRESET_IDS, PRESETS, type Priorities } from "../roomTypes";

const first = (v: number | readonly number[]) =>
  typeof v === "number" ? v : v[0];

const band = (score: number) =>
  score >= 0.75 ? "Great fit" : score >= 0.55 ? "Good fit" : "Could be better";

const CONCERNS = [
  {
    key: "visibility",
    part: "privacy",
    label: "Privacy & openness",
    hint: "Rooms are as private, or as open to the living room, as you want.",
    missing: "",
  },
  {
    key: "breeze",
    part: "air",
    label: "Fresh air",
    hint: "The breeze reaches every room, with few stuffy corners.",
    missing: "Working out the airflow…",
  },
  {
    key: "cool",
    part: "cool",
    label: "Staying cool",
    hint: "With the aircon on, rooms stay comfortably cool.",
    missing: "Add an aircon in 3D to see this.",
  },
] as const;

/**
 * How well the layout fits what the user wants: one score, what it's made
 * of, and how much each part matters to them. Moving a slider or picking a
 * lifestyle changes the score straight away, so the link is plain to see.
 */
export function FitCard({
  score,
  parts,
  priorities,
  onPriorities,
}: {
  score: number | null;
  parts: { privacy: number | null; air: number | null; cool: number | null };
  priorities: Priorities;
  onPriorities: (next: Priorities) => void;
}) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>How well your home fits you</CardTitle>
        <CardDescription>
          Based on what matters to you below. Change it and watch the score
          move.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {score == null ? (
          <p className="text-muted-foreground">Checking your layout…</p>
        ) : (
          <p className="flex items-baseline gap-2">
            <span className="text-3xl font-semibold tabular-nums">
              {Math.round(score * 100)}
            </span>
            <span className="text-muted-foreground">/ 100</span>
            <span className="ml-auto font-medium">{band(score)}</span>
          </p>
        )}

        {CONCERNS.map((c) => {
          const value = parts[c.part];
          return (
            <div key={c.key} className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-medium">{c.label}</span>
                <span className="tabular-nums text-muted-foreground">
                  {value == null ? "" : Math.round(value * 100)}
                </span>
              </div>
              {value == null ? (
                <p className="text-xs text-muted-foreground">{c.missing}</p>
              ) : (
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-[width]"
                    style={{ width: `${Math.round(value * 100)}%` }}
                  />
                </div>
              )}
              <p className="text-xs text-muted-foreground">{c.hint}</p>
              <div className="flex items-center gap-3">
                <span className="shrink-0 text-xs text-muted-foreground">
                  How much this matters
                </span>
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
              </div>
            </div>
          );
        })}

        <div className="flex flex-col gap-1.5">
          <span className="font-medium">Your lifestyle</span>
          <div className="flex flex-wrap gap-1.5">
            {PRESET_IDS.map((id) => (
              <Button
                key={id}
                size="sm"
                variant={priorities.preset === id ? "secondary" : "outline"}
                aria-pressed={priorities.preset === id}
                onClick={() => onPriorities(PRESETS[id].priorities)}
              >
                {PRESETS[id].label}
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {PRESETS[priorities.preset].note}
          </p>
        </div>

        <Link href="/quiz" className={buttonVariants()}>
          Next: pick your style
        </Link>
      </CardContent>
    </Card>
  );
}
