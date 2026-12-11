"use client";

import { CollapsibleLegend } from "@/lib/ui/collapsible-legend";
import { OWALL_TOP_COLOR } from "../walls3d";
import { KeyRow, LEGEND } from "./CanvasChips";

/** Which walls and zone dividers are which in the 3D view, like the 2D editor's legend. */
export function WallLegend() {
  return (
    <CollapsibleLegend title="Legend" className={LEGEND}>
      <ul className="flex flex-col gap-2 text-sm text-muted-foreground">
        <KeyRow
          swatch={
            // The olive on top of an ö.Wall in 3D, so the same in both modes.
            <>
              <rect y="3.5" width="30" height="7" fill={OWALL_TOP_COLOR} />
              <path d="M15 3.5v7" strokeWidth="1" stroke="#e4e6d6" />
            </>
          }
        >
          Partition wall (ö.Wall)
        </KeyRow>
        <KeyRow
          swatch={
            <rect
              x="0.75"
              y="3.5"
              width="28.5"
              height="7"
              strokeWidth="1.5"
              className="fill-background stroke-foreground"
            />
          }
        >
          Existing wall
        </KeyRow>
        <KeyRow
          swatch={
            // The violet of a zone divider's dashes on the 3D floor.
            <path
              d="M1 7h28"
              strokeWidth="2"
              strokeDasharray="5 3"
              strokeLinecap="round"
              stroke="#8b5cf6"
            />
          }
        >
          Zone divider (not built)
        </KeyRow>
      </ul>
    </CollapsibleLegend>
  );
}
