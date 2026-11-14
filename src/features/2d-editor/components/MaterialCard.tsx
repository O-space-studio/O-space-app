"use client";

import { TriangleAlert } from "lucide-react";
import Image from "next/image";
import { useMemo, type Dispatch } from "react";
import { Alert, AlertDescription } from "@/lib/ui/alert";
import { Button } from "@/lib/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import { cn } from "@/lib/utils";
import { matchSurface } from "../faces";
import {
  DIRECTION_NAMES,
  finishElement,
  type Element,
  type Palace,
} from "../fengshui";
import { formatMetres, toMetres } from "../geometry";
import { CATALOGUE } from "../schema";
import type { Action } from "../state";
import type { Doc, Picked } from "../types";
import { buildScene, canFinish } from "../walls3d";

const BY_SERIES = Object.entries(CATALOGUE.series)
  .map(([id, series]) => ({
    id,
    label: series.label,
    materials: CATALOGUE.materials.filter((m) => m.series === id),
  }))
  .filter((s) => s.materials.length > 0);

/** The catalogue as swatches, grouped by series. */
function Swatches({
  current,
  onPick,
  marked = [],
}: {
  current: string | null | undefined;
  onPick: (material: string) => void;
  /** Finishes in these elements get a dot. */
  marked?: Element[];
}) {
  return BY_SERIES.map((series) => (
    <div key={series.id} className="flex flex-col gap-1.5">
      <p className="text-xs font-medium text-muted-foreground">
        {series.label}
      </p>
      <div className="grid grid-cols-6 gap-1.5">
        {series.materials.map((m) => (
          <button
            key={m.id}
            type="button"
            title={m.name}
            aria-label={m.name}
            aria-pressed={current === m.id}
            onClick={() => onPick(m.id)}
            className={cn(
              "relative aspect-square overflow-hidden rounded-md ring-1 ring-foreground/15 outline-none hover:ring-2 hover:ring-foreground/40 focus-visible:ring-2 focus-visible:ring-ring",
              current === m.id && "ring-2 ring-primary",
            )}
            style={{ backgroundColor: m.color }}
          >
            <Image
              src={`/${m.swatch}`}
              alt=""
              width={48}
              height={48}
              className="size-full object-cover"
            />
            {marked.includes(finishElement(m.id)) && (
              <span
                aria-label="Suits this area"
                className="absolute top-0.5 right-0.5 size-2 rounded-full bg-emerald-500 ring-1 ring-white"
              />
            )}
          </button>
        ))}
      </div>
    </div>
  ));
}

/** Pick a finish for the wall face or door clicked in the 3D view. */
export function MaterialCard({
  doc,
  picked,
  dispatch,
  suggest = null,
}: {
  doc: Doc;
  picked: Picked;
  dispatch: Dispatch<Action>;
  /** From the feng shui lens: the elements that suit where the picked face is. */
  suggest?: { palace: Palace; elements: Element[]; reason: string } | null;
}) {
  const stale = useMemo(() => buildScene(doc)?.stale ?? 0, [doc]);
  const face = picked?.kind === "face" ? picked.surface : null;
  const door =
    picked?.kind === "opening"
      ? doc.openings.find((o) => o.id === picked.id && o.type === "door")
      : undefined;
  const current = face
    ? doc.surfaces.find((s) => matchSurface(s, [face]))?.finishes[0]?.material
    : door?.finish;
  const paint = (material: string | null) =>
    face && dispatch({ type: "paint-surface", place: face, material });
  const dress = (material: string | null) =>
    door && dispatch({ type: "set-door-finish", id: door.id, material });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Finishes</CardTitle>
        <CardDescription>
          {door
            ? `Door, ${formatMetres(toMetres(doc.scale!, door.width))} wide`
            : !face
              ? "Click a face of a wall you drew, or a door, to choose its finish."
              : `Wall face, ${formatMetres(toMetres(doc.scale!, face.to - face.from))} long`}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {face && !canFinish(face) && (
          <p className="text-muted-foreground">
            This wall is part of the plan. Only walls you drew can take a
            finish.
          </p>
        )}
        {face && canFinish(face) && (
          <>
            {suggest && (
              <p className="text-xs text-muted-foreground">
                <span className="mr-1 inline-block size-2 rounded-full bg-emerald-500" />
                Dotted finishes suit the{" "}
                {DIRECTION_NAMES[suggest.palace].toLowerCase()} area this year.{" "}
                {suggest.reason}
              </p>
            )}
            <Swatches
              current={current}
              onPick={paint}
              marked={suggest?.elements}
            />
            <Button
              variant="outline"
              size="sm"
              disabled={!current}
              onClick={() => paint(null)}
            >
              Remove finish
            </Button>
          </>
        )}
        {door && (
          <>
            <Button
              variant={current ? "outline" : "secondary"}
              size="sm"
              aria-pressed={!current}
              onClick={() => dress(null)}
            >
              Painted white
            </Button>
            <Swatches current={current} onPick={dress} />
          </>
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
      </CardContent>
    </Card>
  );
}
