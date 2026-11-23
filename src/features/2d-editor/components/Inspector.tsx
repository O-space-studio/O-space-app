"use client";

import type { Dispatch, ReactNode } from "react";
import { Separator } from "@/lib/ui/separator";
import type { StepIssue } from "@/lib/ui/step-nav";
import type { Action, EditorState } from "../state";
import type { Selection, Settings } from "../types";
import { LayoutCard } from "./LayoutCard";
import { PanelCard } from "./PanelCard";
import { ReviewCard } from "./ReviewCard";
import { ScaleStatus } from "./ScaleCard";
import { SettingsCard } from "./SettingsCard";
import { SizeCard } from "./SizeCard";

/**
 * The panel docked beside the canvas. At the top, the card for the part of
 * the editor that's open, then whatever is being worked on: the selection,
 * or the tool in use. Below it, the plan as a whole. At the foot, the scale.
 */
export function Inspector({
  state,
  dispatch,
  settings,
  selection,
  context,
  onSettings,
  onSelect,
  onSetScale,
  issues,
  part,
  onDrawWall,
}: {
  state: EditorState;
  dispatch: Dispatch<Action>;
  settings: Settings;
  selection: Selection;
  /** The selection or tool panel. */
  context: ReactNode;
  onSettings: (change: Partial<Settings>) => void;
  onSelect: (selection: Selection) => void;
  onSetScale: () => void;
  /** What to fix before Next can go on, once Next has been pressed. */
  issues: StepIssue[];
  /** The part of the editor that's open, as in the nav bar. */
  part: number;
  /** Pick the wall tool, from the Your layout card. */
  onDrawWall: () => void;
}) {
  const { doc, phase } = state;
  // On Scale & height, its card shows the scale and the ceiling height.
  const sizing = phase === "edit" && part === 2;
  const issueFor = (id: string) =>
    issues.find((i) => i.id === id)?.message ?? null;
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
            {/* Confirming waits for the scale, which comes first. */}
            {phase === "review" && doc.scale && (
              <ReviewCard
                doc={doc}
                warnings={state.warnings}
                selection={selection}
                onSelect={onSelect}
                issue={issueFor("review-card")}
              />
            )}
            {sizing && (
              <SizeCard
                doc={doc}
                dispatch={dispatch}
                onSetScale={onSetScale}
                scaleIssue={issueFor("scale-status")}
                ceilingIssue={issueFor("ceiling")}
              />
            )}
            {phase === "edit" && part === 3 && (
              <LayoutCard doc={doc} onDrawWall={onDrawWall} />
            )}
            {context}
            <Separator />
            <PanelCard doc={doc} />
            <SettingsCard
              doc={doc}
              settings={settings}
              onSettings={onSettings}
              dispatch={dispatch}
              ceilingIssue={issueFor("ceiling")}
              hideCeiling={sizing}
            />
          </>
        )}
      </div>

      {phase !== "empty" && (
        // Room at the foot for the floating Back and Next.
        <footer className="flex flex-col gap-3 border-t p-5 pb-24">
          {!sizing && (
            <ScaleStatus
              doc={doc}
              onSetScale={onSetScale}
              issue={issueFor("scale-status")}
            />
          )}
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
