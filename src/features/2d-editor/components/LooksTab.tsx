"use client";

import Image from "next/image";
import type { Dispatch } from "react";
import { updateJourney, useJourney } from "@/lib/journey";
import { LOOKS } from "@/lib/looks";
import { cn } from "@/lib/utils";
import { materialById } from "../schema";
import type { describeFound, Rooms } from "../rooms";
import type { RoomInfo } from "../roomTypes";
import type { Action } from "../state";
import type { Doc } from "../types";
import { StyleCard } from "./StyleCard";

/** A starting look: its three finishes side by side. */
function Swatches({ ids }: { ids: string[] }) {
  return (
    <span className="m-1.5 mb-2 flex h-[74px] overflow-hidden rounded-lg ring-1 ring-foreground/5">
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
                sizes="80px"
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
 * Your picks: the quiz's starting looks, each three real O.space finishes. Picking
 * one puts it on the walls you drew; the Walls tab fine-tunes from there.
 */
export function LooksTab({
  dispatch,
  doc,
  found,
  of,
  analysis,
}: {
  dispatch: Dispatch<Action>;
  doc: Doc;
  found: Rooms | null;
  of: readonly (RoomInfo | null)[];
  analysis: ReturnType<typeof describeFound>["analysis"] | null;
}) {
  const journey = useJourney();
  return (
    <>
      <StyleCard
        dispatch={dispatch}
        doc={doc}
        found={found}
        of={of}
        analysis={analysis}
      />
      <h3 className="mb-2.5 text-h4">Your picks</h3>
      <p className="mb-3 text-sm text-muted-foreground">
        Each look is three O.space finishes. Pick one to put it on the walls you
        drew, then change any wall in Walls.
      </p>
      <div
        role="group"
        aria-label="Starting look"
        className="grid min-h-0 flex-1 auto-rows-min grid-cols-2 gap-2.5 overflow-y-auto pr-2 pb-2"
      >
        {LOOKS.map((l) => {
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
                "relative flex flex-col overflow-hidden rounded-xl border bg-card pb-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                on ? "border-2 border-primary" : "hover:border-foreground/40",
              )}
            >
              <Swatches ids={[l.main, l.highlight, l.accent]} />
              <b className="px-2.5 text-sm font-medium">{l.name}</b>
              <small className="px-2.5 text-sm text-muted-foreground capitalize">
                {l.tags.join(" · ")}
              </small>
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
