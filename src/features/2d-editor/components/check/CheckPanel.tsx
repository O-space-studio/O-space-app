"use client";

import { Check, CircleDashed, TriangleAlert, X } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/lib/ui/button";
import type { Fix } from "../../fixes";
import { goalsMet, type RoomGoal } from "../../roomGoals";
import { Section } from "../Section";

/** A goal met, not met, or still being worked out. */
export function GoalMark({ met }: { met: boolean | null }) {
  return met === null ? (
    <CircleDashed className="size-3.5 shrink-0 text-muted-foreground" />
  ) : met ? (
    <Check className="size-3.5 shrink-0 text-emerald-600" />
  ) : (
    <X className="size-3.5 shrink-0 text-amber-600" />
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
      <Section
        title="Check & improve"
        description="What could work better in your home, and a way to fix each."
        step
        required={false}
      />
      {children}
      <section className="flex flex-col gap-2" aria-label="To fix">
        <h3 className="text-h4">
          {!goals
            ? "Checking your rooms…"
            : toFix.length
              ? `${toFix.length} thing${toFix.length > 1 ? "s" : ""} to fix`
              : "Nothing to fix"}
        </h3>
        {goals && !toFix.length && fixes[0] && (
          <p className="text-sm text-muted-foreground">{fixes[0].why}</p>
        )}
        <ul className="flex flex-col gap-1.5">
          {toFix.map((f) => (
            <li
              key={f.id}
              className="flex flex-col gap-1.5 rounded-lg border px-2.5 py-2"
            >
              <div className="flex items-start gap-2">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium">{f.title}</span>
                  <span className="text-sm text-muted-foreground">{f.why}</span>
                </div>
              </div>
              {f.actionLabel && (
                <Button
                  size="sm"
                  variant="outline"
                  className="self-end"
                  disabled={busy}
                  onClick={() => onFix(f)}
                >
                  {f.actionLabel}
                </Button>
              )}
            </li>
          ))}
        </ul>
        {pending > 0 && (
          <p className="text-sm text-muted-foreground">Checking fresh air…</p>
        )}
      </section>
    </div>
  );
}
