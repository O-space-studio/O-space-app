"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { Button, buttonVariants } from "@/lib/ui/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/lib/ui/item";
import { Progress } from "@/lib/ui/progress";
import { Separator } from "@/lib/ui/separator";
import { cn } from "@/lib/utils";
import type { Fix } from "../../fixes";
import { GOAL_IDS, GOALS, type GoalId } from "../../goalPresets";
import type { SuggestState } from "../useSuggestions";

/**
 * The Improve tab: what to fix first, each with one button, then rooms to
 * add. Ideas themselves are shown on the plan.
 */
export function ImproveTab({
  fixes,
  onFix,
  picking,
  chooseRoom,
  onChooseRoom,
  onGoal,
  state,
  stale,
  panels,
}: {
  fixes: Fix[];
  onFix: (fix: Fix) => void;
  picking: GoalId | null;
  chooseRoom: boolean;
  onChooseRoom: (on: boolean) => void;
  onGoal: (goal: GoalId | null) => void;
  state: SuggestState;
  stale: boolean;
  /** The panel count card, shown underneath. */
  panels: ReactNode;
}) {
  const running = state.status === "running";
  const result = state.status === "done" && !stale ? state.result : null;
  const asked = state.status !== "idle" ? state.req.goalId : null;
  return (
    <div className="flex flex-col gap-4 text-sm">
      <section className="flex flex-col gap-2">
        <h3 className="font-medium">What to fix first</h3>
        <p className="text-xs text-muted-foreground">
          Room goals your home doesn&rsquo;t meet yet. Change what each room
          needs in Rooms.
        </p>
        <ItemGroup className="gap-1.5">
          {fixes.map((f) => (
            <Item key={f.id} variant="outline" size="sm">
              <ItemContent>
                <ItemTitle>{f.title}</ItemTitle>
                <ItemDescription>{f.why}</ItemDescription>
              </ItemContent>
              {f.actionLabel && (
                <ItemActions>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={running}
                    onClick={() => onFix(f)}
                  >
                    {f.actionLabel}
                  </Button>
                </ItemActions>
              )}
            </Item>
          ))}
        </ItemGroup>
      </section>

      <Separator />

      <section className="flex flex-col gap-2">
        <h3 className="font-medium">Add a room or open up</h3>
        <p className="text-xs text-muted-foreground">
          We find the best spot and only move your own panel walls, never the
          flat&rsquo;s walls. Ideas appear on the plan.
        </p>
        <div className="grid grid-cols-2 gap-1.5">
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
                  "flex flex-col gap-0.5 rounded-lg border px-2.5 py-2 text-left transition-colors hover:bg-muted disabled:opacity-50",
                  active && "border-primary bg-muted",
                  id === "open" && "col-span-2",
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
            Now click the room on the plan
            {GOALS[picking].newRoomLabel
              ? ` for the ${GOALS[picking].newRoomLabel.toLowerCase()}`
              : ""}
            . Esc cancels.
          </p>
        )}
        {running && (
          <Progress value={Math.round(state.progress * 100)}>
            <span className="text-xs text-muted-foreground">
              Trying layouts for you…
            </span>
          </Progress>
        )}
        {stale && state.status === "done" && (
          <p className="text-xs text-muted-foreground">
            Your plan has changed since. Pick again for fresh ideas.
          </p>
        )}
        {result?.message && (
          <p className="text-muted-foreground">{result.message}</p>
        )}
        {result && result.ideas.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {result.ideas.length} idea{result.ideas.length > 1 ? "s" : ""} on
            the plan. Pick a way to build each, then Apply.
          </p>
        )}
      </section>

      <Separator />
      {panels}

      <Link href="/quiz" className={buttonVariants({ className: "mt-2" })}>
        Next: pick your style
      </Link>
    </div>
  );
}
