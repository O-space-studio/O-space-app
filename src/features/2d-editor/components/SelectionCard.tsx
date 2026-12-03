"use client";

import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpDown,
  Lock,
  MousePointer2,
  Plus,
  Trash2,
} from "lucide-react";
import { useState, type Dispatch } from "react";
import { cn } from "@/lib/utils";
import type { WallKind } from "@/lib/schema";
import { Badge } from "@/lib/ui/badge";
import { Button } from "@/lib/ui/button";
import { Slider } from "@/lib/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import { nearMissText, wallLengthStop } from "../endStop";
import { canHack } from "../homeRules";
import {
  DOOR_HEIGHT_M,
  OPENING_PANEL_MM,
  PANEL_STEP_MM,
  defaultOpeningWidth,
  formatMm,
  formatMmNumber,
  fromMetres,
  toMetres,
  wallEnds,
  wallLength,
} from "../geometry";
import {
  addOpening,
  builtSpan,
  deleteNode,
  isWallLocked,
  nodeRole,
} from "../ops";
import {
  STARTER_MAX_MM,
  STARTER_MIN_MM,
  starterEnds,
  wallPieces,
  type WallPiece,
} from "../panels";
import {
  GLASS_MIN_MM,
  GLASS_STEP_MM,
  GLASS_WIDTHS_MM,
  glassRunMm,
  splitGlass,
} from "../glass";
import type { Action } from "../state";
import type {
  Doc,
  EditorWall,
  OpeningType,
  Phase,
  Selection,
  Tool,
} from "../types";
import { Group, MmField, Row, Section } from "./Section";

const KIND_LABEL: Record<WallKind, string> = {
  structural: "Structural",
  "non-structural": "Non-structural",
  "gable-end": "Structural",
};
/** What each kind of wall means for changing it. */
const KIND_NOTE: Record<WallKind, string> = {
  structural: "Holds the building up, so it can't be hacked or moved.",
  "non-structural": "Can be hacked or moved.",
  "gable-end": "Holds the building up, so it can't be hacked or moved.",
};
/** The kinds offered. A plan's "gable-end" wall counts as structural. */
const WALL_KINDS: WallKind[] = ["structural", "non-structural"];

/** Typical door widths in Singapore homes, by where they're used. */
const DOOR_SIZES: { mm: number; use: string }[] = [
  { mm: 700, use: "bathroom" },
  { mm: 800, use: "bedroom" },
  { mm: 900, use: "main" },
];

interface Props {
  doc: Doc;
  phase: Phase;
  selection: Selection;
  dispatch: Dispatch<Action>;
  onSelect: (s: Selection) => void;
  /** Delete what's selected, offering to undo. */
  onDelete: () => void;
  onTool: (tool: Tool) => void;
  /** Start setting the scale from this wall's length. */
  onScaleFromWall: (wallId: string) => void;
  onNotice: (message: string) => void;
  /**
   * On New walls, the flat's own walls are only shown, with a way back to
   * Existing walls to change them.
   */
  onEditExisting?: () => void;
}

/** What the inspector shows when nothing is selected. */
export function NothingSelected() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center text-muted-foreground">
      <MousePointer2 className="size-5" strokeWidth={1.6} />
      <p className="max-w-56 text-sm">
        Select a wall, door or window on the plan to edit it.
      </p>
    </div>
  );
}

function DeleteButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: string;
}) {
  return (
    <Button
      variant="outline"
      className="h-10 text-destructive hover:text-destructive"
      onClick={onClick}
    >
      <Trash2 /> {children}
    </Button>
  );
}

function LockNote({ children }: { children: string }) {
  return (
    <p className="flex items-start gap-2.5 text-sm text-muted-foreground">
      <Lock className="mt-px size-4 shrink-0" />
      {children}
    </p>
  );
}

