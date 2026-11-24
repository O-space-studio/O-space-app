"use client";

import type { ReactNode } from "react";
import { Separator } from "@/lib/ui/separator";
import type { EditorState } from "../state";
import { PanelCard } from "./PanelCard";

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
  selected = false,
}: {
  state: EditorState;
  /** The open part's card: sizes, checking the plan, or the layout. */
  card: ReactNode;
  /** The selection or tool panel. */
  context: ReactNode;
  /** The part of the editor that's open, as in the nav bar. */
  part: number;
  /**
   * Something on the plan is selected: on New walls the panel then shows
   * only it, in place of the overview.
   */
  selected?: boolean;
}) {
  const { doc, phase } = state;
  return (
    <aside
      aria-label="Selection properties"
      className="flex max-h-[55vh] w-full shrink-0 flex-col overflow-hidden rounded-xl border bg-card md:max-h-none md:w-80 lg:w-[22rem]"
    >
      {/* Room at the foot for the floating Back and Next. */}
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-5 pb-24">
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
            {/* The ö.Wall summary, always there on New walls. */}
            {part === 3 && !selected && (
              <>
                <Separator />
                <PanelCard doc={doc} />
              </>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
