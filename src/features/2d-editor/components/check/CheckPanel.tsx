"use client";

import {
  Check,
  CircleDashed,
  CircleHelp,
  TriangleAlert,
  X,
} from "lucide-react";
import { useState } from "react";
import type { Appliance } from "@/lib/schema";
import { Button } from "@/lib/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/lib/ui/collapsible";
import type { Fix } from "../../fixes";
import { goalsMet, type RoomGoal } from "../../roomGoals";
import { ApplianceBar } from "../ApplianceBar";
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
 * One thing to fix. Knocking walls down asks first: "Show me" says what it
 * would do, and only "Find walls" looks for ideas.
 */
function FixRow({
  fix,
  busy,
  onFix,
  onAircon,
}: {
  fix: Fix;
  busy: boolean;
  onFix: (fix: Fix) => void;
  /** Set when this item offers an aircon instead of its own action. */
  onAircon?: () => void;
}) {
  const [asked, setAsked] = useState(false);
  const question = fix.id.startsWith("merged-");
  const Icon = question ? CircleHelp : TriangleAlert;
  const knock = fix.action?.kind === "ideas" && !!fix.action.knockDown;
  const action = shortAction(fix);
  const button = onAircon
    ? "Add aircon"
    : knock
      ? asked
        ? "Find walls"
        : "Show me"
      : action;
  return (
    <li className="border-b py-2 last:border-b-0">
      <Collapsible>
        <div className="flex items-center gap-2">
          <Icon
            aria-hidden="true"
            className={`size-4 shrink-0 ${question ? "text-primary" : "text-destructive"}`}
          />
          <CollapsibleTrigger className="w-auto min-w-0 flex-1 rounded-sm font-medium">
            <span className="min-w-0 flex-1">{shortTitle(fix)}</span>
          </CollapsibleTrigger>
          {button && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                if (onAircon) onAircon();
                else if (knock && !asked) setAsked(true);
                else onFix(fix);
              }}
            >
              {button}
            </Button>
          )}
        </div>
        {knock && asked && (
          <p className="pt-1.5 pl-6">Take out non-structural walls?</p>
        )}
        <CollapsibleContent className="pt-1.5 pl-6 text-muted-foreground">
          {fix.why}
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}

/**
 * Check & improve's panel: only what to fix, each with a way to fix it (a
 * layout idea, a fan…). Rooms and new spaces are set up in Walls; the
 * lenses on the plan show why.
 */
export function CheckPanel({
  placing,
  onPlacing,
  fixes,
  airconFixes,
  onAircon,
  onFix,
  goals,
  busy,
}: {
  /** The aircon or fan being added, if any. */
  placing: Appliance["type"] | null;
  onPlacing: (type: Appliance["type"] | null) => void;
  fixes: Fix[];
  /** Items that offer an aircon: too warm, with none in the room. */
  airconFixes: Set<string>;
  onAircon: (fix: Fix) => void;
  onFix: (fix: Fix) => void;
  goals: RoomGoal[] | null;
  /** Layout ideas are being worked out, so fixes wait. */
  busy: boolean;
}) {
  const toFix = fixes.filter((f) => f.id !== "fine");
  const pending = goals ? goalsMet(goals).pending : 0;

  return (
    <div className="flex flex-col gap-6 text-sm">
      <Section title="Check & improve" step required={false}>
        <ApplianceBar placing={placing} onPlacing={onPlacing} />
      </Section>
      <section className="flex flex-col gap-2" aria-label="To adjust">
        <h3 className="flex items-center gap-2 text-h4">
          {goals && !toFix.length && (
            <Check aria-hidden="true" className="size-4 text-primary" />
          )}
          {!goals
            ? "Checking your rooms…"
            : toFix.length
              ? `${toFix.length} thing${toFix.length > 1 ? "s" : ""} to adjust`
              : "Nothing to adjust"}
        </h3>
        {goals && !toFix.length && fixes[0] && (
          <Details>{fixes[0].why}</Details>
        )}
        <ul className="flex flex-col">
          {toFix.map((f) => (
            <FixRow
              key={f.id}
              fix={f}
              busy={busy}
              onFix={onFix}
              onAircon={airconFixes.has(f.id) ? () => onAircon(f) : undefined}
            />
          ))}
        </ul>
        {pending > 0 && (
          <p className="text-sm text-muted-foreground">Checking fresh air…</p>
        )}
      </section>
    </div>
  );
}
