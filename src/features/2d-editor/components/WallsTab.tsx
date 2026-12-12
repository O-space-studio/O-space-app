"use client";

import { EllipsisVertical, Search, TriangleAlert, X } from "lucide-react";
import Image from "next/image";
import { useMemo, useState, type Dispatch } from "react";
import { LOOKS, ROLE_LABEL, ROLES } from "@/lib/looks";
import { useJourney } from "@/lib/journey";
import { Alert, AlertDescription } from "@/lib/ui/alert";
import { Button } from "@/lib/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/lib/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/lib/ui/dropdown-menu";
import { Input } from "@/lib/ui/input";
import { cn } from "@/lib/utils";
import { computeFaces, computeSurfaces, matchSurface } from "../faces";
import {
  DIRECTION_NAMES,
  finishElement,
  type Element,
  type Palace,
} from "../fengshui";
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
  role,
}: {
  id: string;
  on: boolean;
  onPick: (id: string) => void;
  /** Nothing is selected to put it on. */
  disabled: boolean;
  /** Suits where the picked face is, by the feng shui lens. */
  suits: boolean;
  /** Its job in the look; also lays it out as a slim row. */
  role?: string;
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
        "relative flex overflow-hidden rounded-xl border border-transparent bg-card text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60",
        role ? "items-center gap-2.5 p-1.5 pr-9" : "flex-col pb-2",
        on ? "border-primary ring-1 ring-primary" : "enabled:hover:bg-muted",
      )}
    >
      <span
        className={cn(
          "block overflow-hidden rounded-lg ring-1 ring-foreground/5",
          role ? "size-11 shrink-0" : "m-1.5 mb-2 h-[74px]",
        )}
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
      <span className={cn("flex min-w-0 flex-col", !role && "px-2.5")}>
        <b className="text-sm font-medium">{m.name}</b>
        <small
          className={cn("text-muted-foreground", role ? "text-xs" : "text-sm")}
        >
          {role && `${role} · `}
          {price(from)}
        </small>
      </span>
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
    <Collapsible key={String(open)} defaultOpen={open}>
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
  lookId = null,
  onIdeas,
}: {
  doc: Doc;
  picked: Picked;
  onPick: (picked: Picked) => void;
  dispatch: Dispatch<Action>;
  /** From the feng shui lens: the elements that suit where the picked face is. */
  suggest?: { palace: Palace; elements: Element[]; reason: string } | null;
  /** A look to show the walls of without applying it, over the chosen one. */
  lookId?: string | null;
  /** Opens the Ideas tab, where the look is chosen. */
  onIdeas?: () => void;
}) {
  const journey = useJourney();
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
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

  const look = LOOKS.find((l) => l.id === (lookId ?? journey.look));
  const unapplied = !!lookId && lookId !== journey.look;
  const picks = look ? [look.main, look.highlight, look.accent] : [];
  const q = query.trim().toLowerCase();
  const match = (id: string) =>
    !q || materialById.get(id)!.name.toLowerCase().includes(q);
  const groups = [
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
  const status = door
    ? "Door selected. Pick a finish."
    : chosen.length
      ? `${
          chosen.length === all.length && all.length > 1
            ? "All walls"
            : `${chosen.length} wall${chosen.length > 1 ? "s" : ""}`
        } selected. Pick a finish.`
      : "Click a wall, then pick a finish.";
  const marked = !door && chosen.length > 0 ? (suggest?.elements ?? []) : [];
  // Nothing to put a finish on until there's a door or a wall that takes one.
  const finishable = !!door || all.length > 0;
  const toggleSearch = () => {
    setSearching(!searching);
    // A hidden search mustn't go on filtering.
    setQuery("");
  };

  return (
    <>
      <p role="status" className="text-sm font-medium">
        {status}
      </p>
      {!door && all.length > 1 && (
        <p className="text-sm text-muted-foreground">
          Shift-click to select several walls.
        </p>
      )}
      {/* Always both, greyed out when they don't apply, so nothing moves. */}
      <div className="mt-3 flex gap-1.5">
        <Button
          variant="outline"
          size="sm"
          disabled={!picked}
          onClick={() => onPick(null)}
        >
          Deselect
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={!used.some(Boolean)}
          onClick={() => apply(null)}
        >
          Remove finish
        </Button>
        {/* Beside the finish buttons, pushed to the far end, and kept out of reach of Remove finish. */}
        <div className="ml-auto">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon-sm" />}
              aria-label="More wall actions"
            >
              <EllipsisVertical />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto">
              <DropdownMenuItem
                disabled={doc.surfaces.length === 0}
                onClick={() => dispatch({ type: "clear-finishes" })}
              >
                Remove all finishes
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {!door && all.length === 0 && (
        <p className="py-2 text-sm text-muted-foreground">
          No walls to finish yet. Set up your plan in the editor.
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
          That side faces outside, so it can&apos;t take a finish.
        </p>
      )}
      {stale > 0 && (
        <Alert className="mt-2">
          <TriangleAlert />
          <AlertDescription>
            {stale} finished face{stale > 1 ? "s have" : " has"} changed and{" "}
            {stale > 1 ? "aren't" : "isn't"} shown or priced. Pick{" "}
            {stale > 1 ? "them" : "it"} again.
          </AlertDescription>
        </Alert>
      )}
      <div className="mt-5">
        {onIdeas && (
          <p className="text-sm text-muted-foreground">
            {look ? (
              <>
                Look: <b className="font-medium text-foreground">{look.name}</b>
                {unapplied && " (not applied yet)"}
                {" · "}
              </>
            ) : null}
            <button
              type="button"
              onClick={onIdeas}
              className="text-primary underline-offset-4 hover:underline"
            >
              {look ? "Change in Ideas" : "Pick a look in Ideas"}
            </button>
          </p>
        )}
        {finishable && picks.length > 0 && (
          <div className="mt-5">
            <h4 className="mb-2 font-sans text-base font-medium">
              Walls in {look!.name}
            </h4>
            <div className="flex flex-col gap-1.5">
              {ROLES.map((role) => (
                <Finish
                  key={role}
                  id={look![role]}
                  role={ROLE_LABEL[role]}
                  on={look![role] === current}
                  onPick={apply}
                  suits={marked.includes(finishElement(look![role]))}
                  disabled={none}
                />
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="mt-5">
        {finishable && (
          <div className="flex min-h-9 items-center justify-between gap-2">
            {searching ? (
              <Input
                type="search"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && toggleSearch()}
                placeholder="Search all finishes"
                aria-label="Search finishes"
                className="h-9"
              />
            ) : (
              <h4 className="font-sans text-base font-medium">All finishes</h4>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={searching ? "Close search" : "Search finishes"}
              aria-expanded={searching}
              onClick={toggleSearch}
            >
              {searching ? <X /> : <Search />}
            </Button>
          </div>
        )}
        {finishable && groups.length === 0 && (
          <p className="py-2 text-sm text-muted-foreground">
            No finishes match.
          </p>
        )}
        {finishable &&
          groups.map((g) => (
            <Group
              key={g.id}
              title={g.title}
              note={g.note}
              ids={g.ids}
              current={current}
              onPick={apply}
              open={!!q}
              marked={marked}
              disabled={none}
            />
          ))}
        {/* Wall paint isn't a door option. */}
        {!door && (
          <div className="mt-4 flex flex-col gap-1.5 pb-4">
            <h4 className="font-sans text-base font-medium">
              Other walls (not priced)
            </h4>
            <p className="text-sm text-muted-foreground">
              Preview a paint colour on walls without an ö.Wall finish.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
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
      </div>
    </>
  );
}
