"use client";

import { Button } from "@/lib/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/lib/ui/tooltip";
import type { Phase } from "../types";

export type View = "2d" | "3d";

interface Props {
  phase: Phase;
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
