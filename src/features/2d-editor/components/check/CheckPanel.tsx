"use client";

import { Check, CircleDashed, TriangleAlert, X } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button, buttonVariants } from "@/lib/ui/button";
import { Input } from "@/lib/ui/input";
import { Progress } from "@/lib/ui/progress";
import { Separator } from "@/lib/ui/separator";
import { Switch } from "@/lib/ui/switch";
import { cn } from "@/lib/utils";
import type { RoomScore } from "../../analysis";
import type { Fix } from "../../fixes";
import { GOALS, type GoalId } from "../../goalPresets";
import type { Space } from "../../spaces";
import { SpaceCard } from "./SpaceCard";
import { goalsMet, wanted, type RoomGoal } from "../../roomGoals";
import {
  ROOM_LABEL,
  ROOM_TYPES,
  VISIBILITY_CHOICES,
  VISIBILITY_LABEL,
  visibilityChoice,
  type RoomChange,
  type RoomInfo,
} from "../../roomTypes";
import type { SuggestState } from "../useSuggestions";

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

/** The goals a user can switch on or off for a room. */
const SWITCHES = [
  { key: "daylight", label: "Daylight matters here" },
  { key: "air", label: "Fresh air matters here" },
] as const;

/**
 * Everything the Check step asks of the user, in one column beside the
 * plan: what to fix, the rooms and what each needs, rooms to add, and the
 * plan's loose ends. Layout ideas float over the plan, not in here.
 */
