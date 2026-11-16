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

const points = (x: number) =>
  `${x >= 0 ? "+" : "−"}${Math.abs(Math.round(x * 100))} points`;

const panels = (n: number) =>
  n === 0
    ? "No extra panels"
    : `${n > 0 ? "+" : "−"}${Math.abs(n)} panel${Math.abs(n) === 1 ? "" : "s"}`;

/**
 * Layout ideas for what the user wants: a nursery, a home office, hiding
 * the kitchen. We find the best spot ourselves, or the user picks the room.
 * Each idea is previewed on the plan while hovered and applied with one
 * click (one undo step).
 */
export function SuggestionsCard({
  picking,
  chooseRoom,
  onChooseRoom,
  onGoal,
  state,
  stale,
  previewing,
  onPreview,
  onApply,
}: {
  /** The goal waiting for a room to be clicked. */
  picking: GoalId | null;
  /** Whether the user wants to pick the room rather than let us find it. */
  chooseRoom: boolean;
  onChooseRoom: (on: boolean) => void;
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
  const asked = state.status !== "idle" ? state.req.goalId : null;
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Layout ideas</CardTitle>
        <CardDescription>
          Tell us what you&rsquo;d like. We&rsquo;ll find the best spot and only
          move your own panel walls, never the flat&rsquo;s walls.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <div className="flex flex-col gap-1.5">
          {GOAL_IDS.map((id) => {
            const goal = GOALS[id];
            const active = picking === id || asked === id;
            return (
              <button
                key={id}
                type="button"
                disabled={running}
                aria-pressed={active}
                onClick={() => onGoal(picking === id ? null : id)}
                className={cn(
                  "flex flex-col rounded-lg border px-3 py-2 text-left transition-colors hover:bg-muted disabled:opacity-50",
                  active && "border-primary bg-muted",
                )}
              >
                <span className="font-medium">{goal.label}</span>
                <span className="text-xs text-muted-foreground">
                  {goal.description}
                </span>
              </button>
            );
          })}
        </div>
        <Button
          variant="link"
          size="sm"
          className="h-auto self-start p-0"
          onClick={() => onChooseRoom(!chooseRoom)}
        >
          {chooseRoom
            ? "Let us find the best spot instead"
            : "Or choose the room yourself"}
        </Button>
        {picking && (
          <p className="rounded-md bg-muted px-2 py-1.5">
            Now click the room on the plan for the{" "}
            {GOALS[picking].newRoomLabel.toLowerCase()}. Esc cancels.
          </p>
        )}
        {running && (
          <div className="flex flex-col gap-1">
            <span className="text-muted-foreground">
              Trying layouts for you…
            </span>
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
          </div>
        )}
        {stale && state.status === "done" && (
          <p className="text-xs text-muted-foreground">
            Your plan has changed since. Pick an idea again for fresh
            suggestions.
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
            <span className="font-medium">
              Idea {i + 1} · {s.label}
            </span>
            <p className="text-muted-foreground">{s.why}</p>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground tabular-nums">
                {points(s.delta)} · {panels(s.panelsDelta)}
              </span>
              <Button size="sm" onClick={() => onApply(s)}>
                Apply
              </Button>
            </div>
          </div>
        ))}
        {result && result.suggestions.length > 0 && (
          <p className="text-xs text-muted-foreground">
            Hover an idea to see it on the plan. You can undo after applying.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
