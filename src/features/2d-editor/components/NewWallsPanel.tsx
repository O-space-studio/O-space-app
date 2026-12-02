"use client";

import { Button } from "@/lib/ui/button";
import { Progress } from "@/lib/ui/progress";
import { Separator } from "@/lib/ui/separator";
import type { GoalId } from "../goalPresets";
import type { Space } from "../spaces";
import { SpaceCard } from "./check/SpaceCard";
import type { SuggestState } from "./useSuggestions";

/**
 * New walls' panel while nothing is selected: room boundaries, and spaces to
 * add, with layout ideas found for them. Rooms are named on the plan
 * (`RoomCard`); the ö.Wall summary follows below.
 */
export function NewWallsPanel({
  ideasShown,
  picking,
  onPickSpace,
  space,
  onSpace,
  others,
  onAddSpace,
  onRemoveSpace,
  hack,
  onHack,
  pointToKnock,
  onGoal,
  state,
  stale,
  dividers,
  drawing,
  drawHint,
  onSplit,
  onRemoveDivider,
}: {
  /** How many layout ideas are on the plan right now. */
  ideasShown: number;
  picking: GoalId | null;
  /** Start or stop picking where on the plan the space goes. */
  onPickSpace: (on: boolean) => void;
  /** The space being described, and changing it. */
  space: Space;
  onSpace: (change: Partial<Space>) => void;
  /** Spaces already added, to fit with this one. */
  others: Space[];
  onAddSpace: () => void;
  onRemoveSpace: (index: number) => void;
  /** Whether non-structural walls may be knocked down. */
  hack: boolean;
  onHack: (on: boolean) => void;
  /** Highlight the knock-down switch and the button that uses it. */
  pointToKnock: boolean;
  onGoal: (goal: GoalId | null) => void;
  state: SuggestState;
  stale: boolean;
  dividers: number;
  drawing: boolean;
  /** What to draw, when a fix asked for a boundary. */
  drawHint: string | null;
  onSplit: () => void;
  onRemoveDivider: (index: number) => void;
}) {
  const running = state.status === "running";
  const result = state.status === "done" && !stale ? state.result : null;
  const drawingText =
    drawHint ?? "Click where the room starts, then where it ends. Esc cancels.";

  return (
    <div className="flex flex-col gap-4 text-sm">
      {drawing && (
        <p className="rounded-md bg-blue-50 px-2.5 py-2 text-blue-950 ring-1 ring-blue-300 dark:bg-blue-950 dark:text-blue-50">
          {drawingText}
        </p>
      )}

      <section className="flex flex-col gap-1.5" aria-label="Rooms">
        <h3 className="text-h4">Rooms</h3>
        <p className="text-sm text-muted-foreground">
          Click a room on the plan to name it.
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant={drawing ? "secondary" : "outline"}
            aria-pressed={drawing}
            onClick={onSplit}
          >
            {drawing ? "Cancel" : "+ Draw a room boundary"}
          </Button>
          {Array.from({ length: dividers }, (_, i) => (
            <Button
              key={i}
              size="sm"
              variant="ghost"
              aria-label={`Remove boundary ${i + 1}`}
              onClick={() => onRemoveDivider(i)}
            >
              Boundary {i + 1} ✕
            </Button>
          ))}
        </div>
      </section>

      <Separator />

      <section className="flex flex-col gap-2" aria-label="Add a space">
        <h3 className="text-h4">Add a space</h3>
        <p className="text-sm text-muted-foreground">
          Describe it and we&rsquo;ll show the best spots.
        </p>
        <SpaceCard
          space={space}
          onSpace={onSpace}
          others={others}
          onAdd={onAddSpace}
          onRemove={onRemoveSpace}
          hack={hack}
          onHack={onHack}
          highlightHack={pointToKnock}
          onFind={() => onGoal("space")}
          onPick={() => onPickSpace(picking !== "space")}
          picking={picking === "space"}
          busy={running}
        />
        {running && (
          <Progress value={Math.round(state.progress * 100)}>
            <span className="text-sm text-muted-foreground">
              Trying layouts for you…
            </span>
          </Progress>
        )}
        {stale && state.status === "done" && (
          <p className="text-sm text-muted-foreground">
            Your plan has changed since. Pick again for fresh ideas.
          </p>
        )}
        {result?.message && (
          <p className="text-muted-foreground">{result.message}</p>
        )}
        {ideasShown > 0 && (
          <p className="rounded-md bg-muted px-2 py-1.5">
            {ideasShown === 1
              ? "An idea is on the plan."
              : `${ideasShown} ideas are on the plan.`}{" "}
            Pick a way to build it, then Apply.
          </p>
        )}
      </section>
    </div>
  );
}
