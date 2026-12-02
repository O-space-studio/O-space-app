"use client";

import { TriangleAlert } from "lucide-react";
import Image from "next/image";
import { useMemo, useState, type Dispatch } from "react";
import { LOOKS } from "@/lib/looks";
import { useJourney } from "@/lib/journey";
import { Alert, AlertDescription } from "@/lib/ui/alert";
import { Button } from "@/lib/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/lib/ui/collapsible";
import { cn } from "@/lib/utils";
import { computeFaces, computeSurfaces, matchSurface } from "../faces";
import {
  DIRECTION_NAMES,
  finishElement,
  type Element,
  type Palace,
} from "../fengshui";
import { formatMetres, toMetres } from "../geometry";
import { CATALOGUE, materialById } from "../schema";
import type { Action } from "../state";
import type { Doc, Picked } from "../types";
import { gridFor } from "../airflow";
import { canFinish } from "../finishable";
import { buildScene, WHITE_PAINT } from "../walls3d";
import { ColourInput, PAINTS, Swatch } from "./pickers";

const price = (from: number | null) =>
  from === null ? "On request" : `from SGD ${from}/sqm`;

function Finish({
  id,
  on,
  onPick,
  suits,
  disabled,
}: {
  id: string;
  on: boolean;
  onPick: (id: string) => void;
  /** Nothing is selected to put it on. */
  disabled: boolean;
  /** Suits where the picked face is, by the feng shui lens. */
  suits: boolean;
}) {
  const m = materialById.get(id)!;
  const from = CATALOGUE.series[m.series]?.priceFrom ?? null;
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={() => onPick(id)}
      className={cn(
        "relative flex flex-col overflow-hidden rounded-xl border bg-card pb-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60",
        on ? "border-2 border-primary" : "enabled:hover:border-foreground/40",
      )}
    >
      <span
        className="m-1.5 mb-2 block h-[74px] overflow-hidden rounded-lg ring-1 ring-foreground/5"
        style={{ backgroundColor: m.color }}
      >
        <Image
          src={`/${m.swatch}`}
          alt=""
          width={160}
          height={74}
          className="size-full object-cover"
        />
      </span>
      <b className="px-2.5 text-sm font-medium">{m.name}</b>
      <small className="px-2.5 text-sm text-muted-foreground">
        {price(from)}
      </small>
      {suits && (
        <span
          aria-label="Suits this area"
          className="absolute top-2.5 left-2.5 size-2.5 rounded-full bg-emerald-500 ring-2 ring-white"
        />
      )}
      {on && (
        <span className="absolute top-2.5 right-2.5 flex size-5 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground">
          ✓
        </span>
      )}
    </button>
  );
}

