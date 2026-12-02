"use client";

import { Check, TriangleAlert } from "lucide-react";
import { Button } from "@/lib/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/lib/ui/collapsible";
import { Progress } from "@/lib/ui/progress";
import { Separator } from "@/lib/ui/separator";
import { Switch } from "@/lib/ui/switch";
import { cn } from "@/lib/utils";
import type { RoomScore } from "../analysis";
import { GOALS, type GoalId } from "../goalPresets";
import { wanted, type RoomGoal } from "../roomGoals";
import {
  VISIBILITY_CHOICES,
  VISIBILITY_LABEL,
  visibilityChoice,
  type RoomChange,
  type RoomInfo,
} from "../roomTypes";
import type { Space } from "../spaces";
import { GoalMark } from "./check/CheckPanel";
import { SpaceCard } from "./check/SpaceCard";
import { RoomFields } from "./RoomFields";
import type { SuggestState } from "./useSuggestions";

/** The goals a user can switch on or off for a room. */
const SWITCHES = [
  { key: "daylight", label: "Daylight matters here" },
  { key: "air", label: "Fresh air matters here" },
] as const;

/**
 * New walls' panel while nothing is selected: the rooms and the boundaries
 * that mark them, and spaces to add, with layout ideas found for them.
 * Partitions are drawn on the plan; the ö.Wall summary follows below.
 */
