"use client";

import {
  AppWindow,
  Columns2,
  DoorOpen,
  MousePointer2,
  PenLine,
  Redo2,
  Ruler,
  SquareSplitHorizontal,
  Undo2,
} from "lucide-react";
import { Fragment, type ReactElement, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Kbd } from "@/lib/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/lib/ui/tooltip";
import { GLASS_WIDTHS_MM } from "../glass";
import type { Tool } from "../types";
import { useUndoKeys } from "./useIsMac";

const TOOLS: { tool: Tool; label: string; key: string; icon: ReactElement }[] =
  [
    { tool: "select", label: "Select", key: "V", icon: <MousePointer2 /> },
    { tool: "wall", label: "Wall", key: "W", icon: <PenLine /> },
    { tool: "door", label: "Door", key: "D", icon: <DoorOpen /> },
    { tool: "window", label: "Window", key: "N", icon: <AppWindow /> },
    { tool: "measure", label: "Measure", key: "M", icon: <Ruler /> },
  ];

const DESCRIBE: Partial<Record<Tool, string>> = {
  wall: "Draw a partition wall",
};

/**
 * A second line for the tool whose job changes between the two wall steps.
 * Window and Glass panel sit in the same place with the same key: both put
 * glass in a wall, but one records the flat's windows and the other adds
 * ö.Wall glass panels you buy.
 */
function explain(tool: Tool, partitions: boolean) {
  if (tool !== "window") return null;
  return partitions
    ? `An ö.Wall panel made of glass, for your partitions. Like a window it lets light through, but it runs floor to ceiling, doesn't open, and comes in ${GLASS_WIDTHS_MM.join(", ")} mm widths. The flat's own windows are marked in Existing walls.`
    : "Glass your flat already has, in its own walls, where light and air come in. In New walls this tool becomes Glass panel, for your ö.Wall partitions.";
}

export const BUTTON =
  "flex h-14 min-w-14 shrink-0 flex-col items-center justify-center gap-1 rounded-lg px-2 whitespace-nowrap text-xs text-foreground transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-muted aria-pressed:font-medium disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-5";

function WithTip({
  tip,
  children,
}: {
  tip: ReactNode;
  children: ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side="top">{tip}</TooltipContent>
    </Tooltip>
  );
}

/** The editing tools and undo/redo, as a bar along the bottom of the canvas. */
export function ToolPalette({
  tool,
  scaleKnown,
  onlyScale = false,
  partitions = false,
  onTool,
  boundary = false,
  onBoundary,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}: {
  tool: Tool;
  scaleKnown: boolean;
  /** The plan needs its scale before anything else, so every tool waits. */
  onlyScale?: boolean;
  /**
   * New walls: the tools for ö.Wall partitions, so the wall tool draws a
   * partition and the window tool adds glass panels.
   */
  partitions?: boolean;
  onTool: (tool: Tool) => void;
  /** Room boundaries are being drawn, so no other tool shows as in hand. */
  boundary?: boolean;
  /** New walls: start or stop drawing room boundaries. */
  onBoundary?: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}) {
  const { undo: undoKeys, redo: redoKeys } = useUndoKeys();
  return (
    <div
      role="toolbar"
      aria-label="Editing tools"
      className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl border bg-card p-1.5 shadow-md"
    >
      {TOOLS.map(({ tool: t, label: name, key, icon: plain }) => {
        const icon = partitions && t === "window" ? <Columns2 /> : plain;
        const label = !partitions
          ? name
          : t === "wall"
            ? "Partition wall"
            : t === "window"
              ? "Glass panel"
              : name;
        const needsScale = onlyScale || (t === "measure" && !scaleKnown);
        const more = explain(t, partitions);
        return (
          <Fragment key={t}>
            <WithTip
              tip={
                <span className="flex flex-col gap-1">
                  <span>
                    {DESCRIBE[t] ?? label} <Kbd>{key}</Kbd>
                    {needsScale && <span> · set the scale first</span>}
                  </span>
                  {more && <span className="text-background/70">{more}</span>}
                </span>
              }
            >
              <button
                type="button"
                aria-pressed={tool === t && !boundary}
                aria-keyshortcuts={key}
                onClick={() => onTool(t)}
                className={cn(BUTTON, needsScale && "opacity-50")}
              >
                {icon}
                {label}
              </button>
            </WithTip>
            {t === "wall" && partitions && onBoundary && (
              <WithTip
                tip={
                  <span className="flex flex-col gap-1">
                    <span>
                      Draw a room boundary <Kbd>B</Kbd>
                    </span>
                    <span className="text-background/70">
                      Splits a room virtually (without a physical wall)
                    </span>
                  </span>
                }
              >
                <button
                  type="button"
                  aria-pressed={boundary}
                  aria-keyshortcuts="B"
                  onClick={onBoundary}
                  className={BUTTON}
                >
                  <SquareSplitHorizontal />
                  Boundary
                </button>
              </WithTip>
            )}
          </Fragment>
        );
      })}
      <span aria-hidden="true" className="mx-1.5 h-8 w-px shrink-0 bg-border" />
      <WithTip
        tip={
          <>
            Undo <Kbd>{undoKeys}</Kbd>
          </>
        }
      >
        <button
          type="button"
          aria-keyshortcuts="Control+Z Meta+Z"
          disabled={!canUndo}
          onClick={onUndo}
          className={BUTTON}
        >
          <Undo2 />
          Undo
        </button>
      </WithTip>
      <WithTip
        tip={
          <>
            Redo <Kbd>{redoKeys}</Kbd>
          </>
        }
      >
        <button
          type="button"
          aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z"
          disabled={!canRedo}
          onClick={onRedo}
          className={BUTTON}
        >
          <Redo2 />
          Redo
        </button>
      </WithTip>
    </div>
  );
}