/** A group of finishes that opens and closes, with a few colours showing while shut. */
function Group({
  title,
  note,
  ids,
  current,
  onPick,
  open,
  marked,
  disabled,
}: {
  title: string;
  note: string;
  ids: string[];
  current: string | null;
  onPick: (id: string) => void;
  /** Whether it's open to start with; a change opens or closes it again. */
  open: boolean;
  /** Finishes in these elements get a dot. */
  marked: Element[];
  disabled: boolean;
}) {
  const preview = ids.slice(0, 4).map((id) => materialById.get(id)!.color);
  return (
    <Collapsible key={String(open)} defaultOpen={open} className="border-b">
      <CollapsibleTrigger className="gap-2.5 py-3 text-sm font-semibold">
        <span className="flex flex-1 flex-col">
          {title}
          <small className="text-sm font-normal text-muted-foreground">
            {ids.length} finishes · {note}
          </small>
        </span>
        <span className="flex items-center gap-1 group-data-panel-open/collapsible-trigger:hidden">
          {preview.map((c, i) => (
            <u
              key={i}
              className="block size-[18px] rounded-full border no-underline"
              style={{ backgroundColor: c }}
            />
          ))}
        </span>
      </CollapsibleTrigger>
      {/* Kept findable by the browser's find-in-page while closed. */}
      <CollapsibleContent hiddenUntilFound>
        <div className="grid grid-cols-2 gap-2.5 pb-3.5">
          {ids.map((id) => (
            <Finish
              key={id}
              id={id}
              on={id === current}
              onPick={onPick}
              suits={marked.includes(finishElement(id))}
              disabled={disabled}
            />
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * Wall finishes. They go on the faces picked in the 3D view (shift-click adds
 * more), or on every finishable wall when none is picked: walls the user
 * drew, and the plan's own walls facing into the home. A door picked in the
 * view takes a finish too.
 */
export function WallsTab({
  doc,
  picked,
  onPick,
  dispatch,
  suggest = null,
}: {
  doc: Doc;
  picked: Picked;
  onPick: (picked: Picked) => void;
  dispatch: Dispatch<Action>;
  /** From the feng shui lens: the elements that suit where the picked face is. */
  suggest?: { palace: Palace; elements: Element[]; reason: string } | null;
}) {
  const journey = useJourney();
  const [query, setQuery] = useState("");
  const stale = useMemo(() => buildScene(doc)?.stale ?? 0, [doc]);
  // Every face that can take a finish: walls the user drew, and the plan's
  // own walls on the side facing into the home.
  const grid = useMemo(() => gridFor(doc), [doc]);
  const all = useMemo(
    () =>
      computeSurfaces(doc, computeFaces(doc)).filter((s) =>
        canFinish(doc, s, grid),
      ),
    [doc, grid],
  );
  const chosen =
    picked?.kind === "face"
      ? picked.surfaces.filter((s) => canFinish(doc, s, grid))
      : [];
  const blocked = picked?.kind === "face" && chosen.length === 0;
  const door =
    picked?.kind === "opening"
      ? doc.openings.find((o) => o.id === picked.id && o.type === "door")
      : undefined;
  // Only the faces picked: with none picked, a finish goes nowhere.
  const targets = chosen;
  const none = !door && chosen.length === 0;

  const used = door
    ? [door.finish ?? null]
    : targets.map(
        (t) =>
          doc.surfaces.find((s) => matchSurface(s, [t]))?.finishes[0]
            ?.material ?? null,
      );
  const current =
    used.length > 0 && used.every((u) => u === used[0]) ? used[0] : null;

  const apply = (material: string | null) => {
    if (door) dispatch({ type: "set-door-finish", id: door.id, material });
    else if (targets.length) {
      dispatch({ type: "paint-surfaces", places: targets, material });
    }
  };

  const look = LOOKS.find((l) => l.id === journey.look);
  const picks = look ? [look.main, look.highlight, look.accent] : [];
  const q = query.trim().toLowerCase();
  const match = (id: string) =>
    !q || materialById.get(id)!.name.toLowerCase().includes(q);
  const groups = [
    ...(picks.length
      ? [
          {
            id: "picks",
            // "Your picks" is the tab where the look is chosen.
            title: "Picked for your look",
            note: `From ${look!.name}`,
            ids: picks,
          },
        ]
      : []),
    ...Object.entries(CATALOGUE.series).map(([id, s]) => ({
      id,
      title: s.label,
      note: price(s.priceFrom),
      ids: CATALOGUE.materials.filter((m) => m.series === id).map((m) => m.id),
    })),
  ]
    .map((g) => ({ ...g, ids: g.ids.filter(match) }))
    .filter((g) => g.ids.length > 0);

  const paint = doc.wallPaint ?? WHITE_PAINT;
  const applying = door
    ? `Door, ${formatMetres(toMetres(doc.scale!, door.width))} wide`
    : chosen.length
      ? chosen.length === all.length && all.length > 1
        ? "All walls"
        : chosen.length === 1
          ? "1 wall face"
          : `${chosen.length} wall faces`
      : "No walls selected";

  return (
    <>
      <h3 className="mb-2.5 text-h4">
        {door ? "Door finish" : "Wall finishes"}
      </h3>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search all finishes"
        aria-label="Search finishes"
        className="w-full rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
      />
      <div className="mt-2 mb-0.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <span>
          Applying to: <b className="text-foreground">{applying}</b>
        </span>
        <span className="flex gap-3">
          {all.length > 0 && chosen.length < all.length && !door && (
            <button
              type="button"
              className="underline"
              onClick={() => onPick({ kind: "face", surfaces: all })}
            >
              Select all
            </button>
          )}
          {picked && (
            <button
              type="button"
              className="underline"
              onClick={() => onPick(null)}
            >
              {door ? "Deselect" : "Deselect all"}
            </button>
          )}
        </span>
      </div>
      {none && all.length > 0 && !blocked && (
        <p className="py-2 text-sm text-muted-foreground">
          Click a wall in the 3D view to choose it, or Select all. Shift-click
          to add more walls; click a chosen wall again to deselect it.
        </p>
      )}
      {!door && all.length === 0 && (
        <p className="py-2 text-sm text-muted-foreground">
          There are no walls to finish yet. Set up your plan in the editor, then
          come back to finish its walls.
        </p>
      )}
      {suggest && !door && chosen.length > 0 && (
        <p className="py-2 text-sm text-muted-foreground">
          <span className="mr-1 inline-block size-2 rounded-full bg-emerald-500" />
          Dotted finishes suit the{" "}
          {DIRECTION_NAMES[suggest.palace].toLowerCase()} area this year.{" "}
          {suggest.reason}
        </p>
      )}
      {blocked && (
        <p className="py-2 text-sm text-muted-foreground">
          That side of the wall faces outside your home, so it can&apos;t take a
          finish. Pick a wall facing into a room.
        </p>
      )}
      <div>
        {door && (
          <Button
            variant={current ? "outline" : "secondary"}
            size="sm"
            className="mt-2"
            aria-pressed={!current}
            onClick={() => apply(null)}
          >
            Painted white
          </Button>
        )}
        {(door || all.length > 0) &&
          groups.map((g) => (
            <Group
              key={g.id}
              title={g.title}
              note={g.note}
              ids={g.ids}
              current={current}
              onPick={apply}
              open={g.id === "picks" || !!q}
              marked={
                !door && chosen.length > 0 ? (suggest?.elements ?? []) : []
              }
              disabled={none}
            />
          ))}
        {!door && chosen.length > 0 && current && (
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => apply(null)}
          >
            Remove finish
          </Button>
        )}
        {/* Wall paint isn't a door option. */}
        {!door && (
          <div className="mt-4 flex flex-col gap-1.5 pb-4">
            <p className="text-sm font-medium text-muted-foreground">
              Paint on bare walls
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              {PAINTS.map((p) => (
                <Swatch
                  key={p.color}
                  name={p.name}
                  color={p.color}
                  on={paint === p.color}
                  onClick={() =>
                    dispatch({ type: "set-wall-paint", color: p.color })
                  }
                />
              ))}
              <ColourInput
                key={paint}
                value={paint}
                label="Wall paint colour"
                onPick={(color) => dispatch({ type: "set-wall-paint", color })}
              />
            </div>
          </div>
        )}
        {stale > 0 && (
          <Alert>
            <TriangleAlert />
            <AlertDescription>
              {stale} finished face{stale > 1 ? "s have" : " has"} changed since{" "}
              {stale > 1 ? "they were" : "it was"} finished, so{" "}
              {stale > 1 ? "they aren't" : "it isn't"} shown. Pick{" "}
              {stale > 1 ? "them" : "it"} again.
            </AlertDescription>
          </Alert>
        )}
      </div>
    </>
  );
}
