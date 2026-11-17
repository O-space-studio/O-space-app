"use client";

import { useState, type Dispatch } from "react";
import { Button } from "@/lib/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import { Slider } from "@/lib/ui/slider";
import type { Action } from "../state";
import type { Doc, Picked } from "../types";

const STOPS = [
  { label: "Shut", open: 0 },
  { label: "Half", open: 0.5 },
  { label: "Open", open: 1 },
];

/** How far the door or window clicked in the 3D view is open. */
export function OpeningCard({
  doc,
  open,
  picked,
  dispatch,
}: {
  doc: Doc;
  /** How far open each opening is now, defaults included. */
  open: Map<string, number>;
  picked: Picked;
  dispatch: Dispatch<Action>;
}) {
  const opening =
    picked?.kind === "opening"
      ? doc.openings.find((o) => o.id === picked.id)
      : undefined;
  const now = opening ? (open.get(opening.id) ?? 1) : 1;
  // While dragging, before it's set: one undo step and one airflow run per drag.
  const [dragging, setDragging] = useState<number | null>(null);
  if (!opening) return null;
  const set = (value: number | null) =>
    dispatch({ type: "set-opening-open", id: opening.id, open: value });
  const shown = dragging ?? now;
  const what = opening.type === "door" ? "Door" : "Window";

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{what}</CardTitle>
        <CardDescription>
          {Math.round(shown * 100)} % open
          {opening.open === undefined &&
            (now === 0
              ? ", shut by default: its room has an aircon."
              : ", open by default.")}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Slider
          aria-label={`${what} open`}
          min={0}
          max={1}
          step={0.05}
          value={[shown]}
          onValueChange={(v) => setDragging(Array.isArray(v) ? v[0] : v)}
          onValueCommitted={(v) => {
            setDragging(null);
            set(Array.isArray(v) ? v[0] : v);
          }}
        />
        <div className="flex gap-1.5">
          {STOPS.map((s) => (
            <Button
              key={s.label}
              variant={now === s.open ? "secondary" : "outline"}
              size="sm"
              aria-pressed={now === s.open}
              onClick={() => set(s.open)}
            >
              {s.label}
            </Button>
          ))}
          <Button
            variant="ghost"
            size="sm"
            disabled={opening.open === undefined}
            onClick={() => set(null)}
          >
            Default
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
