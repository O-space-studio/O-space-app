"use client";

import {
  ChevronDown,
  Download,
  FilePlus,
  FolderOpen,
  ImagePlus,
} from "lucide-react";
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
import { Tooltip, TooltipContent, TooltipTrigger } from "@/lib/ui/tooltip";
import { SAMPLES } from "../samples";
import type { Phase } from "../types";

export type View = "2d" | "3d";

interface Props {
  phase: Phase;
  onLoadSample: (id: string) => void;
  onOpenFile: () => void;
  onAddUnderlay: () => void;
  onNewBlank: () => void;
  onExport: () => void;
  view: View;
  /** Why 3D isn't available yet, or null when it is. */
  no3d: string | null;
  onView: (view: View) => void;
}

export function Toolbar(props: Props) {
  const { phase } = props;
  return (
    <header className="flex flex-wrap items-center gap-2 border-b bg-background px-3 py-2">
      <h1 className="mr-2 font-sans text-caption">2D editor</h1>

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

      {phase !== "empty" && (
        <div className="flex items-center rounded-lg border p-0.5">
          <Button
            variant={props.view === "2d" ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={props.view === "2d"}
            onClick={() => props.onView("2d")}
          >
            2D
          </Button>
          <Tooltip>
            {/* A disabled button gets no pointer events, so the span carries the tooltip. */}
            <TooltipTrigger render={<span />}>
              <Button
                variant={props.view === "3d" ? "secondary" : "ghost"}
                size="sm"
                aria-pressed={props.view === "3d"}
                disabled={!!props.no3d}
                onClick={() => props.onView("3d")}
              >
                3D
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {props.no3d ?? "See the walls in 3D and choose finishes"}
            </TooltipContent>
          </Tooltip>
        </div>
      )}
    </header>
  );
}
