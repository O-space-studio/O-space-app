"use client";

import { Check, CircleDashed, X } from "lucide-react";
import { Button } from "@/lib/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/lib/ui/popover";
import { cn } from "@/lib/utils";
import type { Fix } from "../../fixes";
import { goalsMet, type RoomGoal } from "../../roomGoals";
import type { RoomInfo } from "../../roomTypes";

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
 * How many room goals the home meets, floating on the plan. Clicking it
 * lists every goal by room, with a button for the ones that can be fixed.
 */
export function FitPill({
  goals,
  infos,
  fixes,
  onFix,
}: {
  goals: RoomGoal[] | null;
  infos: RoomInfo[];
  fixes: Fix[];
  onFix: (fix: Fix) => void;
}) {
  const count = goals && goalsMet(goals);
  const fixFor = new Map(fixes.map((f) => [f.id, f]));
  return (
    <Popover>
      <PopoverTrigger
        className="flex items-baseline gap-1.5 rounded-full bg-background/95 px-3.5 py-1.5 text-sm shadow-sm ring-1 ring-foreground/10 backdrop-blur hover:bg-background"
        aria-label="Room goals your home meets"
      >
        {!count || !count.total ? (
          <span className="text-muted-foreground">Checking your rooms…</span>
        ) : (
          <>
            <span className="text-base font-semibold tabular-nums">
              {count.met} of {count.total}
            </span>
            <span className="text-muted-foreground">room goals met</span>
          </>
        )}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-[70vh] w-96 overflow-y-auto"
      >
        <PopoverHeader>
          <PopoverTitle>What each room needs</PopoverTitle>
          <PopoverDescription>
            Change what a room needs, or how private it should be, in the Rooms
            tab.
            {count?.pending ? " Fresh air is still being worked out." : ""}
          </PopoverDescription>
        </PopoverHeader>
        <div className="flex flex-col gap-3">
          {infos.map((info) => {
            const mine = goals?.filter((g) => g.room === info.room) ?? [];
            if (!mine.length) return null;
            return (
              <section key={info.room} className="flex flex-col gap-1">
                <h4 className="text-sm font-medium">{info.name}</h4>
                <ul className="flex flex-col gap-1">
                  {mine.map((g) => {
                    const fix =
                      g.met === false
                        ? fixFor.get(`${g.kind}-${g.room}`)
                        : undefined;
                    return (
                      <li key={g.kind} className="flex items-start gap-2">
                        <span className="mt-0.5">
                          <GoalMark met={g.met} />
                        </span>
                        <span className="flex flex-col">
                          <span
                            className={cn(g.met === false && "font-medium")}
                          >
                            {g.label}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {g.detail}
                          </span>
                        </span>
                        {fix?.action && (
                          <Button
                            size="xs"
                            variant="outline"
                            className="ml-auto shrink-0"
                            onClick={() => onFix(fix)}
                          >
                            {fix.actionLabel}
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
