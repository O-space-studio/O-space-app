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
import { deleteNode, isLocked, nodeRole } from "../ops";
import type { Action } from "../state";
import type { Doc, Phase, Selection } from "../types";
import type { WallKind } from "@/lib/schema";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import { canHack } from "../homeRules";

const WALL_KIND_LABEL: Record<WallKind, string> = {
  structural: "Structural",
  "non-structural": "Non-structural",
  "gable-end": "Gable end",
};
const WALL_KINDS = Object.keys(WALL_KIND_LABEL) as WallKind[];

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

  const remove = (kind: "wall" | "opening" | "node", id: string) => {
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
          {wall.origin === "imported" && phase === "review" ? (
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">
                Built as (non-structural walls can be hacked)
              </span>
              <ToggleGroup
                value={wall.kind ? [wall.kind] : []}
                onValueChange={(v) =>
                  v[0] &&
                  dispatch({
                    type: "set-wall-kind",
                    id: wall.id,
                    kind: v[0] as WallKind,
                  })
                }
                aria-label="What the wall is built as"
                className="flex-wrap"
              >
                {WALL_KINDS.map((k) => (
                  <ToggleGroupItem key={k} value={k} size="sm">
                    {WALL_KIND_LABEL[k]}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
          ) : (
            wall.kind && (
              <Row label="Type">
                {WALL_KIND_LABEL[wall.kind]}
                {canHack(wall) && wall.origin === "imported"
                  ? " (can be hacked)"
                  : ""}
              </Row>
            )
          )}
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
    // In mm once the scale is known, like the plan's own dimensions.
    const shown = scale
      ? String(Math.round(toMetres(scale, opening.width) * 1000))
      : opening.width.toFixed(2);
    const commit = (text: string) => {
      const n = Number(text);
      if (!Number.isFinite(n) || n <= 0 || n === Number(shown)) return;
      dispatch({
        type: "set-opening-width",
        id: opening.id,
        width: scale ? fromMetres(scale, n / 1000) : n,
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
              Width ({scale ? "mm" : "units"})
            </FieldLabel>
            <Input
              // remounts when the width changes elsewhere (undo, another edit)
              key={`${opening.id}-${opening.width}`}
              id="opening-width"
              type="number"
              inputMode="decimal"
              min="0"
              step={scale ? "50" : "1"}
              defaultValue={shown}
              disabled={frozen}
              onBlur={(e) => {
                commit(e.target.value);
                // A new width remounts the field; a refused or rounded-back
                // one wouldn't, so show the stored width again.
                e.target.value = shown;
              }}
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

  const role = nodeRole(doc, node!.id);
  const removal = deleteNode(doc, phase, node!.id);
  const about = {
    loose: ["Loose point", "Not part of any wall."],
    end: [
      "End of a wall",
      doc.walls.some(
        (w) =>
          (w.from === node!.id || w.to === node!.id) &&
          isLocked(phase, w.origin),
      )
        ? "Part of the floor plan, which is frozen."
        : "Drag it to make the wall longer or shorter.",
    ],
    split: [
      "Point on a wall",
      "Splits a straight wall in two. Delete it to join the wall back up.",
    ],
    corner: ["Corner", "Where two walls turn. Drag a wall to move it."],
    junction: ["Junction", "Where several walls meet. Drag a wall to move it."],
  }[role];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{about[0]}</CardTitle>
        <CardDescription>{about[1]}</CardDescription>
      </CardHeader>
      {!removal.ok && role !== "end" && (
        <CardContent>
          <p className="text-xs text-muted-foreground">{removal.error}</p>
        </CardContent>
      )}
      <CardFooter>
        <Button
          variant="destructive"
          size="sm"
          disabled={!removal.ok}
          onClick={() => remove("node", node!.id)}
        >
          <Trash2 /> Delete point
        </Button>
      </CardFooter>
    </Card>
  );
}
