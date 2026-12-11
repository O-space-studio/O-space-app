"use client";

import { LampCeiling, Lightbulb, Trash2 } from "lucide-react";
import type { Dispatch } from "react";
import type { Light } from "@/lib/schema";
import { Button } from "@/lib/ui/button";
import { cn } from "@/lib/utils";
import { autoLights, TONES } from "../lights";
import type { RoomInfo } from "../roomTypes";
import { roomAtPoint, type Rooms } from "../rooms";
import type { Action } from "../state";
import type { Doc } from "../types";

const KINDS = {
  downlight: { name: "Downlight", Icon: Lightbulb },
  pendant: { name: "Pendant", Icon: LampCeiling },
} as const;

const TONE_IDS = Object.keys(TONES) as Light["tone"][];

/** Three buttons, one a tone: the one pressed is `tone`. */
function ToneButtons({
  tone,
  onTone,
  label,
}: {
  tone: Light["tone"] | null;
  onTone: (tone: Light["tone"]) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-1">
      {TONE_IDS.map((t) => (
        <button
          key={t}
          type="button"
          aria-pressed={tone === t}
          title={`${TONES[t].label}, ${TONES[t].kelvin}K`}
          onClick={() => onTone(t)}
          className={cn(
            // The room chips' look; a border so it also shows inside a white room box.
            "flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-sm hover:bg-muted",
            tone === t && "border-primary bg-muted",
          )}
        >
          <span
            aria-hidden="true"
            // The tone's own colour, the same in light and dark mode.
            style={{ backgroundColor: TONES[t].color }}
            className="size-3 rounded-full border"
          />
          {TONES[t].label}
        </button>
      ))}
    </div>
  );
}

/**
 * Ceiling lights, for how the rooms look by day, at sundown and at night.
 * Not sold. Pick a kind and tone, then click the floor under where each
 * hangs; or let them be placed by each room's use. Each room's lights can
 * be retoned together or removed one by one.
 */
export function LightsTab({
  doc,
  found,
  of,
  placing,
  onPlacing,
  tone,
  onTone,
  dispatch,
}: {
  doc: Doc;
  found: Rooms | null;
  /** What each of `found`'s rooms is, as Check & improve has it. */
  of: readonly (RoomInfo | null)[];
  placing: Light["type"] | null;
  onPlacing: (type: Light["type"] | null) => void;
  /** The tone new lights get. */
  tone: Light["tone"];
  onTone: (tone: Light["tone"]) => void;
  dispatch: Dispatch<Action>;
}) {
  const lights = doc.lights ?? [];
  const roomOf = (l: Light) => (found ? roomAtPoint(doc, found, l) : -1);
  const rooms = new Map<number, Light[]>();
  for (const l of lights) {
    const r = roomOf(l);
    rooms.set(r, [...(rooms.get(r) ?? []), l]);
  }
  const replaceAll = (next: Light[]) =>
    dispatch({
      type: "set-lights",
      lights: next.map(({ type, x, y, tone }) => ({ type, x, y, tone })),
    });
  return (
    <>
      <p className="mb-3 text-sm text-muted-foreground">
        {placing
          ? "Click the floor under each light. Tap the kind again to stop."
          : "Tap a kind, then the floor under where it hangs."}
      </p>
      <div className="mb-3 grid grid-cols-2 gap-2">
        {(Object.keys(KINDS) as Light["type"][]).map((type) => {
          const { name, Icon } = KINDS[type];
          return (
            <button
              key={type}
              type="button"
              aria-pressed={placing === type}
              onClick={() => onPlacing(placing === type ? null : type)}
              className={cn(
                "flex flex-col items-center gap-1.5 rounded-xl border border-transparent bg-card px-3 py-3 text-center text-sm hover:bg-muted",
                placing === type && "border-primary ring-1 ring-primary",
              )}
            >
              <Icon className="size-6" aria-hidden="true" />
              {name}
              <small className="text-muted-foreground">
                {lights.filter((l) => l.type === type).length} placed
              </small>
            </button>
          );
        })}
      </div>
      <p className="mb-1.5 text-sm text-muted-foreground">New lights</p>
      <div className="mb-4">
        <ToneButtons tone={tone} onTone={onTone} label="Tone of new lights" />
      </div>
      <Button
        variant="outline"
        className="mb-1.5 w-full"
        disabled={!found}
        onClick={() =>
          dispatch({
            type: "set-lights",
            lights: autoLights(
              doc,
              found!,
              found!.rooms.map((_, i) => of[i]?.type ?? null),
            ),
          })
        }
      >
        Place lights for me
      </Button>
      <p className="mb-4 text-xs text-muted-foreground">
        By each room&apos;s use and size: warm in bedrooms and the living room,
        warm white in the kitchen and study, cool in bathrooms.
        {lights.length > 0 && " Replaces the lights placed so far."}
      </p>

      <p className="mb-2 text-sm font-medium text-muted-foreground">
        On your ceilings · {lights.length}
      </p>
      {lights.length === 0 && (
        <p className="text-sm text-muted-foreground">None yet.</p>
      )}
      {[...rooms].map(([r, list]) => {
        const name = found?.rooms[r]?.name ?? "Outside the rooms";
        const tones = new Set(list.map((l) => l.tone));
        return (
          <section key={r} className="mb-3 rounded-xl bg-card p-3">
            <h4 className="mb-2 text-sm font-medium">{name}</h4>
            <ToneButtons
              tone={tones.size === 1 ? list[0].tone : null}
              onTone={(t) =>
                replaceAll(
                  lights.map((l) => (roomOf(l) === r ? { ...l, tone: t } : l)),
                )
              }
              label={`Tone of the lights in ${name}`}
            />
            <ul className="mt-2">
              {list.map((l) => {
                const { name: kind, Icon } = KINDS[l.type];
                return (
                  <li key={l.id} className="flex items-center gap-2 text-sm">
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
                    <span className="flex-1">
                      {kind}
                      <small className="ml-1.5 text-muted-foreground">
                        {TONES[l.tone].label}
                      </small>
                    </span>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${kind.toLowerCase()} in ${name}`}
                      onClick={() =>
                        dispatch({ type: "delete-light", id: l.id })
                      }
                    >
                      <Trash2 />
                    </Button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {lights.length > 0 && (
        <Button
          variant="ghost"
          className="w-full"
          onClick={() => replaceAll([])}
        >
          Remove all lights
        </Button>
      )}
    </>
  );
}
