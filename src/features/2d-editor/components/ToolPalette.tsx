"use client";

import {
  AppWindow,
  CircleDot,
  DoorOpen,
  MousePointer2,
  PenLine,
  Ruler,
  Scaling,
} from "lucide-react";
import type { ReactElement } from "react";
import { Kbd } from "@/lib/ui/kbd";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/lib/ui/tooltip";
import type { Tool } from "../types";

const TOOLS: { tool: Tool; label: string; key: string; icon: ReactElement }[] =
  [
    { tool: "select", label: "Select", key: "V", icon: <MousePointer2 /> },
    { tool: "wall", label: "Draw wall", key: "W", icon: <PenLine /> },
    { tool: "node", label: "Add point", key: "P", icon: <CircleDot /> },
    { tool: "door", label: "Add door", key: "D", icon: <DoorOpen /> },
    { tool: "window", label: "Add window", key: "N", icon: <AppWindow /> },
    { tool: "measure", label: "Measure", key: "M", icon: <Ruler /> },
    { tool: "calibrate", label: "Set scale", key: "C", icon: <Scaling /> },
  ];

/** The editing tools as a vertical HUD over the left edge of the canvas. */
export function ToolPalette({
  tool,
  scaleKnown,
  onTool,
}: {
  tool: Tool;
  scaleKnown: boolean;
  onTool: (tool: Tool) => void;
}) {
  return (
    <ToggleGroup
      orientation="vertical"
      value={[tool]}
      // Every item's value comes from TOOLS, so it's always a Tool.
      onValueChange={(v) => v[0] && onTool(v[0] as Tool)}
      aria-label="Tools"
      className="absolute top-3 left-3 gap-1.5 rounded-xl bg-background/90 p-1.5 shadow-sm ring-1 ring-foreground/10 backdrop-blur"
    >
      {TOOLS.map(({ tool: t, label, key, icon }) => {
        const needsScale = t === "measure" && !scaleKnown;
        return (
          <Tooltip key={t}>
            <TooltipTrigger
              render={
                <ToggleGroupItem
                  value={t}
                  aria-label={label}
                  className={`h-12! min-w-12! rounded-lg [&_svg]:size-6! ${needsScale ? "opacity-50" : ""}`}
                />
              }
            >
              {icon}
            </TooltipTrigger>
            <TooltipContent side="right">
              {label} <Kbd className="ml-1">{key}</Kbd>
              {needsScale && <div>Set the scale first</div>}
            </TooltipContent>
          </Tooltip>
        );
      })}
    </ToggleGroup>
  );
}
