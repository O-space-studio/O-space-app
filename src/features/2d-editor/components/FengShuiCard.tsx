"use client";

import { ChevronLeft, ChevronRight, TriangleAlert } from "lucide-react";
import Image from "next/image";
import { useState, type Dispatch } from "react";
import { Alert, AlertDescription } from "@/lib/ui/alert";
import { Badge } from "@/lib/ui/badge";
import { Button } from "@/lib/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import { Input } from "@/lib/ui/input";
import { cn } from "@/lib/utils";
import type { SurfaceGeo } from "../faces";
import {
  ASPECT_ROOMS,
  DIRECTION_NAMES,
  PERIOD,
  SLOT_NAMES,
  WARN_DEG,
  directionsIn,
  finishElement,
  liChun,
  northFromReading,
  remedy,
  starInfo,
  type Chart,
  type Sector,
} from "../fengshui";
import { CATALOGUE } from "../schema";
import type { Action } from "../state";
import type { Doc, Picked } from "../types";

const sameFace = (a: SurfaceGeo, b: SurfaceGeo) =>
  a.runs === b.runs &&
  a.facing === b.facing &&
  Math.abs(a.at - b.at) < 0.01 &&
  Math.abs(a.from - b.from) < 0.01;

/** The wall face picked last (shift-click picks several), or null. */
export function lastFace(picked: Picked): SurfaceGeo | null {
  return picked?.kind === "face" ? (picked.surfaces.at(-1) ?? null) : null;
}

/** The part of the grid a wall face lies in most. */
export function sectorOfFace(chart: Chart, face: SurfaceGeo) {
  let best: Sector | null = null;
  let most = 0;
  for (const s of chart.sectors) {
    const hit = s.walls.find((w) => sameFace(w.surface, face));
    if (hit && hit.lengthM > most) [best, most] = [s, hit.lengthM];
  }
  return best;
}

const when = (d: Date) =>
  d.toLocaleString("en-SG", {
    timeZone: "Asia/Singapore",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

/** Setting north: a compass reading taken looking out of a wall face. */
function NorthSetup({
  doc,
  chart,
  face,
  onSet,
  onCancel,
}: {
  doc: Doc;
  chart: Chart | null;
  face: SurfaceGeo | null;
  onSet: (northDeg: number) => void;
  onCancel: (() => void) | null;
}) {
  const [text, setText] = useState("");
  // A reading near the line between two parts, waiting to be kept or redone.
  const [doubt, setDoubt] = useState<{
    reading: number;
    other: number;
    area: string;
  } | null>(null);
  const reading = Number(text);
  const valid = text.trim() !== "" && reading >= 0 && reading < 360;

  const submit = () => {
    if (!face || !valid) return;
    const northDeg = northFromReading(face.facing, reading);
    const found = chart && directionsIn(chart.box, northDeg);
    if (found && found.margin < WARN_DEG) {
      const other = ((Math.round(reading + found.shift) % 360) + 360) % 360;
      const moved = directionsIn(
        chart.box,
        northFromReading(face.facing, other),
      );
      setDoubt({ reading, other, area: SLOT_NAMES[moved.slots.N] });
      return;
    }
    onSet(northDeg);
  };

  if (doubt && face) {
    return (
      <Alert>
        <TriangleAlert />
        <AlertDescription className="flex flex-col gap-2">
          <span className="font-medium text-foreground">
            Check your compass reading
          </span>
          <span>
            Your home sits close to the line between two directions. A reading
            of {doubt.other}° instead of {doubt.reading}° would make the{" "}
            {doubt.area} area North and move every star. Take the reading again
            at a window or the front door, with your phone held flat.
          </span>
          <span className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setDoubt(null);
                setText("");
              }}
            >
              Enter it again
            </Button>
            <Button
              size="sm"
              onClick={() =>
                onSet(northFromReading(face.facing, doubt.reading))
              }
            >
              Keep {doubt.reading}°
            </Button>
          </span>
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {!face ? (
        <p className="text-muted-foreground">
          To place the stars, the lens needs to know where north is. Click any
          wall face in the view.
        </p>
      ) : (
        <>
          <p className="text-muted-foreground">
            Stand at this wall and face the way the blue arrow points. Read the
            bearing off your phone&apos;s compass.
          </p>
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <Input
              type="number"
              inputMode="decimal"
              min={0}
              max={359.9}
              step="any"
              placeholder="e.g. 112"
              aria-label="Compass bearing of the arrow, in degrees"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="w-24"
            />
            <span className="text-muted-foreground">°</span>
            <Button type="submit" size="sm" disabled={!valid}>
              Set north
            </Button>
          </form>
        </>
      )}
      {onCancel && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={onCancel}
        >
          Keep the current north ({Math.round(doc.northDeg ?? 0)}°)
        </Button>
      )}
    </div>
  );
}