export function CheckPanel({
  ideasShown,
  fixes,
  onFix,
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
  onGoal,
  state,
  stale,
  dividers,
  drawing,
  drawHint,
  onSplit,
  onRemoveDivider,
  onFixWalls,
  onShowSight,
  panels,
}: {
  /** How many layout ideas are on the plan right now. */
  ideasShown: number;
  fixes: Fix[];
  onFix: (fix: Fix) => void;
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
  onGoal: (goal: GoalId | null) => void;
  state: SuggestState;
  stale: boolean;
  dividers: number;
  drawing: boolean;
  /** What to draw, when a fix asked for a boundary. */
  drawHint: string | null;
  onSplit: () => void;
  onRemoveDivider: (index: number) => void;
  onFixWalls: () => void;
  /** Look from a spot on the plan (floor, m): where a sight check looks from. */
  onShowSight: (eye: { x: number; z: number }) => void;
  /** The panel count card. */
  panels: ReactNode;
}) {
  const running = state.status === "running";
  const result = state.status === "done" && !stale ? state.result : null;
  const asked = state.status !== "idle" ? state.req.goalId : null;
  const toFix = fixes.filter((f) => f.id !== "fine");
  const pending = goals ? goalsMet(goals).pending : 0;
  const drawingText =
    drawHint ?? "Click where the room starts, then where it ends. Esc cancels.";

  return (
    <div className="flex flex-col gap-4 text-sm">
      {drawing && (
        <p className="rounded-md bg-blue-50 px-2.5 py-2 text-blue-950 ring-1 ring-blue-300 dark:bg-blue-950 dark:text-blue-50">
          {drawingText}
        </p>
      )}

      <section className="flex flex-col gap-2" aria-label="To fix">
        <h3 className="font-medium">
          {!goals
            ? "Checking your rooms…"
            : toFix.length
              ? `${toFix.length} thing${toFix.length > 1 ? "s" : ""} to fix`
              : "Nothing to fix"}
        </h3>
        {goals && !toFix.length && fixes[0] && (
          <p className="text-xs text-muted-foreground">{fixes[0].why}</p>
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
                  <span className="text-xs text-muted-foreground">{f.why}</span>
                </div>
              </div>
              {f.actionLabel && (
                <Button
                  size="sm"
                  variant="outline"
                  className="self-end"
                  disabled={running}
                  onClick={() => onFix(f)}
                >
                  {f.actionLabel}
                </Button>
              )}
            </li>
          ))}
        </ul>
        {pending > 0 && (
          <p className="text-xs text-muted-foreground">Checking fresh air…</p>
        )}
      </section>

      <Separator />

      <section className="flex flex-col gap-1.5" aria-label="Rooms">
        <h3 className="font-medium">Rooms</h3>
        <p className="text-xs text-muted-foreground">
          Click a room here or on the plan to name it and say what it needs.
          Grey stripes show where people walk and step up to doors: new walls
          always keep clear of them.
        </p>
        <ul className="flex flex-col">
          {infos.map((info) => {
            const s = scores?.[info.room];
            const mine = goals?.filter((g) => g.room === info.room) ?? [];
            const missed = mine.filter((g) => g.met === false).length;
            const open = selected === info.room;
            return (
              <li key={info.room} className="flex flex-col">
                <button
                  type="button"
                  aria-expanded={open}
                  className={cn(
                    "flex items-center gap-2 rounded-md px-1.5 py-1.5 text-left hover:bg-muted",
                    open && "bg-muted",
                  )}
                  onClick={() => onSelect(open ? null : info.room)}
                >
                  {missed ? (
                    <TriangleAlert className="size-3.5 shrink-0 text-amber-600" />
                  ) : mine.length ? (
                    <Check className="size-3.5 shrink-0 text-emerald-600" />
                  ) : (
                    <span className="size-3.5 shrink-0" />
                  )}
                  <span className="font-medium">{info.name}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {s ? `${s.areaM2.toFixed(1)} m²` : ""}
                  </span>
                  <span
                    className={cn(
                      "ml-auto text-xs",
                      missed ? "text-amber-700" : "text-muted-foreground",
                    )}
                  >
                    {missed
                      ? `${missed} to fix`
                      : info.type === "corridor"
                        ? "Walkway"
                        : ""}
                  </span>
                </button>
                {open && (
                  <RoomDetails
                    info={info}
                    goals={mine}
                    onShowSight={onShowSight}
                    onChange={(change) => onChange(info.room, change)}
                    onReset={() => onReset(info.room)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <Separator />

      <section className="flex flex-col gap-2" aria-label="Add a space">
        <h3 className="font-medium">Add a space</h3>
        <p className="text-xs text-muted-foreground">
          Say what you&rsquo;d like and how big. We show the best spots, with
          furniture drawn in and why each spot suits it. Only your own panel
          walls are built, never the flat&rsquo;s.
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
        <div className="flex flex-wrap gap-1.5 border-t pt-2">
          {(["open", "screen"] as const).map((id) => (
            <Button
              key={id}
              size="sm"
              variant={asked === id ? "secondary" : "ghost"}
              disabled={running}
              title={GOALS[id].description}
              onClick={() => onGoal(id)}
            >
              {GOALS[id].label}
            </Button>
          ))}
        </div>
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
        {ideasShown > 0 && (
          <p className="rounded-md bg-muted px-2 py-1.5">
            {ideasShown === 1
              ? "An idea is on the plan."
              : `${ideasShown} ideas are on the plan.`}{" "}
            Pick a way to build it, then Apply.
          </p>
        )}
      </section>

      <Separator />

      <section className="flex flex-col gap-1.5" aria-label="Missing a room">
        <h3 className="font-medium">Missing a room?</h3>
        <p className="text-xs text-muted-foreground">
          If two spaces show as one (like a bedroom open to the living room),
          draw a line across the opening. It only marks the room; it isn&rsquo;t
          a wall.
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant={drawing ? "secondary" : "outline"}
            aria-pressed={drawing}
            onClick={onSplit}
          >
            {drawing ? "Cancel" : "Draw a room boundary"}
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

      <section className="flex flex-col gap-1.5" aria-label="Plan read wrong">
        <h3 className="font-medium">Plan read wrong?</h3>
        <p className="text-xs text-muted-foreground">
          If one of the flat&rsquo;s own walls, doors or windows is in the wrong
          place, you can correct it. Your panel walls stay as they are.
        </p>
        <Button
          size="sm"
          variant="outline"
          className="self-start"
          onClick={onFixWalls}
        >
          Fix the flat&rsquo;s walls
        </Button>
      </section>

      <Separator />
      {panels}

      <Link href="/quiz" className={buttonVariants({ className: "mt-2" })}>
        Next: pick your style
      </Link>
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
  const rename = (value: string) => {
    if (value.trim() !== info.name) onChange({ name: value });
  };
  return (
    <div className="mt-1 mb-2 flex flex-col gap-2 rounded-lg border p-2">
      <label className="flex flex-col gap-1">
        <span className="text-muted-foreground">Name</span>
        <Input
          // A fresh field when the name changes from elsewhere (type, reset).
          key={info.name}
          defaultValue={info.name}
          maxLength={40}
          onBlur={(e) => rename(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
      </label>
      {info.fromPlan && (
        <p className="text-xs text-muted-foreground">
          Named from the label on your plan.
        </p>
      )}
      {info.planMerged && info.alsoMarked ? (
        <p className="rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-950 ring-1 ring-amber-300 dark:bg-amber-950 dark:text-amber-50">
          Your plan shows {info.alsoMarked.join(", ").toLowerCase()} all in this
          one space, so some walls or doors were probably missed. Use &ldquo;Fix
          the flat&rsquo;s walls&rdquo; below to add them.
        </p>
      ) : (
        info.alsoMarked && (
          <p className="rounded-md bg-muted px-2 py-1.5 text-xs">
            Your plan also marks {info.alsoMarked.join(" and ").toLowerCase()}{" "}
            here. Draw a room boundary where it ends, so we can judge it on its
            own.
          </p>
        )
      )}
      <span className="text-muted-foreground">What is this room?</span>
      <div className="flex flex-wrap gap-1">
        {ROOM_TYPES.map((t) => (
          <Button
            key={t}
            size="sm"
            variant={info.type === t ? "secondary" : "outline"}
            aria-pressed={info.type === t}
            onClick={() => onChange({ type: t })}
          >
            {t === "other" ? "Other" : ROOM_LABEL[t]}
          </Button>
        ))}
      </div>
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
          <p className="text-xs text-muted-foreground">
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
                <span className="text-xs text-muted-foreground">
                  {g.detail}
                </span>
                {g.eye && (
                  <Button
                    variant="link"
                    size="sm"
                    className="h-auto self-start p-0 text-xs"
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
