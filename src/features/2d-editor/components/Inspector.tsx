"use client";

import type { ReactNode } from "react";
import { Separator } from "@/lib/ui/separator";
import type { EditorState } from "../state";
import { WallSummary } from "./PanelCard";
import { SidePanel } from "./SidePanel";

/**
 * The panel docked beside the canvas. At the top, the card for the part of
 * the editor that's open, then whatever is being worked on: the selection,
 * or the tool in use. Below it, the plan as a whole.
 */
export function Inspector({
  state,
  card,
  context,
  part,
}: {
  state: EditorState;
  /** The open part's card: sizes, checking the plan, or the layout. */
  card: ReactNode;
  /** The selection or tool panel. */
  context: ReactNode;
  /** The part of the editor that's open, as in the nav bar. */
  part: number;
}) {
  const { doc, phase } = state;
  return (
    <SidePanel
      label="Selection properties"
      // The ö.Wall summary, pinned at the foot of New walls, always in view.
      footer={
        part === 3 && phase !== "empty" ? <WallSummary doc={doc} /> : undefined
      }
    >
      {phase === "empty" ? (
        <p className="text-sm text-muted-foreground">
          Open a floor plan to begin: start with a template, upload a plan, or
          start blank.
        </p>
      ) : (
        <>
          {card}
          {card && part !== 1 && context && <Separator />}
          {/* Size & height is only its card; the layout adds its panels. */}
          {part !== 1 && context}
        </>
      )}
    </SidePanel>
  );
}