/** The year's stars as a 3 × 3 grid laid out like the plan. */
function StarGrid({
  chart,
  slot,
  onSlot,
}: {
  chart: Chart;
  slot: number | null;
  onSlot: (slot: number) => void;
}) {
  return (
    <div className="grid grid-cols-3 gap-1">
      {chart.sectors.map((s) => {
        const star = starInfo(s.star);
        return (
          <button
            key={s.slot}
            type="button"
            aria-pressed={slot === s.slot}
            aria-label={`${DIRECTION_NAMES[s.palace]}: star ${s.star}, ${star.good ? "good" : "bad"}${s.missing ? ", missing" : ""}`}
            onClick={() => onSlot(s.slot)}
            className={cn(
              "flex aspect-square flex-col items-center justify-center rounded-md ring-1 ring-foreground/10 outline-none hover:ring-2 hover:ring-foreground/30 focus-visible:ring-2 focus-visible:ring-ring",
              s.missing
                ? "border border-dashed border-foreground/25 bg-transparent text-muted-foreground"
                : star.good
                  ? "bg-emerald-500/15 text-emerald-900 dark:text-emerald-200"
                  : "bg-rose-500/15 text-rose-900 dark:text-rose-200",
              slot === s.slot && "ring-2 ring-primary",
            )}
          >
            <span className="text-[10px] font-medium tracking-wide">
              {s.palace === "C" ? "Centre" : s.palace}
            </span>
            <span className="text-xl leading-none font-semibold">{s.star}</span>
            <span className="text-[10px]">
              {s.missing ? "Missing" : star.good ? "Good" : "Bad"}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** What to do in one part of the grid this year. */
function SectorAdvice({
  sector,
  face,
  dispatch,
}: {
  sector: Sector;
  /** A wall face clicked in the view, if it lies in this part and can take a finish. */
  face: SurfaceGeo | null;
  dispatch: Dispatch<Action>;
}) {
  const star = starInfo(sector.star);
  const fix = remedy(sector.star);
  const finishes = CATALOGUE.materials.filter((m) =>
    fix.elements.includes(finishElement(m.id)),
  );
  return (
    <div className="flex flex-col gap-2 border-t pt-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-medium">
          {DIRECTION_NAMES[sector.palace]}: star {star.name} ({star.element})
        </span>
        <Badge variant={star.good ? "secondary" : "destructive"}>
          {star.good ? "Good" : "Bad"}
        </Badge>
      </div>
      <p className="text-muted-foreground">{star.theme}.</p>
      {sector.missing ? (
        <p className="text-muted-foreground">
          This corner is missing from the plan, so there&apos;s nothing to
          change here.
        </p>
      ) : !sector.roomy ? (
        <p className="text-muted-foreground">
          Too small for changes this year: there&apos;s no clear 900 × 900 mm of
          floor here.
        </p>
      ) : (
        <>
          {star.aspects.length > 0 && (
            <ul className="flex list-disc flex-col gap-1 pl-4">
              {star.aspects.map((a) => (
                <li key={a}>
                  Good spot for {ASPECT_ROOMS[a]} this year ({a}).
                </li>
              ))}
            </ul>
          )}
          <p>{fix.reason}</p>
          <div className="grid grid-cols-8 gap-1">
            {finishes.map((m) => (
              <button
                key={m.id}
                type="button"
                title={`${m.name} (${finishElement(m.id)})`}
                aria-label={`${m.name}, ${finishElement(m.id)}`}
                disabled={!face}
                onClick={() =>
                  face &&
                  dispatch({
                    type: "paint-surface",
                    place: face,
                    material: m.id,
                  })
                }
                className="aspect-square overflow-hidden rounded-sm ring-1 ring-foreground/15 outline-none enabled:hover:ring-2 enabled:hover:ring-foreground/40 focus-visible:ring-2 focus-visible:ring-ring"
                style={{ backgroundColor: m.color }}
              >
                <Image
                  src={`/${m.swatch}`}
                  alt=""
                  width={32}
                  height={32}
                  className="size-full object-cover"
                />
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {sector.walls.length === 0
              ? "No walls you drew cross this area, and only walls you drew can take a finish."
              : face
                ? "Click a finish to put it on the wall face you picked."
                : `${sector.walls.length} wall face${sector.walls.length > 1 ? "s" : ""} you drew ${sector.walls.length > 1 ? "cross" : "crosses"} this area, shown in amber. Click one, then a finish.`}
          </p>
        </>
      )}
    </div>
  );
}

/**
 * The feng shui lens: set north, pick the year, and see each part of the
 * plan's star and what to do there.
 */
export function FengShuiCard({
  doc,
  picked,
  chart,
  aiming,
  onAim,
  year,
  onYear,
  slot,
  onSlot,
  dispatch,
}: {
  doc: Doc;
  picked: Picked;
  /** The grid and stars; directions only mean something once north is set. */
  chart: Chart | null;
  /** Waiting for a compass reading. */
  aiming: boolean;
  onAim: (on: boolean) => void;
  year: number;
  onYear: (year: number) => void;
  slot: number | null;
  onSlot: (slot: number | null) => void;
  dispatch: Dispatch<Action>;
}) {
  const face = lastFace(picked);
  const known = doc.northDeg !== undefined;
  const sector = chart && slot !== null ? chart.sectors[slot] : null;
  const pickedHere =
    face && sector?.walls.some((w) => sameFace(w.surface, face)) ? face : null;
  const outOfPeriod = year < PERIOD.years[0] || year > PERIOD.years[1];

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Feng shui</CardTitle>
        <CardDescription>
          The year&apos;s flying stars over a 3 × 3 grid of your home. The stars
          move each year at Li Chun, which usually falls on 3, 4 or 5 February.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {!chart ? (
          <p className="text-muted-foreground">
            Draw the outside walls of your home to place the grid.
          </p>
        ) : aiming || !known ? (
          <NorthSetup
            key={face ? `${face.runs}|${face.at}|${face.from}` : "none"}
            doc={doc}
            chart={chart}
            face={face}
            onSet={(northDeg) => {
              dispatch({ type: "set-north", northDeg });
              onAim(false);
            }}
            onCancel={known ? () => onAim(false) : null}
          />
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">
                Top of the plan faces {Math.round(doc.northDeg!)}°
              </span>
              <Button variant="outline" size="sm" onClick={() => onAim(true)}>
                Change north
              </Button>
            </div>
            {chart.margin < WARN_DEG && (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                North sits near the line between two areas, so a small error in
                the reading moves every star. Check it if they look wrong.
              </p>
            )}
            <div className="flex items-center justify-between gap-2">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Year before"
                onClick={() => onYear(year - 1)}
              >
                <ChevronLeft />
              </Button>
              <div className="text-center">
                <p className="font-medium">{year}</p>
                <p className="text-xs text-muted-foreground">
                  From {when(liChun(year))} to {when(liChun(year + 1))}
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Year after"
                onClick={() => onYear(year + 1)}
              >
                <ChevronRight />
              </Button>
            </div>
            {outOfPeriod && (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                Good and bad stars here are as read in Period {PERIOD.number} (
                {PERIOD.years[0]} to {PERIOD.years[1]}). Outside it, some stars
                change.
              </p>
            )}
            <StarGrid
              chart={chart}
              slot={slot}
              onSlot={(s) => onSlot(s === slot ? null : s)}
            />
            {sector ? (
              <SectorAdvice
                key={sector.slot}
                sector={sector}
                face={pickedHere}
                dispatch={dispatch}
              />
            ) : (
              <p className="text-muted-foreground">
                Click an area here or on the floor for what to do there this
                year.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