/** The partition as built: one block per panel, door or glass, to scale. */
function PanelStrip({ pieces }: { pieces: WallPiece[] }) {
  return (
    <div className="flex gap-0.5">
      {pieces.map((p) => (
        <span
          key={`${p.kind}-${p.from}`}
          style={{ flexGrow: p.mm }}
          title={
            p.kind === "starter"
              ? `Starter: ${formatMmNumber(p.mm)} mm (stretches ${STARTER_MIN_MM}–${STARTER_MAX_MM} mm)`
              : `${p.kind === "gap" ? "Not covered" : p.kind === "panel" ? "Panel" : p.kind === "door" ? "Door" : "Glass"}: ${formatMmNumber(p.mm)} mm`
          }
          className={cn(
            "flex h-7 min-w-0 basis-0 items-center justify-center overflow-hidden rounded-sm border text-sm",
            p.kind === "panel" && "border-primary/40 bg-muted",
            // A starter stretches, so it's drawn as a spring: striped.
            p.kind === "starter" &&
              "min-w-6 border-primary bg-[repeating-linear-gradient(90deg,var(--color-primary)_0_1px,transparent_1px_4px)] bg-primary/10 text-primary",
            p.kind === "door" && "border-dashed border-primary text-primary",
            p.kind === "glass" && "border-foreground bg-card",
            p.kind === "gap" &&
              "border-dashed border-destructive text-destructive",
          )}
        >
          {p.kind === "door"
            ? "Door"
            : p.kind === "glass"
              ? "Glass"
              : p.kind === "starter"
                ? "↔"
                : p.mm}
        </span>
      ))}
    </div>
  );
}

/** "2 × 900 + 600 mm + 1 door" */
function panelSummary(pieces: WallPiece[]) {
  const counts = new Map<number, number>();
  for (const p of pieces) {
    if (p.kind === "panel") counts.set(p.mm, (counts.get(p.mm) ?? 0) + 1);
  }
  const panels = [...counts]
    .sort(([a], [b]) => b - a)
    .map(([mm, n]) => (n > 1 ? `${n} × ${mm}` : `${mm}`))
    .join(" + ");
  const doors = pieces.filter((p) => p.kind === "door").length;
  const glass = pieces.filter((p) => p.kind === "glass").length;
  const starters = pieces
    .filter((p) => p.kind === "starter")
    .map((p) => `${formatMmNumber(p.mm)} mm starter`);
  return [
    panels && `${panels} mm`,
    ...starters,
    doors && `${doors} door${doors > 1 ? "s" : ""}`,
    glass && `${glass} glass`,
  ]
    .filter(Boolean)
    .join(" + ");
}

/**
 * A starter's width, 50–100 mm, as a slider: it shows the stretch it has.
 * With no starter, it rests at the narrow end, faded, until moved.
 */
function StarterSlider({
  width,
  onCommit,
}: {
  width: number | null;
  onCommit: (mm: number) => void;
}) {
  const [value, setValue] = useState(width ?? STARTER_MIN_MM);
  return (
    <div className="flex items-center gap-3">
      <span className="text-sm text-muted-foreground tabular-nums">
        {STARTER_MIN_MM}
      </span>
      <Slider
        aria-label="Starter panel width"
        min={STARTER_MIN_MM}
        max={STARTER_MAX_MM}
        step={1}
        value={[value]}
        onValueChange={(v) => setValue(Array.isArray(v) ? v[0] : v)}
        onValueCommitted={(v) => onCommit(Array.isArray(v) ? v[0] : v)}
        className={cn(width === null && "opacity-60")}
      />
      <span className="text-sm text-muted-foreground tabular-nums">
        {STARTER_MAX_MM}
      </span>
      <span className="w-16 shrink-0 text-right text-sm font-medium whitespace-nowrap tabular-nums">
        {width === null && value === STARTER_MIN_MM ? "–" : `${value} mm`}
      </span>
    </div>
  );
}

/** Whether both ends of a wall join other walls, so ± can't change its length. */
function joinedBothEnds(doc: Doc, wall: EditorWall) {
  const ends = wallEnds(doc, wall);
  return (
    !!ends &&
    nodeRole(doc, ends[0].id) !== "end" &&
    nodeRole(doc, ends[1].id) !== "end"
  );
}

const JOINED_NOTE =
  "Held at both ends, by other walls or a building wall: move what it meets to change it.";

