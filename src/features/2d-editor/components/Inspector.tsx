"use client";

import type { Dispatch, ReactNode } from "react";
import { Separator } from "@/lib/ui/separator";
import { StepNav, type NextAction } from "@/lib/ui/step-nav";
import { quizBlocker, type Action, type EditorState } from "../state";
import type { Selection, Settings } from "../types";
import { PanelCard } from "./PanelCard";
import { ReviewCard } from "./ReviewCard";
import { ScaleStatus } from "./ScaleCard";
import { SettingsCard } from "./SettingsCard";

/**
 * The panel docked beside the canvas. At the top, whatever is being worked
 * on: the selection, or the tool in use. Below it, the plan as a whole. At
 * the foot, the scale and the way on to the style quiz.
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
  onBlocked,
  onDone,
  onBack,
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
  /** Next was pressed before the plan was ready; says why. */
  onBlocked: (reason: string) => void;
  /** On to Check & improve, once the plan is ready. */
  onDone: () => void;
  /** Back to the part of the plan before the one open now. */
  onBack: () => void;
}) {
  const { doc, phase } = state;
  const blocker = quizBlocker(state);
  const block = () => {
    if (blocker) onBlocked(blocker);
  };
  // Next confirms the detected plan, then waits for the scale and height,
  // then goes on to Check & improve.
  const next: NextAction =
    phase === "review"
      ? doc.scale
        ? {
            label: "Confirm plan",
            onClick: () => {
              dispatch({ type: "confirm" });
              onSelect(null);
            },
          }
        : { label: "Confirm plan", blocked: blocker, onBlocked: block }
      : blocker
        ? { label: "Next", blocked: blocker, onBlocked: block }
        : { label: "Next: Check & improve", onClick: onDone };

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
              />
            )}
            {context}
            <Separator />
            <PanelCard doc={doc} />
            <SettingsCard
              doc={doc}
              settings={settings}
              onSettings={onSettings}
              dispatch={dispatch}
            />
          </>
        )}
      </div>

      {phase !== "empty" && (
        <footer className="flex flex-col gap-3 border-t p-5">
          <ScaleStatus doc={doc} onSetScale={onSetScale} />
          <p className="text-center text-xs text-muted-foreground">
            {phase === "edit"
              ? "Changes save automatically"
              : "Your plan saves once it's confirmed"}
          </p>
          <StepNav back={{ onClick: onBack }} next={next} />
        </footer>
      )}
    </aside>
  );
}
