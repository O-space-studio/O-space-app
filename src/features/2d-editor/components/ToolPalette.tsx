"use client";

import {
  AppWindow,
  BrickWall,
  Columns3,
  DoorOpen,
  MousePointer2,
  Redo2,
  Ruler,
  SquareSplitHorizontal,
  Undo2,
} from "lucide-react";
import { Fragment, type ReactElement, type ReactNode } from "react";
import { GLASS } from "@/lib/ui/glass";
import { cn } from "@/lib/utils";
import { Kbd } from "@/lib/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/lib/ui/tooltip";
import { GLASS_WIDTHS_MM } from "../glass";
import type { Tool } from "../types";
import { useUndoKeys } from "./useIsMac";

/** The two wall buttons are both the wall tool: `owall` says which kind it draws. */
const TOOLS: {
  tool: Tool;
  owall?: boolean;
  label: string;
  key: string;
  icon: ReactElement;
  tip: string;
  more?: string;
}[] = [
  {
    tool: "select",
    label: "Select",
    key: "V",
    icon: <MousePointer2 />,
    tip: "Select",
  },
  {
    tool: "wall",
    owall: false,
    label: "Wall",
    key: "W",
    icon: <BrickWall />,
    tip: "Draw a wall your flat already has",
    more: "Its outside walls and any you're keeping, at any thickness.",
  },
  {
    tool: "wall",
    owall: true,
    label: "ö.Wall",
    key: "O",
    icon: <Columns3 />,
    tip: "Draw an ö.Wall partition",
    more: "A new wall of ö.Wall panels, the part you buy.",
  },
  { tool: "door", label: "Door", key: "D", icon: <DoorOpen />, tip: "Door" },
  {
    tool: "window",
    label: "Window",
    key: "N",
    icon: <AppWindow />,
    tip: "Window",
    more: `On the flat's own walls, a window it already has. On an ö.Wall, glass panels: floor to ceiling, fixed, in ${GLASS_WIDTHS_MM.join(", ")} mm widths.`,
  },
  {
    tool: "measure",
    label: "Measure",
    key: "M",
    icon: <Ruler />,
    tip: "Measure",
  },
];

export const BUTTON =
  "flex h-14 min-w-14 shrink-0 flex-col items-center justify-center gap-1 rounded-lg px-2 whitespace-nowrap text-xs text-foreground transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-secondary aria-pressed:font-medium aria-pressed:text-secondary-foreground disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-5";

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
  owall,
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
  /** The wall tool draws ö.Walls, not the flat's own walls. */
  owall: boolean;
  onTool: (tool: Tool, owall?: boolean) => void;
  /** Room boundaries are being drawn, so no other tool shows as in hand. */
  boundary?: boolean;
  /** Start or stop drawing room boundaries; no button without it. */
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
      className={cn(
        "flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl p-1.5",
        GLASS,
      )}
    >
      {TOOLS.map(({ tool: t, owall: kind, label, key, icon, tip, more }) => {
        const needsScale = onlyScale || (t === "measure" && !scaleKnown);
        const pressed =
          tool === t && !boundary && (kind === undefined || kind === owall);
        return (
          <Fragment key={key}>
            <WithTip
              tip={
                <span className="flex flex-col gap-1">
                  <span>
                    {tip} <Kbd>{key}</Kbd>
                    {needsScale && <span> · set the scale first</span>}
                  </span>
                  {more && <span className="text-background/70">{more}</span>}
                </span>
              }
            >
              <button
                type="button"
                aria-pressed={pressed}
                aria-keyshortcuts={key}
                onClick={() => onTool(t, kind)}
                className={cn(BUTTON, needsScale && "opacity-50")}
              >
                {icon}
                {label}
              </button>
            </WithTip>
            {kind && onBoundary && (
              <WithTip
                tip={
                  <span className="flex flex-col gap-1">
                    <span>
                      Draw a zone divider <Kbd>B</Kbd>
                    </span>
                    <span className="text-background/70">
                      An invisible line across open floor that splits it into
                      two rooms, like kitchen and living. Nothing is built.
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
                  Zone divider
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
