"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { Dispatch, ReactNode } from "react";
import { BackButton } from "@/lib/ui/back-button";
import { Button, buttonVariants } from "@/lib/ui/button";
import { Separator } from "@/lib/ui/separator";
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
  onContinue,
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
  /** "Continue" was pressed before the plan was ready; says why. */
  onBlocked: (reason: string) => void;
  /** When set, "Continue" asks first instead of going straight to the quiz. */
  onContinue?: () => void;
  /** Back to the part of the plan before the one open now. */
  onBack: () => void;
}) {
  const { doc, phase } = state;
  const blocker = quizBlocker(state);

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
                onConfirm={() => {
                  dispatch({ type: "confirm" });
                  onSelect(null);
                }}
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
          <BackButton className="self-start" onClick={onBack} />
          <ScaleStatus doc={doc} onSetScale={onSetScale} />
          <p className="text-center text-xs text-muted-foreground">
            {phase === "edit"
              ? "Changes save automatically"
              : "Your plan saves once it's confirmed"}
          </p>
          {blocker ? (
            <Button
              size="lg"
              aria-disabled="true"
              className="h-11 bg-muted text-muted-foreground hover:bg-muted"
              onClick={() => onBlocked(blocker)}
            >
              Continue to style quiz <ArrowRight />
            </Button>
          ) : onContinue ? (
            <Button size="lg" className="h-11" onClick={onContinue}>
              Continue to style quiz <ArrowRight />
            </Button>
          ) : (
            <Link
              href="/quiz"
              className={buttonVariants({ size: "lg", className: "h-11" })}
            >
              Continue to style quiz <ArrowRight />
            </Link>
          )}
          {blocker && (
            <p className="text-center text-xs text-muted-foreground">
              {blocker}
            </p>
          )}
        </footer>
      )}
    </aside>
  );
}
