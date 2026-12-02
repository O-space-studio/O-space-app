"use client";

import {
  Check,
  CircleDashed,
  CircleHelp,
  TriangleAlert,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/lib/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/lib/ui/collapsible";
import type { Fix } from "../../fixes";
import { goalsMet, type RoomGoal } from "../../roomGoals";
import { Section } from "../Section";
import { Details } from "./Details";
import { shortAction, shortTitle } from "./prompts";

/** A goal met, not met, or still being worked out. */
export function GoalMark({ met }: { met: boolean | null }) {
  return met === null ? (
    <CircleDashed className="size-3.5 shrink-0 text-muted-foreground" />
  ) : met ? (
    <Check className="size-3.5 shrink-0 text-primary" />
  ) : (
    <X className="size-3.5 shrink-0 text-destructive" />
  );
}

/**
 * Check & improve's panel: only what to fix, each with a way to fix it (a
 * layout idea, a fan…), under adding an aircon or fan. Rooms and new spaces
 * are set up in New walls;
 * the lenses on the plan show why.
 */
export function CheckPanel({
  fixes,
  onFix,
  goals,
  busy,
  children,
}: {
  fixes: Fix[];
  onFix: (fix: Fix) => void;
  goals: RoomGoal[] | null;
  /** Layout ideas are being worked out, so fixes wait. */
  busy: boolean;
  /** Shown above what to fix: adding an aircon or fan. */
  children?: ReactNode;
}) {
  const toFix = fixes.filter((f) => f.id !== "fine");
  const pending = goals ? goalsMet(goals).pending : 0;

  return (
    <div className="flex flex-col gap-6 text-sm">
      <Section title="Check & improve" step required={false} />
      {children}
      <section className="flex flex-col gap-2" aria-label="To fix">
        <h3 className="flex items-center gap-2 text-h4">
          {goals && !toFix.length && (
            <Check aria-hidden="true" className="size-4 text-primary" />
          )}
          {!goals
            ? "Checking your rooms…"
            : toFix.length
              ? `${toFix.length} thing${toFix.length > 1 ? "s" : ""} to fix`
              : "Nothing to fix"}
        </h3>
        {goals && !toFix.length && fixes[0] && (
          <Details>{fixes[0].why}</Details>
        )}
        <ul className="flex flex-col gap-1.5">
          {toFix.map((f) => {
            const question = f.id.startsWith("merged-");
            const Icon = question ? CircleHelp : TriangleAlert;
            const action = shortAction(f);
            return (
              <li key={f.id} className="rounded-lg border px-2.5 py-2">
                <Collapsible>
                  <div className="flex items-center gap-2">
                    <Icon
                      aria-hidden="true"
                      className={`size-4 shrink-0 ${question ? "text-primary" : "text-destructive"}`}
                    />
                    <CollapsibleTrigger className="w-auto min-w-0 flex-1 rounded-sm font-medium">
                      <span className="min-w-0 flex-1">{shortTitle(f)}</span>
                    </CollapsibleTrigger>
                    {action && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => onFix(f)}
                      >
                        {action}
                      </Button>
                    )}
                  </div>
                  <CollapsibleContent className="pt-1.5 pl-6 text-muted-foreground">
                    {f.why}
                  </CollapsibleContent>
                </Collapsible>
              </li>
            );
          })}
        </ul>
        {pending > 0 && (
          <p className="text-sm text-muted-foreground">Checking fresh air…</p>
        )}
      </section>
    </div>
  );
}