export function NewWallsPanel({
  ideasShown,
  infos,
  scores,
  goals,
  selected,
  onSelect,
  onChange,
  onReset,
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
  onShowSight,
}: {
  /** How many layout ideas are on the plan right now. */
  ideasShown: number;
  infos: RoomInfo[];
  scores: RoomScore[] | null;
  goals: RoomGoal[] | null;
  selected: number | null;
  onSelect: (room: number | null) => void;
  onChange: (room: number, change: RoomChange) => void;
  onReset: (room: number) => void;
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
  /** Look from a spot on the plan (floor, m): where a sight check looks from. */
  onShowSight: (eye: { x: number; z: number }) => void;
}) {
  const running = state.status === "running";
  const result = state.status === "done" && !stale ? state.result : null;
  const asked = state.status !== "idle" ? state.req.goalId : null;
  const drawingText =
    drawHint ?? "Click where the room starts, then where it ends. Esc cancels.";

  return (
    <div className="flex flex-col gap-4 text-sm">
      {drawing && (
        <p className="rounded-md bg-blue-50 px-2.5 py-2 text-blue-950 ring-1 ring-blue-300 dark:bg-blue-950 dark:text-blue-50">
          {drawingText}
        </p>
      )}

      <section
        className="flex flex-col gap-1.5"
        aria-label="Rooms and virtual boundaries"
      >
        <h3 className="text-h4">Rooms & virtual boundaries</h3>
        <p className="text-sm text-muted-foreground">
          Click a room here or on the plan to name it and say what it needs. If
          two spaces show as one, draw a boundary across the opening: it marks
          the room, it isn&rsquo;t a wall.
        </p>
        <ul className="flex flex-col">
          {infos.map((info) => {
            const s = scores?.[info.room];
            const mine = goals?.filter((g) => g.room === info.room) ?? [];
            const missed = mine.filter((g) => g.met === false).length;
            const open = selected === info.room;
            return (
              <li key={info.room}>
                <Collapsible
                  open={open}
                  onOpenChange={(next) => onSelect(next ? info.room : null)}
                  className="flex flex-col"
                >
                  <CollapsibleTrigger className="rounded-md px-1.5 py-1.5 hover:bg-muted data-panel-open:bg-muted">
                    {missed ? (
                      <TriangleAlert className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    ) : mine.length ? (
                      <>
                        <Check className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <span className="sr-only">Goals met:</span>
                      </>
                    ) : (
                      <span className="size-3.5 shrink-0" />
                    )}
                    <span className="font-medium">{info.name}</span>
                    <span className="text-sm text-muted-foreground tabular-nums">
                      {s ? `${s.areaM2.toFixed(1)} m²` : ""}
                    </span>
                    <span
                      className={cn(
                        "ml-auto text-sm",
                        missed
                          ? "text-amber-700 dark:text-amber-300"
                          : "text-muted-foreground",
                      )}
                    >
                      {missed
                        ? `${missed} to fix`
                        : info.type === "corridor"
                          ? "Walkway"
                          : ""}
                    </span>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <RoomDetails
                      info={info}
                      goals={mine}
                      onShowSight={onShowSight}
                      onChange={(change) => onChange(info.room, change)}
                      onReset={() => onReset(info.room)}
                    />
                  </CollapsibleContent>
                </Collapsible>
              </li>
            );
          })}
        </ul>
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
          Say what you&rsquo;d like and how big. We show the best spots in your
          rooms, with furniture drawn in and why each spot suits it. Only ö.Wall
          partitions are built, never the flat&rsquo;s walls.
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
        <div className="flex flex-wrap gap-1.5 border-t pt-2">
          {(["open", "screen"] as const).map((id) => (
            <Button
              key={id}
              size="sm"
              variant={asked === id ? "secondary" : "ghost"}
              disabled={running}
              title={GOALS[id].description}
              className={
                pointToKnock && id === "open"
                  ? "ring-2 ring-primary"
                  : undefined
              }
              onClick={() => onGoal(id)}
            >
              {GOALS[id].label}
            </Button>
          ))}
        </div>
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

/** One room opened up: its name, what it is, how private, what else it needs, and its goals. */
function RoomDetails({
  info,
  goals,
  onShowSight,
  onChange,
  onReset,
}: {
  info: RoomInfo;
  goals: RoomGoal[];
  onShowSight: (eye: { x: number; z: number }) => void;
  onChange: (change: RoomChange) => void;
  onReset: () => void;
}) {
  const wants = wanted(info);
  return (
    <div className="mt-1 mb-2 flex flex-col gap-2 rounded-lg border p-2">
      <RoomFields info={info} onChange={onChange} />
      {info.planMerged && info.alsoMarked ? (
        <p className="rounded-md bg-amber-50 px-2 py-1.5 text-sm text-amber-950 ring-1 ring-amber-300 dark:bg-amber-950 dark:text-amber-50">
          Your plan shows {info.alsoMarked.join(", ").toLowerCase()} all in this
          one space, so some walls or doors were probably missed. Go back to
          Existing walls to add them.
        </p>
      ) : (
        info.alsoMarked && (
          <p className="rounded-md bg-muted px-2 py-1.5 text-sm">
            Your plan also marks {info.alsoMarked.join(" and ").toLowerCase()}{" "}
            here. Draw a room boundary where it ends, so we can judge it on its
            own.
          </p>
        )
      )}
      {!["living", "storage", "corridor"].includes(info.type) && (
        <>
          <span className="text-muted-foreground">
            Should people see into it?
          </span>
          <div className="flex flex-col gap-1">
            {VISIBILITY_CHOICES.map((v) => (
              <Button
                key={v}
                size="sm"
                className="justify-start"
                variant={
                  visibilityChoice(info.visibility) === v
                    ? "secondary"
                    : "ghost"
                }
                aria-pressed={visibilityChoice(info.visibility) === v}
                onClick={() => onChange({ visibility: v })}
              >
                {VISIBILITY_LABEL[v]}
              </Button>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            Out of sight: a guest at the front door, or anyone walking to the
            bathroom or living room, can&rsquo;t see where the bed or desk goes
            (a door you can shut counts). In view: you can see into it from the
            living room, to keep an eye on kids.
          </p>
        </>
      )}
      {SWITCHES.map((sw) => (
        <label key={sw.key} className="flex items-center justify-between gap-2">
          <span>{sw.label}</span>
          <Switch
            size="sm"
            checked={wants[sw.key]}
            onCheckedChange={(on) =>
              onChange({ wants: { ...info.wants, [sw.key]: on } })
            }
          />
        </label>
      ))}
      {goals.length > 0 && (
        <ul className="flex flex-col gap-1 border-t pt-2">
          {goals.map((g) => (
            <li key={g.kind} className="flex items-start gap-2">
              <span className="mt-0.5">
                <GoalMark met={g.met} />
              </span>
              <span className="flex flex-col">
                <span>{g.label}</span>
                <span className="text-sm text-muted-foreground">
                  {g.detail}
                </span>
                {g.eye && (
                  <Button
                    variant="link"
                    size="sm"
                    className="h-auto self-start p-0 text-sm"
                    onClick={() => onShowSight(g.eye!)}
                  >
                    Show what they see
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {info.tagged && (
        <Button
          size="sm"
          variant="ghost"
          className="self-start"
          onClick={onReset}
        >
          Reset room
        </Button>
      )}
    </div>
  );
}
