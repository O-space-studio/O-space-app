"use client";

import { useAdvanced } from "@/lib/mode";
import { Button } from "@/lib/ui/button";
import { Progress } from "@/lib/ui/progress";
import { Separator } from "@/lib/ui/separator";
import type { GoalId } from "../goalPresets";
import type { Space } from "../spaces";
import { SpaceCard } from "./check/SpaceCard";
import type { SuggestState } from "./useSuggestions";

/**
 * Walls' rooms panel while nothing is selected: room boundaries, and spaces to
 * add, with layout ideas found for them. Rooms are named on the plan
 * (`RoomCard`).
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
  onGoal,
  state,
  stale,
  dividers,
  drawing,
  unchecked,
  onCheckNext,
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
  onGoal: (goal: GoalId | null) => void;
  state: SuggestState;
  stale: boolean;
  dividers: number;
  drawing: boolean;
  /** Rooms whose type we only guessed. */
  unchecked: number;
  onCheckNext: () => void;
}) {
  const advanced = useAdvanced();
  const running = state.status === "running";
  const result = state.status === "done" && !stale ? state.result : null;

  return (
    <div className="flex flex-col gap-4 text-sm">
      <section
        id="rooms-panel"
        className="flex flex-col gap-1.5"
        aria-label="Rooms"
      >
        <h3 className="text-h4">Rooms</h3>
        {drawing && <DividerExplainer />}
        <p className="text-sm text-muted-foreground">
          {unchecked > 0
            ? `${unchecked} ${unchecked === 1 ? "room" : "rooms"} to check. We guessed what ${unchecked === 1 ? "it is" : "they are"}: click each one marked ? to confirm it.`
            : "Click a room on the plan to change what it is."}
        </p>
        {unchecked > 0 && (
          <Button
            size="sm"
            variant="outline"
            className="self-start"
            onClick={onCheckNext}
          >
            Check next room
          </Button>
        )}
        {dividers > 0 && !drawing && (
          <p className="text-sm text-muted-foreground">
            Click a zone divider on the plan to delete it.
          </p>
        )}
      </section>

      {/* Finding spots for new spaces is an Advanced mode tool. */}
      {advanced && (
        <>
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
        </>
      )}
    </div>
  );
}

/**
 * What a zone divider is, while one is being drawn: testers took it for a way
 * to outline a whole room. One open space, split in two.
 */
function DividerExplainer() {
  return (
    <div className="mb-1 flex flex-col gap-2 rounded-lg bg-muted p-3">
      <svg
        viewBox="0 0 120 56"
        aria-hidden="true"
        className="h-14 w-full text-muted-foreground"
      >
        <rect
          x="2"
          y="2"
          width="116"
          height="52"
          rx="2"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        />
        {/* The divider's own dashed violet, as on the plan and its key. */}
        <path
          d="M64 2v52"
          strokeWidth="2"
          strokeDasharray="5 3"
          className="stroke-violet-500"
        />
        <text
          x="33"
          y="32"
          textAnchor="middle"
          fontSize="10"
          fill="currentColor"
        >
          Kitchen
        </text>
        <text
          x="91"
          y="32"
          textAnchor="middle"
          fontSize="10"
          fill="currentColor"
        >
          Living
        </text>
      </svg>
      <p className="text-sm text-muted-foreground">
        Splits one open space into two rooms. Draw across the floor where one
        ends and the next begins. No need to draw around a room: its walls
        already do that.
      </p>
    </div>
  );
}
