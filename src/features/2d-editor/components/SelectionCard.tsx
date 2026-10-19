"use client";

import { Lock, Trash2 } from "lucide-react";
import type { Dispatch } from "react";
import { Badge } from "@/lib/ui/badge";
import { Button } from "@/lib/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import { Field, FieldLabel } from "@/lib/ui/field";
import { Input } from "@/lib/ui/input";
import { Item, ItemActions, ItemTitle } from "@/lib/ui/item";
import { SIDES, computeFaces, faceLength, facingOf } from "../faces";
import { formatMetres, fromMetres, toMetres, wallLength } from "../geometry";
import { isLocked } from "../ops";
import type { Action } from "../state";
import type { Doc, Phase, Selection } from "../types";

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Item size="xs" className="flex-nowrap justify-between border-0 px-0 py-0">
      <ItemTitle className="font-normal text-muted-foreground">
        {label}
      </ItemTitle>
      <ItemActions className="text-right">{children}</ItemActions>
    </Item>
  );
}

function OriginBadge({
  frozen,
  imported,
}: {
  frozen: boolean;
  imported: boolean;
}) {
  return frozen ? (
    <Badge variant="secondary">
      <Lock /> Frozen
    </Badge>
  ) : (
    <Badge variant="outline">{imported ? "From plan" : "Drawn by you"}</Badge>
  );
}

export function SelectionCard({
  doc,
  phase,
  selection,
  dispatch,
  onSelect,
}: {
  doc: Doc;
  phase: Phase;
  selection: Selection;
  dispatch: Dispatch<Action>;
  onSelect: (s: Selection) => void;
}) {
  const wall =
    selection?.kind === "wall"
      ? doc.walls.find((w) => w.id === selection.id)
      : undefined;
  const opening =
    selection?.kind === "opening"
      ? doc.openings.find((o) => o.id === selection.id)
      : undefined;
  const node =
    selection?.kind === "node"
      ? doc.nodes.find((n) => n.id === selection.id)
      : undefined;
  const { scale } = doc;

  if (!wall && !opening && !node) {
    return null;
  }

  const remove = (kind: "wall" | "opening", id: string) => {
    dispatch({ type: "delete", kind, id });
    onSelect(null);
  };

  if (wall) {
    const frozen = isLocked(phase, wall.origin);
    const faces = computeFaces(doc).get(wall.id);
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Wall{" "}
            <OriginBadge
              frozen={frozen}
              imported={wall.origin === "imported"}
            />
          </CardTitle>
          {frozen && (
            <CardDescription>
              Walls from the floor plan are frozen. They can&apos;t be moved or
              deleted.
            </CardDescription>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-1.5">
          <Row label="Length (middle)">
            {scale
              ? formatMetres(toMetres(scale, wallLength(doc, wall)))
              : "Set the scale to measure"}
          </Row>
          {scale &&
            faces &&
            SIDES.map((side) => {
              const facing = facingOf(doc, wall, side);
              return (
                <Row
                  key={side}
                  label={`${facing[0].toUpperCase()}${facing.slice(1)} face`}
                >
                  {formatMetres(
                    toMetres(scale, faceLength(doc, wall, faces[side])),
                  )}
                </Row>
              );
            })}
          <Row label="Thickness">
            {scale
              ? `${Math.round(toMetres(scale, wall.thickness) * 1000)} mm`
              : `${wall.thickness} units`}
          </Row>
          {wall.confidence !== undefined && phase === "review" && (
            <Row label="Confidence">{Math.round(wall.confidence * 100)}%</Row>
          )}
        </CardContent>
        <CardFooter>
          <Button
            variant="destructive"
            size="sm"
            disabled={frozen}
            onClick={() => remove("wall", wall.id)}
          >
            <Trash2 /> Delete wall
          </Button>
        </CardFooter>
      </Card>
    );
  }

  if (opening) {
    const frozen = isLocked(phase, opening.origin);
    const shown = scale ? toMetres(scale, opening.width) : opening.width;
    const commit = (text: string) => {
      const n = Number(text);
      if (!Number.isFinite(n) || n <= 0 || n === Number(shown.toFixed(2)))
        return;
      dispatch({
        type: "set-opening-width",
        id: opening.id,
        width: scale ? fromMetres(scale, n) : n,
      });
    };
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {opening.type === "door" ? "Door" : "Window"}
            <OriginBadge
              frozen={frozen}
              imported={opening.origin === "imported"}
            />
          </CardTitle>
          {frozen && (
            <CardDescription>
              Doors and windows from the floor plan are frozen.
            </CardDescription>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <Field>
            <FieldLabel htmlFor="opening-width">
              Width ({scale ? "m" : "units"})
            </FieldLabel>
            <Input
              // remounts when the width changes elsewhere (undo, another edit)
              key={`${opening.id}-${opening.width}`}
              id="opening-width"
              type="number"
              inputMode="decimal"
              min="0"
              step={scale ? "0.05" : "1"}
              defaultValue={shown.toFixed(2)}
              disabled={frozen}
              onBlur={(e) => commit(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
          </Field>
          {opening.confidence !== undefined && phase === "review" && (
            <Row label="Confidence">
              {Math.round(opening.confidence * 100)}%
            </Row>
          )}
        </CardContent>
        <CardFooter>
          <Button
            variant="destructive"
            size="sm"
            disabled={frozen}
            onClick={() => remove("opening", opening.id)}
          >
            <Trash2 /> Delete {opening.type}
          </Button>
        </CardFooter>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Corner point</CardTitle>
        <CardDescription>
          Where walls meet. Drag it to move it, if its walls are yours.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Row label="Position">
          {node!.x.toFixed(0)}, {node!.y.toFixed(0)}
        </Row>
      </CardContent>
    </Card>
  );
}
