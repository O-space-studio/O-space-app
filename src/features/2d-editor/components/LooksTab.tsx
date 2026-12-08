"use client";

import Image from "next/image";
import type { Dispatch } from "react";
import { updateJourney, useJourney } from "@/lib/journey";
import { rank } from "@/lib/rank";
import { cn } from "@/lib/utils";
import { materialById } from "../schema";
import type { Action } from "../state";

/** A starting look: its three finishes side by side. */
export function Swatches({ ids }: { ids: string[] }) {
  return (
    <span className="m-1.5 mb-2 flex h-12 overflow-hidden rounded-lg ring-1 ring-foreground/5">
      {ids.map((id) => {
        const m = materialById.get(id);
        return (
          <span
            key={id}
            className="relative flex-1"
            style={{ backgroundColor: m?.color }}
          >
            {m && (
              <Image
                src={`/${m.swatch}`}
                alt=""
                fill
                sizes="40px"
                className="object-cover"
              />
            )}
          </span>
        );
      })}
    </span>
  );
}

/**
 * Your picks: the quiz's three looks, shown in the Walls tab. Picking one puts it
 * on the walls you drew; its finishes below fine-tune from there.
 */
export function LooksTab({ dispatch }: { dispatch: Dispatch<Action> }) {
  const journey = useJourney();
  return (
    <>
      <h4 className="mb-2 text-h4">Your picks</h4>
      <div
        role="group"
        aria-label="Starting look"
        className="grid grid-cols-3 gap-2"
      >
        {rank(journey.quiz).map((l) => {
          const on = journey.look === l.id;
          return (
            <button
              key={l.id}
              type="button"
              aria-pressed={on}
              onClick={() => {
                dispatch({ type: "apply-look", lookId: l.id });
                updateJourney((j) => ({ ...j, look: l.id }));
              }}
              className={cn(
                "relative flex flex-col overflow-hidden rounded-xl border border-transparent bg-muted/50 pb-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                on ? "border-primary ring-1 ring-primary" : "hover:bg-muted",
              )}
            >
              <Swatches ids={[l.main, l.highlight, l.accent]} />
              <b className="px-2 text-sm font-medium">{l.name}</b>
              {on && (
                <span className="absolute top-2.5 right-2.5 flex size-5 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground">
                  ✓
                </span>
              )}
            </button>
          );
        })}
      </div>
    </>
  );
}
