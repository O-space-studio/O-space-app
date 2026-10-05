"use client";

import {
  AppWindow,
  ChevronDown,
  DoorOpen,
  Download,
  FilePlus,
  FolderOpen,
  ImagePlus,
  Maximize,
  MousePointer2,
  PenLine,
  Redo2,
  Ruler,
  Scaling,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { Button } from "@/lib/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/lib/ui/dropdown-menu";
import { Separator } from "@/lib/ui/separator";
import { ToggleGroup, ToggleGroupItem } from "@/lib/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/lib/ui/tooltip";
import { SAMPLES } from "../samples";
import type { Phase, Tool } from "../types";

const TOOLS: { tool: Tool; label: string; key: string; icon: ReactElement }[] =
  [
    { tool: "select", label: "Select", key: "V", icon: <MousePointer2 /> },
    { tool: "wall", label: "Draw wall", key: "W", icon: <PenLine /> },
    { tool: "door", label: "Add door", key: "D", icon: <DoorOpen /> },
    { tool: "window", label: "Add window", key: "N", icon: <AppWindow /> },
    { tool: "measure", label: "Measure", key: "M", icon: <Ruler /> },
    { tool: "calibrate", label: "Set scale", key: "C", icon: <Scaling /> },
  ];

function IconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={label}
            onClick={onClick}
            disabled={disabled}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

interface Props {
  phase: Phase;
  tool: Tool;
  scaleKnown: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onTool: (tool: Tool) => void;
  onUndo: () => void;
  onRedo: () => void;
  onFit: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onLoadSample: (id: string) => void;
  onOpenFile: () => void;
  onAddUnderlay: () => void;
  onNewBlank: () => void;
  onExport: () => void;
}

export function Toolbar(props: Props) {
  const { phase, tool, scaleKnown } = props;
  return (
    <header className="flex flex-wrap items-center gap-2 border-b bg-background px-3 py-2">
      <h1 className="mr-2 text-sm font-semibold tracking-tight">2D editor</h1>

      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
          File
          <ChevronDown />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-72">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Try a sample</DropdownMenuLabel>
            {SAMPLES.map((s) => (
              <DropdownMenuItem
                key={s.id}
                onClick={() => props.onLoadSample(s.id)}
                className="flex-col items-start gap-0"
              >
                <span>{s.label}</span>
                <span className="text-xs text-muted-foreground">
                  {s.description}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={props.onOpenFile}>
            <FolderOpen />
            Open floor plan JSON…
          </DropdownMenuItem>
          <DropdownMenuItem onClick={props.onNewBlank}>
            <FilePlus />
            Start blank
          </DropdownMenuItem>
          <DropdownMenuItem onClick={props.onAddUnderlay}>
            <ImagePlus />
            Add image to trace over…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={props.onExport}
            disabled={phase !== "edit"}
          >
            <Download />
            Export layout (JSON)
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Separator orientation="vertical" className="mx-1 h-6" />

      <ToggleGroup<Tool>
        value={[tool]}
        onValueChange={(v) => v[0] && props.onTool(v[0])}
        aria-label="Tools"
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
                    className={needsScale ? "opacity-50" : undefined}
                  />
                }
              >
                {icon}
              </TooltipTrigger>
              <TooltipContent>
                {label} <kbd className="ml-1 font-mono opacity-70">{key}</kbd>
                {needsScale && <div>Set the scale first</div>}
              </TooltipContent>
            </Tooltip>
          );
        })}
      </ToggleGroup>

      <div className="ml-auto flex items-center gap-1">
        <IconButton
          label="Undo (Ctrl+Z)"
          onClick={props.onUndo}
          disabled={!props.canUndo}
        >
          <Undo2 />
        </IconButton>
        <IconButton
          label="Redo (Ctrl+Shift+Z)"
          onClick={props.onRedo}
          disabled={!props.canRedo}
        >
          <Redo2 />
        </IconButton>
        <Separator orientation="vertical" className="mx-1 h-6" />
        <IconButton label="Zoom out" onClick={props.onZoomOut}>
          <ZoomOut />
        </IconButton>
        <IconButton label="Zoom in" onClick={props.onZoomIn}>
          <ZoomIn />
        </IconButton>
        <IconButton label="Fit to screen (F)" onClick={props.onFit}>
          <Maximize />
        </IconButton>
      </div>
    </header>
  );
}
