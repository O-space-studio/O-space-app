"use client";

import type { Dispatch, ReactNode } from "react";
import { Separator } from "@/lib/ui/separator";
import type { Action, EditorState } from "../state";
import type { Settings } from "../types";
import { PanelCard } from "./PanelCard";
import { SettingsCard } from "./SettingsCard";

/**
 * The panel docked beside the canvas. At the top, the card for the part of
 * the editor that's open, then whatever is being worked on: the selection,
 * or the tool in use. Below it, the plan as a whole.
 */
export function Inspector({
  state,
  dispatch,
  settings,
  card,
  context,
  onSettings,
  part,
}: {
  state: EditorState;
  dispatch: Dispatch<Action>;
  settings: Settings;
  /** The open part's card: sizes, checking the plan, or the layout. */
  card: ReactNode;
  /** The selection or tool panel. */
  context: ReactNode;
  onSettings: (change: Partial<Settings>) => void;
  /** The part of the editor that's open, as in the nav bar. */
  part: number;
}) {
  const { doc, phase } = state;
  return (
    <aside
      aria-label="Selection properties"
      className="flex max-h-[55vh] w-full shrink-0 flex-col overflow-hidden rounded-xl border bg-card md:max-h-none md:w-80 lg:w-[22rem]"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-5">
        {phase === "empty" ? (
          <p className="text-sm text-muted-foreground">
            Open a floor plan to begin: start with a template, upload a plan, or
            start blank.
          </p>
        ) : (
          <>
            {card}
            {/* Scale & height is only its card. Checking the plan only needs
                the image's opacity; the layout gets the rest. */}
            {part !== 1 && context}
            {part >= 2 && (
              <>
                <Separator />
                {part === 3 && <PanelCard doc={doc} />}
                <SettingsCard
                  doc={doc}
                  settings={settings}
                  onSettings={onSettings}
                  dispatch={dispatch}
                  thickness={part === 3}
                />
              </>
            )}
          </>
        )}
      </div>

      {phase !== "empty" && (
        // Room at the foot for the floating Back and Next.
        <footer className="border-t p-5 pb-24">
          <p className="text-center text-xs text-muted-foreground">
            {phase === "edit"
              ? "Changes save automatically"
              : "Your plan saves once it's confirmed"}
          </p>
        </footer>
      )}
    </aside>
  );
}
