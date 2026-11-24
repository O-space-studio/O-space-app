"use client";

import {
  AppWindow,
  CircleDot,
  DoorOpen,
  Move,
  MousePointer2,
  PenLine,
  Redo2,
  Ruler,
  Undo2,
} from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { cn } from "cn";
import { Kbd } from "@/lib/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/lib/ui/tooltip";
import type { Tool } from "../types";
import { useUndoKeys } from "./useIsMac";

const TOOLS: { tool: Tool; label: string; key: string; icon: ReactElement }[] =
  [
    { tool: "select", label: "Select", key: "V", icon: <MousePointer2 /> },
    { tool: "move", label: "Move", key: "H", icon: <Move /> },
    { tool: "wall", label: "Wall", key: "W", icon: <PenLine /> },
    { tool: "node", label: "Point", key: "P", icon: <CircleDot /> },
    { tool: "door", label: "Door", key: "D", icon: <DoorOpen /> },
    { tool: "window", label: "Window", key: "N", icon: <AppWindow /> },
    { tool: "measure", label: "Measure", key: "M", icon: <Ruler /> },
  ];

const DESCRIBE: Partial<Record<Tool, string>> = {
  move: "Move around the plan",
  wall: "Draw a partition wall",
  node: "Add a point to a wall",
};

const BUTTON =
  "flex h-14 w-14 shrink-0 flex-col items-center justify-center gap-1 rounded-lg text-xs text-foreground transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-muted aria-pressed:font-medium disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-5";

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
   * New walls: only the tools for ö.Wall partitions, with the wall tool
   * named for them. Windows and points belong to the flat's own walls.
   */
  partitions?: boolean;
  onTool: (tool: Tool) => void;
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
      {TOOLS.filter(
        ({ tool: t }) => !(partitions && (t === "window" || t === "node")),
      ).map(({ tool: t, label: name, key, icon }) => {
        const label = partitions && t === "wall" ? "Partition wall" : name;
        const needsScale = onlyScale || (t === "measure" && !scaleKnown);
        return (
          <WithTip
            key={t}
            tip={
              <>
                {DESCRIBE[t] ?? label} <Kbd>{key}</Kbd>
                {needsScale && <span>· set the scale first</span>}
              </>
            }
          >
            <button
              type="button"
              aria-pressed={tool === t}
              aria-keyshortcuts={key}
              onClick={() => onTool(t)}
              className={cn(BUTTON, needsScale && "opacity-50")}
            >
              {icon}
              {label}
            </button>
          </WithTip>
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