export function SelectionCard({
  doc,
  phase,
  selection,
  dispatch,
  onSelect,
  onDelete,
  onTool,
  onScaleFromWall,
  onNotice,
  onEditExisting,
}: Props) {
  const { scale } = doc;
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

  if (!wall && !opening && !node) return <NothingSelected />;

  const mmOf = (units: number) =>
    scale ? Math.round(toMetres(scale, units) * 1000) : null;
  const unitsOf = (mm: number) => (scale ? fromMetres(scale, mm / 1000) : 0);
  const confidence = (c: number | undefined) =>
    c !== undefined &&
    phase === "review" && <Row label="Confidence">{Math.round(c * 100)}%</Row>;

  const addTo = (w: EditorWall, type: OpeningType) => {
    const input = {
      wallId: w.id,
      type,
      centre: wallLength(doc, w) / 2,
      width: defaultOpeningWidth(type, scale),
    };
    const op = addOpening(doc, phase, input);
    if (!op.ok) {
      onNotice(op.error);
      return;
    }
    dispatch({
      type: "add-opening",
      wallId: input.wallId,
      openingType: input.type,
      centre: input.centre,
      width: input.width,
    });
    const created = op.doc.openings.at(-1);
    if (created) onSelect({ kind: "opening", id: created.id });
  };

  // ---------------------------------------------------------------- walls
  if (wall) {
    const length = wallLength(doc, wall);
    const locked = isWallLocked(phase, wall);

    if (wall.origin === "user") {
      const span = builtSpan(doc, wall);
      const pieces = wallPieces(doc, wall) ?? [];
      const gap = pieces
        .filter((p) => p.kind === "gap")
        .reduce((sum, p) => sum + p.mm, 0);
      const on = starterEnds(doc, wall);
      const betweenWalls = on.from && on.to;
      // An end is held when it's on a building wall or joins another
      // ö.Wall; the length only changes by moving an end that isn't.
      const ends = wallEnds(doc, wall);
      const held = (end: "from" | "to") =>
        on[end] ||
        (!!ends && nodeRole(doc, ends[end === "from" ? 0 : 1].id) !== "end");
      const heldBothEnds = held("from") && held("to");
      // The end that stays when the length changes takes a starter if it's
      // on a building wall.
      const fixedOnWall = on.from || on.to;
      const builtMm = mmOf(span.end - span.start) ?? 0;
      // The length typed is the length built, from any building wall's face,
      // made one that can be built: the same rules as dragging its end. The
      // end that moves is the one nothing holds, `to` when both are free.
      const setBuilt = (mm: number) => {
        const stop = wallLengthStop(doc, wall, held("to") ? "from" : "to", mm);
        if (!stop) return;
        if (stop.nearMiss) onNotice(nearMissText(stop.nearMiss));
        dispatch({
          type: "set-wall-length",
          id: wall.id,
          length: stop.units + span.start + (length - span.end),
        });
      };
      const starters = pieces.filter((p) => p.kind === "starter");
      // The slider changes the starter by moving the free end, so only
      // where the starter's stretch runs to the free end: no door between.
      const slidable =
        fixedOnWall &&
        !heldBothEnds &&
        !pieces.some((p) => p.kind === "door" || p.kind === "glass");
      return (
        <Section
          title="Partition wall"
          badge={<Badge variant="secondary">ö.Wall</Badge>}
          description="Added by you. Drag the handle at either end to change its length. On a joint, drag a side handle to move it in or out with the joint; the wall past the joint gets longer or shorter."
        >
          {joinedBothEnds(doc, wall) || heldBothEnds ? (
            <Group
              label="Length"
              note={
                betweenWalls
                  ? "From one building wall to another: starters make up any length."
                  : JOINED_NOTE
              }
            >
              <p className="text-sm tabular-nums">
                {scale ? formatMm(toMetres(scale, span.end - span.start)) : "–"}
              </p>
            </Group>
          ) : (
            <Group
              label="Length"
              htmlFor="wall-length-field"
              note={
                !scale
                  ? "Set the scale to see lengths."
                  : fixedOnWall
                    ? `From a building wall: whole ${PANEL_STEP_MM} mm steps, or ${STARTER_MIN_MM}–${STARTER_MAX_MM} mm more for a starter`
                    : `Snaps to ${PANEL_STEP_MM} mm steps`
              }
            >
              <MmField
                id="wall-length-field"
                value={mmOf(span.end - span.start)}
                step={PANEL_STEP_MM}
                onCommit={setBuilt}
              />
            </Group>
          )}
          {scale && pieces.length > 0 && (
            <Group
              label="Panels"
              aside={panelSummary(pieces)}
              note={
                gap > 0
                  ? `${gap} mm isn't covered by panels: this length can't be built. Change it, and it snaps to one that can.`
                  : "Thickness is fixed by the ö.Wall system."
              }
            >
              <PanelStrip pieces={pieces} />
            </Group>
          )}
          {scale && fixedOnWall && (
            <Group
              label="Starter panel"
              aside={
                starters.length
                  ? starters
                      .map((p) => `${formatMmNumber(p.mm)} mm`)
                      .join(" + ")
                  : "None"
              }
              note={
                betweenWalls
                  ? `Stretches ${STARTER_MIN_MM}–${STARTER_MAX_MM} mm to fit, on the tracks of the building wall. Two share what's left evenly.`
                  : slidable
                    ? `One piece that stretches ${STARTER_MIN_MM}–${STARTER_MAX_MM} mm, on the tracks of the building wall. Drag to change it: the free end moves.`
                    : heldBothEnds
                      ? `One piece that stretches ${STARTER_MIN_MM}–${STARTER_MAX_MM} mm, on the tracks of the building wall. Move the joint to change it.`
                      : `One piece that stretches ${STARTER_MIN_MM}–${STARTER_MAX_MM} mm. Move the door or window to change it.`
              }
            >
              {slidable && (
                <StarterSlider
                  // Starts again when the wall changes elsewhere.
                  key={`${wall.id}-${builtMm}`}
                  width={starters[0]?.mm ?? null}
                  onCommit={(w) =>
                    setBuilt(builtMm - (starters[0]?.mm ?? 0) + w)
                  }
                />
              )}
            </Group>
          )}
          <Group
            label="Doors and glass"
            note={`A door shows the places on your partitions where a ${OPENING_PANEL_MM} mm ö.Wall door fits. A glass panel goes in the middle of this wall: ${GLASS_WIDTHS_MM.join(", ")} mm wide, floor to ceiling, and it doesn't open.`}
          >
            <div className="flex gap-2">
              <Button
                variant="outline"
                className="h-10 flex-1"
                onClick={() => onTool("door")}
              >
                <Plus /> Add a door
              </Button>
              <Button
                variant="outline"
                className="h-10 flex-1"
                onClick={() => addTo(wall, "window")}
              >
                <Plus /> Add glass panel
              </Button>
            </div>
          </Group>
          {confidence(wall.confidence)}
          <DeleteButton onClick={onDelete}>Delete wall</DeleteButton>
        </Section>
      );
    }

    if (onEditExisting) {
      return (
        <Section
          title="Existing wall"
          badge={<Badge variant="secondary">From your plan</Badge>}
          description="Part of your flat. It's changed in Existing walls."
        >
          <div className="flex flex-col gap-1.5">
            {wall.kind && (
              <Row label="Type of wall">{KIND_LABEL[wall.kind]}</Row>
            )}
            {scale && (
              <>
                <Row label="Length">{formatMm(toMetres(scale, length))}</Row>
                <Row label="Thickness">
                  {formatMm(toMetres(scale, wall.thickness))}
                </Row>
              </>
            )}
          </div>
          <Button
            variant="outline"
            className="self-start"
            onClick={onEditExisting}
          >
            <ArrowLeft /> Edit in Existing walls
          </Button>
        </Section>
      );
    }

    const description =
      phase === "review"
        ? "Found by our AI. If it's off, drag the handles on its faces before you confirm the plan."
        : locked
          ? wall.kind
            ? "Structural, so it stays where it is."
            : "We couldn't tell if this wall is structural, so it stays where it is."
          : "Non-structural, so you can move it, change its length or remove it.";
    return (
      <Section
        title="Permanent wall"
        badge={<Badge variant="secondary">From your plan</Badge>}
        description={description}
      >
        {phase === "review" ? (
          <Group
            label="Type of wall"
            note={wall.kind ? KIND_NOTE[wall.kind] : undefined}
          >
            <ToggleGroup
              value={
                wall.kind
                  ? [wall.kind === "gable-end" ? "structural" : wall.kind]
                  : []
              }
              onValueChange={(v) =>
                v[0] &&
                dispatch({
                  type: "set-wall-kind",
                  id: wall.id,
                  kind: v[0] as WallKind,
                })
              }
              aria-label="Type of wall"
              className="flex-wrap"
            >
              {WALL_KINDS.map((k) => (
                <ToggleGroupItem key={k} value={k} size="sm">
                  {KIND_LABEL[k]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Group>
        ) : (
          wall.kind && (
            <Row label="Type of wall">
              {KIND_LABEL[wall.kind]}
              {canHack(wall) ? " (can be hacked)" : ""}
            </Row>
          )
        )}
        {!scale ? (
          <div className="flex flex-col gap-3 rounded-lg bg-muted p-4">
            <p className="text-sm">Lengths show once the plan has a scale.</p>
            <Button
              variant="secondary"
              className="h-10"
              onClick={() => onScaleFromWall(wall.id)}
            >
              I know this wall&apos;s length
            </Button>
          </div>
        ) : locked ? (
          <Row label="Length">{formatMm(toMetres(scale, length))}</Row>
        ) : joinedBothEnds(doc, wall) ? (
          <Group label="Length" note={JOINED_NOTE}>
            <p className="text-sm tabular-nums">
              {formatMm(toMetres(scale, length))}
            </p>
          </Group>
        ) : (
          <Group
            label="Length"
            htmlFor="plan-length-field"
            note="Measured along the middle of the wall."
          >
            <MmField
              id="plan-length-field"
              value={mmOf(length)}
              step={50}
              onCommit={(mm) =>
                dispatch({
                  type: "set-wall-length",
                  id: wall.id,
                  length: unitsOf(Math.max(100, Math.round(mm / 10) * 10)),
                })
              }
            />
          </Group>
        )}
        {scale &&
          (phase === "review" ? (
            <Group
              label="Thickness"
              htmlFor="wall-thickness-field"
              note="HDB walls are usually 150–200 mm if structural, about 100 mm otherwise."
            >
              <MmField
                id="wall-thickness-field"
                value={mmOf(wall.thickness)}
                step={10}
                onCommit={(mm) =>
                  dispatch({
                    type: "set-wall-thickness",
                    id: wall.id,
                    thickness: unitsOf(Math.max(50, Math.round(mm / 10) * 10)),
                  })
                }
              />
            </Group>
          ) : (
            <Row label="Thickness">
              {formatMm(toMetres(scale, wall.thickness))}
            </Row>
          ))}
        {!locked && (
          <Group label="Add to this wall">
            <div className="flex gap-2">
              <Button
                variant="outline"
                className="h-10 flex-1"
                onClick={() => addTo(wall, "door")}
              >
                <Plus /> Door
              </Button>
              <Button
                variant="outline"
                className="h-10 flex-1"
                onClick={() => addTo(wall, "window")}
              >
                <Plus /> Window
              </Button>
            </div>
          </Group>
        )}
        {confidence(wall.confidence)}
        {locked ? (
          <LockNote>
            Structural walls can&apos;t be moved or deleted. To split a room,
            add a partition wall instead.
          </LockNote>
        ) : (
          <DeleteButton onClick={onDelete}>Delete wall</DeleteButton>
        )}
      </Section>
    );
  }

  // ------------------------------------------------------- doors and windows
  if (opening) {
    const host = doc.walls.find((w) => w.id === opening.wallId);
    // The flip arrows turn with the door's wall, so "along" and "across"
    // point the way they do on the plan.
    const hostEnds = host && wallEnds(doc, host);
    const wallTurn = hostEnds
      ? Math.round(
          (Math.atan2(
            hostEnds[1].y - hostEnds[0].y,
            hostEnds[1].x - hostEnds[0].x,
          ) *
            180) /
            Math.PI,
        )
      : 0;
    const turnWithWall = { rotate: `${wallTurn}deg` };
    const onPartition = host?.origin === "user";
    const width = mmOf(opening.width);
    const setWidth = (mm: number) =>
      dispatch({
        type: "set-opening-width",
        id: opening.id,
        width: unitsOf(mm),
      });
    // Any door or window can move, even in a structural wall: the plan may
    // be wrong, and the user knows their flat. Plan ones can change width.
    const description = onPartition
      ? "Drag it along its wall to move it."
      : "Drag it along its wall to move it, or drag its ends to change its width.";

    if (opening.type === "door") {
      return (
        <Section title="Door" description={description}>
          {onPartition ? (
            <Group
              label="Width"
              note={`Fixed at ${formatMmNumber(OPENING_PANEL_MM)} × ${formatMmNumber(DOOR_HEIGHT_M * 1000)} mm to match the real ö.Wall door.`}
            >
              <div className="flex h-10 items-center justify-between gap-2 rounded-lg bg-muted px-3 text-sm">
                <span>{formatMmNumber(OPENING_PANEL_MM)} mm</span>
                <Badge variant="secondary">ö.Wall door module</Badge>
              </div>
            </Group>
          ) : width === null ? (
            <Row label="Width">
              {width === null
                ? "Set the scale to measure"
                : `${formatMmNumber(width)} mm`}
            </Row>
          ) : (
            <Group
              label="Width"
              htmlFor="door-width-field"
              note="Typical in Singapore homes; type another width if yours differs."
            >
              <div
                role="group"
                aria-label="Typical door widths"
                className="flex gap-1 rounded-lg bg-muted p-1"
              >
                {DOOR_SIZES.map(({ mm, use }) => (
                  <button
                    key={mm}
                    type="button"
                    aria-pressed={Math.abs(mm - width) < 5}
                    onClick={() => setWidth(mm)}
                    className="flex h-11 flex-1 flex-col items-center justify-center rounded-md border border-transparent text-sm leading-tight outline-none hover:bg-card/60 focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:border-primary aria-pressed:bg-card"
                  >
                    {mm}
                    <span className="text-sm text-muted-foreground">{use}</span>
                  </button>
                ))}
              </div>
              <MmField
                id="door-width-field"
                label="width"
                value={width}
                step={50}
                onCommit={(mm) =>
                  setWidth(
                    Math.min(1200, Math.max(500, Math.round(mm / 10) * 10)),
                  )
                }
              />
            </Group>
          )}
          <Group
            label="Opening"
            note="Flip side swings it into the other room; flip hinge hangs it from the other end."
          >
            <div className="flex gap-2">
              <Button
                variant="outline"
                className="h-10 flex-1"
                onClick={() =>
                  dispatch({ type: "flip-door", id: opening.id, flip: "swing" })
                }
              >
                <ArrowUpDown style={turnWithWall} /> Flip side
              </Button>
              <Button
                variant="outline"
                className="h-10 flex-1"
                onClick={() =>
                  dispatch({ type: "flip-door", id: opening.id, flip: "hinge" })
                }
              >
                <ArrowLeftRight style={turnWithWall} /> Flip hinge
              </Button>
            </div>
          </Group>
          {confidence(opening.confidence)}
          <DeleteButton onClick={onDelete}>Delete door</DeleteButton>
        </Section>
      );
    }

    return (
      <Section
        title={onPartition ? "Glass panel" : "Window"}
        badge={
          onPartition ? <Badge variant="secondary">ö.Wall</Badge> : undefined
        }
        description={
          onPartition
            ? "Lets light through like a window, but it's part of your ö.Wall: a full-height panel that doesn't open. Drag it along the wall to move it, or drag its ends to resize it."
            : description
        }
      >
        {width === null ? (
          <Row label="Width">Set the scale to measure</Row>
        ) : (
          <Group
            label="Width"
            htmlFor="window-width-field"
            note={
              onPartition
                ? `Glass comes in ${GLASS_WIDTHS_MM.join(", ")} mm panels, so it steps by ${GLASS_STEP_MM} mm from ${GLASS_MIN_MM} mm. Built as ${splitGlass(width).join(" + ")} mm.`
                : "Steps by 100 mm"
            }
          >
            <MmField
              id="window-width-field"
              label="width"
              value={width}
              step={onPartition ? GLASS_STEP_MM : 100}
              onCommit={(mm) =>
                setWidth(
                  onPartition
                    ? glassRunMm(mm)
                    : Math.max(100, Math.round(mm / 100) * 100),
                )
              }
            />
          </Group>
        )}
        {confidence(opening.confidence)}
        <DeleteButton onClick={onDelete}>
          {onPartition ? "Delete glass panel" : "Delete window"}
        </DeleteButton>
      </Section>
    );
  }

  // ----------------------------------------------------------------- points
  const role = nodeRole(doc, node!.id);
  const removal = deleteNode(doc, phase, node!.id);
  const about = {
    loose: ["Loose point", "Not part of any wall."],
    end: [
      "End of a wall",
      doc.walls.some(
        (w) =>
          (w.from === node!.id || w.to === node!.id) && isWallLocked(phase, w),
      )
        ? "Part of a structural wall from your plan, so it stays where it is."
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
    <Section title={about[0]} description={about[1]}>
      {!removal.ok && role !== "end" && (
        <p className="text-sm text-muted-foreground">{removal.error}</p>
      )}
      {removal.ok && (
        <DeleteButton onClick={onDelete}>Delete point</DeleteButton>
      )}
    </Section>
  );
}
