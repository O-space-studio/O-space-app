"use client";

import { ChevronDown, RotateCcw, RotateCw, Trash2 } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
} from "react";
import type { Furniture } from "@/lib/schema";
import { Button } from "@/lib/ui/button";
import { Slider } from "@/lib/ui/slider";
import { cn } from "@/lib/utils";
import {
  FURNITURE,
  FURNITURE_COLOURS,
  FURNITURE_TYPES,
  fitSpot,
  floorWalls,
  hitsWall,
  placeSpot,
  resizable,
  sizeOf,
  sizeRange,
} from "../furniture3d";
import { roomAtPoint, type Rooms } from "../rooms";
import { newFurnitureId, type Action } from "../state";
import type { Doc, Picked } from "../types";
import { fromFloor } from "../walls3d";
import { FURNITURE_ICON } from "./icons";
import { Swatch } from "./pickers";

const first = (v: number | readonly number[]) =>
  typeof v === "number" ? v : v[0];
const metres = (v: number) => `${Number(v.toFixed(2))} m`;

/**
 * A slider that changes a piece live while it's dragged, as one undo step.
 * `move` turns the slider's value into a change, or null if it doesn't fit.
 */
function LiveSlider({
  label,
  value,
  min,
  max,
  step,
  move,
  dispatch,
  id,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  move: (v: number) => Partial<Furniture> | null;
  dispatch: Dispatch<Action>;
  id: string;
}) {
  const dragging = useRef(false);
  return (
    <Slider
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={[value]}
      onValueChange={(v) => {
        if (!dragging.current) {
          dispatch({ type: "checkpoint" });
          dragging.current = true;
        }
        const change = move(first(v));
        if (change) {
          dispatch({ type: "set-furniture", id, change, live: true });
        }
      }}
      onValueCommitted={() => {
        dragging.current = false;
      }}
    />
  );
}

/** One setting of a piece: its name over its controls. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

/** Everything about one piece: colour, direction, size, and taking it away. */
function PieceEditor({
  doc,
  piece,
  sameRoom,
  dispatch,
  onRemove,
}: {
  doc: Doc;
  piece: Furniture;
  /** Where it may be nudged to: its own room. */
  sameRoom: (at: { x: number; y: number }) => boolean;
  dispatch: Dispatch<Action>;
  onRemove: () => void;
}) {
  const size = sizeOf(piece);
  const usual = FURNITURE[piece.type];
  // A turn or new size that would hit a wall nudges the piece off it.
  const fit = (change: Partial<Furniture>) => {
    const at = fitSpot(doc, { ...piece, ...change }, sameRoom);
    return at && { ...change, ...at };
  };
  const turned = (deg: number) => (((piece.turnDeg + deg) % 360) + 360) % 360;
  const turn = (deg: number) => fit({ turnDeg: turned(deg) });
  const set = (change: Partial<Furniture> | null) =>
    change && dispatch({ type: "set-furniture", id: piece.id, change });
  const resized = size.w !== usual.w || size.d !== usual.d;
  // Each is a search for a spot, so worked out once per render.
  const back = turn(-15);
  const on = turn(15);
  const quarter = turn(90);
  const usualSize = resized ? fit({ w: usual.w, d: usual.d }) : null;

  return (
    <div className="flex flex-col gap-3.5 border-t px-3.5 pt-3 pb-3.5">
      <Row label="Colour">
        <div className="flex flex-wrap gap-1.5">
          {FURNITURE_COLOURS.map((c) => (
            <Swatch
              key={c}
              name={`Colour ${c}`}
              color={c}
              on={piece.color === c}
              size="size-7"
              onClick={() => set({ color: c })}
            />
          ))}
        </div>
      </Row>

      <Row label={`Direction · ${piece.turnDeg}°`}>
        {/* "90°" drops to a second row before the slider gets too short. */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Turn 15° anticlockwise"
            disabled={!back}
            onClick={() => set(back)}
          >
            <RotateCcw />
          </Button>
          <div className="min-w-24 flex-1">
            <LiveSlider
              label="Direction"
              id={piece.id}
              value={piece.turnDeg}
              min={0}
              max={355}
              step={5}
              move={(v) => fit({ turnDeg: v })}
              dispatch={dispatch}
            />
          </div>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Turn 15° clockwise"
            disabled={!on}
            onClick={() => set(on)}
          >
            <RotateCw />
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!quarter}
            title={quarter ? undefined : "There isn't room to turn it here"}
            onClick={() => set(quarter)}
          >
            90°
          </Button>
        </div>
      </Row>

      {resizable(piece.type) && (
        <Row
          label={`Size · ${metres(size.w)} × ${metres(size.d)}${resized ? "" : " (usual)"}`}
        >
          {(["w", "d"] as const).map((side) => {
            const { min, max } = sizeRange(piece.type, side);
            return (
              <div key={side} className="flex items-center gap-2">
                <span className="w-12 shrink-0 text-sm">
                  {side === "w" ? "Width" : "Depth"}
                </span>
                <LiveSlider
                  label={side === "w" ? "Width" : "Depth"}
                  id={piece.id}
                  value={size[side]}
                  min={min}
                  max={max}
                  step={0.05}
                  move={(v) => fit({ [side]: Math.round(v * 100) / 100 })}
                  dispatch={dispatch}
                />
                <span className="w-14 shrink-0 text-right text-sm tabular-nums">
                  {metres(size[side])}
                </span>
              </div>
            );
          })}
          {resized && (
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              disabled={!usualSize}
              onClick={() => set(usualSize)}
            >
              Back to usual size
            </Button>
          )}
        </Row>
      )}

      <Button
        variant="outline"
        size="sm"
        className="self-start"
        onClick={onRemove}
      >
        <Trash2 /> Remove
      </Button>
    </div>
  );
}

