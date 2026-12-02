"use client";

import { X } from "lucide-react";
import type { Dispatch } from "react";
import { Button } from "@/lib/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import type { Action } from "../state";
import type { Doc, Picked } from "../types";

const STOPS = [
  { label: "Closed", open: 0 },
  { label: "Half", open: 0.5 },
  { label: "Open", open: 1 },
];

/** How far the door or window clicked in the 3D view is open, floating over it. */
export function OpeningCard({
  doc,
  open,
  picked,
  dispatch,
  onClose,
}: {
  doc: Doc;
  /** How far open each opening is now, defaults included. */
  open: Map<string, number>;
  picked: Picked;
  dispatch: Dispatch<Action>;
  onClose: () => void;
}) {
  const opening =
    picked?.kind === "opening"
      ? doc.openings.find((o) => o.id === picked.id)
      : undefined;
  const now = opening ? (open.get(opening.id) ?? 1) : 1;
  if (!opening) return null;
  const set = (value: number | null) =>
    dispatch({ type: "set-opening-open", id: opening.id, open: value });
  const what = opening.type === "door" ? "Door" : "Window";
  const stop = STOPS.find((s) => s.open === now);
  const auto = opening.open === undefined;

  return (
    <Card size="sm" className="absolute top-3 right-3 z-10 shadow-md">
      <CardHeader>
        <CardTitle>{what}</CardTitle>
        <CardAction>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close"
            onClick={onClose}
          >
            <X />
          </Button>
        </CardAction>
        {/* The pressed button says the state; only say what it can't. */}
        {auto && now === 0 ? (
          <CardDescription>
            Closed by default: this room has an aircon.
          </CardDescription>
        ) : (
          !stop && (
            // An in-between amount saved earlier has no button.
            <CardDescription>{Math.round(now * 100)}% open</CardDescription>
          )
        )}
      </CardHeader>
      <CardContent className="flex items-center justify-between gap-2">
        <ToggleGroup
          variant="outline"
          size="sm"
          aria-label={`How far the ${what.toLowerCase()} is open`}
          value={stop ? [stop.label] : []}
          onValueChange={(v) => {
            const next = STOPS.find((s) => s.label === v[0]);
            if (next) set(next.open);
          }}
        >
          {STOPS.map((s) => (
            <ToggleGroupItem key={s.label} value={s.label}>
              {s.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {!auto && (
          <Button variant="link" size="sm" onClick={() => set(null)}>
            Reset
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
