"use client";

import { Button } from "@/lib/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import { cn } from "@/lib/utils";
import { GOAL_IDS, GOALS, type GoalId } from "../goalPresets";
import type { Suggestion } from "../suggest";
import type { SuggestState } from "./useSuggestions";

const signed = (x: number) =>
  `${x >= 0 ? "+" : "−"}${Math.round(Math.abs(x) * 100)}`;

/**
 * Layout ideas for a goal. Pick a goal; for one that makes a new room, then
 * click the room to put it in. Up to three ideas come back, each previewed
 * on the plan while hovered, and applied with one click (one undo step).
 */
export function SuggestionsCard({
  picking,
  onGoal,
  state,
  stale,
  previewing,
  onPreview,
  onApply,
}: {
  /** The goal waiting for a room to be clicked. */
  picking: GoalId | null;
  onGoal: (goal: GoalId | null) => void;
  state: SuggestState;
  /** The plan changed since these ideas were worked out. */
  stale: boolean;
  previewing: string | null;
  onPreview: (id: string | null) => void;
  onApply: (s: Suggestion) => void;
}) {
  const running = state.status === "running";
  const result = state.status === "done" && !stale ? state.result : null;
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Layout ideas</CardTitle>
        <CardDescription>
          Pick what you want, then the room for it. Ideas only move your own
          panel walls, never the walls from the plan.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <div className="flex flex-wrap gap-1.5">
          {GOAL_IDS.map((id) => (
            <Button
              key={id}
              size="sm"
              variant={
                picking === id ||
                (state.status !== "idle" && state.req.goalId === id)
                  ? "secondary"
                  : "outline"
              }
              aria-pressed={picking === id}
              disabled={running}
              onClick={() => onGoal(picking === id ? null : id)}
            >
              {GOALS[id].label}
            </Button>
          ))}
        </div>
        {picking && (
          <p className="text-muted-foreground">
            Click the room to split for the{" "}
            {GOALS[picking].newRoomLabel.toLowerCase()}. Esc cancels.
          </p>
        )}
        {running && (
          <div
            className="h-1.5 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={Math.round(state.progress * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Working out layout ideas"
          >
            <div
              className="h-full bg-primary transition-[width]"
              style={{ width: `${Math.round(state.progress * 100)}%` }}
            />
          </div>
        )}
        {stale && state.status === "done" && (
          <p className="text-xs text-muted-foreground">
            The plan has changed since; pick a goal again for fresh ideas.
          </p>
        )}
        {result?.message && (
          <p className="text-muted-foreground">{result.message}</p>
        )}
        {result?.suggestions.map((s, i) => (
          <div
            key={s.id}
            className={cn(
              "flex flex-col gap-1.5 rounded-lg border p-2",
              previewing === s.id && "border-blue-500",
            )}
            onPointerEnter={() => onPreview(s.id)}
            onPointerLeave={() => onPreview(null)}
            onFocus={() => onPreview(s.id)}
            onBlur={() => onPreview(null)}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-medium">
                {i + 1}. {s.label}
              </span>
              <span className="tabular-nums text-muted-foreground">
                {signed(s.delta)} pts
              </span>
            </div>
            <p className="text-xs text-muted-foreground">{s.why}</p>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                {s.panelsDelta === 0
                  ? "Same panels"
                  : `${s.panelsDelta > 0 ? "+" : "−"}${Math.abs(s.panelsDelta)} panel${Math.abs(s.panelsDelta) === 1 ? "" : "s"}`}
              </span>
              <Button size="sm" onClick={() => onApply(s)}>
                Apply
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