/**
 * Furniture. Pick a room and add pieces to it; drag them in the 3D view to
 * move them. Placed pieces are listed by room: open one to change its colour,
 * direction or size, or remove it. For visualising only, not priced.
 */
export function FurnitureTab({
  doc,
  found,
  room,
  onRoom,
  picked,
  onPick,
  dispatch,
}: {
  doc: Doc;
  found: Rooms | null;
  /** The room new pieces go in. */
  room: number;
  onRoom: (room: number) => void;
  picked: Picked;
  onPick: (picked: Picked) => void;
  dispatch: Dispatch<Action>;
}) {
  const pieces = doc.furniture ?? [];
  const chosenId = picked?.kind === "furniture" ? picked.id : null;
  const target = found
    ? Math.min(Math.max(room, 0), found.rooms.length - 1)
    : -1;
  const [noRoom, setNoRoom] = useState<string | null>(null);
  // The walls, built once per render for every piece's wall check.
  const walls = floorWalls(doc);
  const roomOf = (p: { x: number; y: number }) =>
    found ? roomAtPoint(doc, found, p) : -1;

  // Scroll the piece picked in 3D into view in the list.
  const open = useRef<HTMLLIElement>(null);
  useEffect(() => {
    open.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [chosenId]);

  const add = (kind: (typeof FURNITURE_TYPES)[number]) => {
    const r = found?.rooms[target];
    const centre = r && fromFloor(doc, r.centre);
    if (!found || !r || !centre) return;
    // Near the middle of the room, clear of the walls.
    const spot = placeSpot(doc, kind, centre, (at) => roomOf(at) === target);
    if (!spot) {
      setNoRoom(
        `There's no room for a ${FURNITURE[kind].name.toLowerCase()} in ${r.name}.`,
      );
      return;
    }
    setNoRoom(null);
    const id = newFurnitureId(doc);
    dispatch({
      type: "add-furniture",
      id,
      kind,
      at: { x: spot.x, y: spot.y },
      turnDeg: spot.turnDeg,
    });
    onPick({ kind: "furniture", id });
  };

  // The placed pieces, by room, in the rooms' order; any outside them last.
  const groups = [
    ...(found?.rooms.map((r, i) => ({ key: i, name: r.name })) ?? []),
    { key: -1, name: "Outside the rooms" },
  ]
    .map((g) => ({ ...g, pieces: pieces.filter((f) => roomOf(f) === g.key) }))
    .filter((g) => g.pieces.length > 0);

  return (
    <>
      <h3 className="mb-1 text-h4">Furniture</h3>
      <p className="mb-3 text-sm text-muted-foreground">
        Drag a piece in the 3D view to move it, or its blue handles to resize
        it. Furniture is for visualising only and isn&apos;t priced.
      </p>
      <div>
        {!found ? (
          <p className="text-sm text-muted-foreground">
            Add walls that close a room first, then furniture can go in it.
          </p>
        ) : (
          <section aria-label="Add furniture" className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-sm font-medium">Add to</span>
              {found.rooms.map((r, i) => (
                <button
                  key={i}
                  type="button"
                  aria-pressed={i === target}
                  onClick={() => {
                    setNoRoom(null);
                    onRoom(i);
                  }}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-sm",
                    i === target
                      ? "border-primary bg-primary text-primary-foreground"
                      : "bg-background hover:border-foreground/40",
                  )}
                >
                  {r.name}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2">
              {FURNITURE_TYPES.map((kind) => {
                const Icon = FURNITURE_ICON[kind];
                return (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => add(kind)}
                    className="flex items-center gap-2.5 rounded-xl border bg-card px-3 py-2 text-left text-sm hover:border-foreground/40"
                  >
                    <Icon className="size-5 shrink-0" aria-hidden="true" />
                    <span>
                      {FURNITURE[kind].name}
                      <small className="block text-xs text-muted-foreground">
                        {FURNITURE[kind].w} × {FURNITURE[kind].d} m
                      </small>
                    </span>
                  </button>
                );
              })}
            </div>
            {noRoom && (
              <p role="status" className="text-sm text-destructive">
                {noRoom}
              </p>
            )}
          </section>
        )}

        <div className="mt-5 mb-2 flex items-baseline justify-between">
          <p className="text-sm font-medium">In your home · {pieces.length}</p>
          {pieces.length > 1 && (
            <button
              type="button"
              className="text-sm text-muted-foreground underline"
              onClick={() => {
                dispatch({ type: "clear-furniture" });
                onPick(null);
              }}
            >
              Remove all
            </button>
          )}
        </div>
        {pieces.length === 0 && (
          <p className="text-sm text-muted-foreground">Nothing added yet.</p>
        )}
        {groups.map((g) => (
          <section key={g.key} aria-label={g.name} className="mb-3">
            <h4 className="mb-1.5 font-sans text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {g.name} · {g.pieces.length}
            </h4>
            <ul className="flex flex-col gap-1.5">
              {g.pieces.map((f) => {
                const Icon = FURNITURE_ICON[f.type];
                const isOpen = f.id === chosenId;
                const { w, d } = sizeOf(f);
                // Put down in a wall or outside the rooms: shown red in 3D too.
                const misplaced = g.key < 0 || hitsWall(doc, f, walls);
                return (
                  <li
                    key={f.id}
                    ref={isOpen ? open : undefined}
                    className={cn(
                      // Clear of the tab bar when scrolled into view.
                      "scroll-mt-20 rounded-xl border bg-card",
                      isOpen && "border-primary",
                      misplaced && "border-destructive",
                    )}
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() =>
                        onPick(isOpen ? null : { kind: "furniture", id: f.id })
                      }
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left"
                    >
                      <Icon className="size-5 shrink-0" aria-hidden="true" />
                      <span className="flex-1">
                        {FURNITURE[f.type].name}
                        <small className="block text-xs text-muted-foreground">
                          {metres(w)} × {metres(d)} · {f.turnDeg}°
                        </small>
                        {misplaced && (
                          <small className="block text-xs text-destructive">
                            {g.key < 0 ? "Outside the rooms" : "In a wall"}:
                            drag it clear
                          </small>
                        )}
                      </span>
                      <span
                        aria-hidden="true"
                        className="size-5 rounded-full border"
                        style={{ backgroundColor: f.color }}
                      />
                      <ChevronDown
                        aria-hidden="true"
                        className={cn(
                          "size-4 text-muted-foreground transition-transform",
                          isOpen && "rotate-180",
                        )}
                      />
                    </button>
                    {isOpen && (
                      <PieceEditor
                        doc={doc}
                        piece={f}
                        sameRoom={(at) => g.key < 0 || roomOf(at) === g.key}
                        dispatch={dispatch}
                        onRemove={() => {
                          dispatch({ type: "delete-furniture", id: f.id });
                          onPick(null);
                        }}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
