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
import { matchSurface, type SurfaceGeo } from "../faces";
import { formatMetres, toMetres } from "../geometry";
import { CATALOGUE } from "../schema";
import type { Action } from "../state";
import type { Doc } from "../types";
import { buildScene, canFinish } from "../walls3d";

const BY_SERIES = Object.entries(CATALOGUE.series)
  .map(([id, series]) => ({
    id,
    label: series.label,
    materials: CATALOGUE.materials.filter((m) => m.series === id),
  }))
  .filter((s) => s.materials.length > 0);

/** Pick a finish for the wall face clicked in the 3D view. */
export function MaterialCard({
  doc,
  picked,
  dispatch,
}: {
  doc: Doc;
  picked: SurfaceGeo | null;
  dispatch: Dispatch<Action>;
}) {
  const stale = useMemo(() => buildScene(doc)?.stale ?? 0, [doc]);
  const current =
    picked &&
    doc.surfaces.find((s) => matchSurface(s, [picked]))?.finishes[0]?.material;
  const paint = (material: string | null) =>
    picked && dispatch({ type: "paint-surface", place: picked, material });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Finishes</CardTitle>
        <CardDescription>
          {!picked
            ? "Click a face of a wall you drew to choose its finish."
            : `${picked.facing[0].toUpperCase()}${picked.facing.slice(1)}-facing side, ${formatMetres(toMetres(doc.scale!, picked.to - picked.from))} long`}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {picked && !canFinish(picked) && (
          <p className="text-muted-foreground">
            This wall is part of the plan. Only walls you drew can take a
            finish.
          </p>
        )}
        {picked && canFinish(picked) && (
          <>
            {BY_SERIES.map((series) => (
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
                      onClick={() => paint(m.id)}
                      className={cn(
                        "aspect-square overflow-hidden rounded-md ring-1 ring-foreground/15 outline-none hover:ring-2 hover:ring-foreground/40 focus-visible:ring-2 focus-visible:ring-ring",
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
                    </button>
                  ))}
                </div>
              </div>
            ))}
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
