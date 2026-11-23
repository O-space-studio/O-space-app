"use client";

import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { updateJourney, useJourney, type Journey } from "@/lib/journey";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";

export type JourneyStep = "editor" | "analyse" | "quiz" | "3d" | "buy";

/**
 * The steps of a project, in order. Each opens once the one before is done;
 * `locked` says what's still needed, or null when the step is open.
 */
const STEPS: {
  id: JourneyStep;
  label: string;
  href?: string;
  locked: (j: Journey) => string | null;
}[] = [
  { id: "editor", label: "Editor", href: "/editor", locked: () => null },
  {
    // Optional: the quiz opens with the plan, whether or not this was visited.
    id: "analyse",
    label: "Check & improve",
    href: "/editor?view=analyse",
    locked: (j) => (j.planReady ? null : "Finish your plan first."),
  },
  {
    id: "quiz",
    label: "Quiz",
    href: "/quiz",
    locked: (j) =>
      j.planReady
        ? null
        : "Finish your plan first: confirm it, then set the scale and ceiling height.",
  },
  {
    id: "3d",
    label: "3D visualiser",
    href: "/editor?view=3d",
    locked: (j) =>
      !j.planReady
        ? "Finish your plan first."
        : !j.look
          ? "Pick a starting look in the quiz first."
          : null,
  },
  {
    id: "buy",
    label: "Buy / price",
    href: "/buy",
    locked: (j) => (j.planReady ? null : "Finish your plan first."),
  },
];

/**
 * The parts of the current step, which one the user is on, and the furthest
 * one they've explored. `at` equal to the number of parts means they're all
 * done. With `onSelect`, every explored part other than the current one can be
 * clicked to go to it, backwards or forwards: the same rule on every step.
 */
export interface StepParts {
  labels: string[];
  at: number;
  reached: number;
  onSelect?: (part: number) => void;
}

const BAR = "block h-[3px] rounded-full transition-colors";
// The current step, or part, is ringed in the accent olive.
const RING = "ring-4 ring-ring/30";
const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
// Clickable steps and parts light up in the accent tint on hover.
const HOVER = "rounded-md transition-colors hover:bg-accent";

/**
 * The current step's parts, inside its expanded section of the bar: one
 * labelled segment each, so it's clear which are done, which one is open, and
 * which are still to come.
 */
function Parts({ parts }: { parts: StepParts }) {
  return (
    <ol aria-label="Parts of this step" className="flex gap-1.5">
      {parts.labels.map((label, i) => {
        const now = i === parts.at;
        const explored = i <= parts.reached;
        const done = i < parts.at;
        const content = (
          <>
            <span
              aria-hidden="true"
              className={cn(
                BAR,
                // Explored parts are brown, the rest stay pale.
                explored ? "bg-primary" : "bg-border",
                now && RING,
              )}
            />
            <span
              className={cn(
                "mt-2 block truncate text-xs max-sm:overflow-visible max-sm:whitespace-nowrap",
                now
                  ? "font-medium text-foreground"
                  : explored
                    ? "text-foreground/80"
                    : "text-muted-foreground/70",
                // On a phone, only the current part keeps its label.
                !now && "max-sm:sr-only",
              )}
            >
              {done && <span aria-hidden="true">✓ </span>}
              {label}
            </span>
          </>
        );
        const open = parts.onSelect && !now && explored;
        return (
          <li key={label} className="min-w-0 flex-1">
            {open ? (
              <button
                type="button"
                aria-label={done ? `Go back to ${label}` : `Go to ${label}`}
                onClick={() => parts.onSelect?.(i)}
                className={cn("block w-full px-1 py-1 text-left", HOVER, FOCUS)}
              >
                {content}
              </button>
            ) : (
              <div
                aria-current={now ? "step" : undefined}
                className="px-1 py-1"
              >
                {content}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The one bar along the top of the journey pages: the logo, then one section
 * per step, centred on the page. The current step's section extends out, on
 * the accent tint, to show its parts; the others stay compact. Explored steps
 * are brown, the rest are pale. Open steps can be clicked to go to them, and
 * then they extend instead; `actions` handles steps that live on the current
 * page instead of a link.
 */
export function JourneyNav({
  current,
  parts,
  actions,
}: {
  current: JourneyStep;
  parts?: StepParts;
  actions?: Partial<Record<JourneyStep, () => void>>;
}) {
  const journey = useJourney();
  const at = STEPS.findIndex((s) => s.id === current);
  const part = parts && (parts.labels[parts.at] ?? "Done");
  // Opening a step explores it, and every step before it.
  useEffect(() => {
    updateJourney((j) => (j.stepReached >= at ? j : { ...j, stepReached: at }));
  }, [at]);
  const explored = Math.max(at, journey.stepReached);
  return (
    <header className="grid grid-cols-[auto_1fr] items-start gap-x-4 border-b border-border/70 bg-background px-4 pt-3 pb-2.5 sm:grid-cols-[1fr_minmax(0,56rem)_1fr] sm:gap-x-8 sm:px-6">
      <Link
        href="/"
        aria-label="O.space home"
        className="mt-0.5 justify-self-start rounded-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
      >
        <Logo className="h-7 w-auto" />
      </Link>
      <nav aria-label="Your project" className="min-w-0">
        <ol className="flex items-start gap-2 sm:gap-3">
          {STEPS.map((step, i) => {
            const now = i === at;
            const locked = now ? null : step.locked(journey);
            const label = (
              <span
                className={cn(
                  "mt-2.5 block truncate text-sm max-sm:overflow-visible",
                  now ? "font-medium text-foreground" : "text-muted-foreground",
                  // On a phone, only the current step keeps its label.
                  !now && "max-sm:sr-only",
                )}
              >
                {step.label}
              </span>
            );
            const bar = (
              <span
                aria-hidden="true"
                className={cn(
                  BAR,
                  // Explored steps are brown, the rest stay pale.
                  i <= explored ? "bg-primary" : "bg-border",
                  now && RING,
                )}
              />
            );

            let item: ReactNode;
            if (now) {
              // Extended out: the step's parts, then its name and place.
              item = (
                <div
                  aria-current="step"
                  className="rounded-lg bg-accent/60 px-2 pt-1.5 pb-1"
                >
                  {parts ? <Parts parts={parts} /> : bar}
                  <span className="mt-1.5 block text-sm font-medium text-foreground">
                    {step.label}
                  </span>
                  <span className="block truncate text-caption text-muted-foreground">
                    Step {i + 1} of {STEPS.length}
                    {part && ` · ${part}`}
                  </span>
                </div>
              );
            } else if (locked) {
              item = (
                <span
                  aria-disabled="true"
                  title={locked}
                  className="block cursor-not-allowed px-1 py-2.5 opacity-60"
                >
                  {bar}
                  {label}
                  <span className="sr-only">: {locked}</span>
                </span>
              );
            } else {
              const className = cn(
                "block w-full px-1 py-2.5 text-left",
                HOVER,
                FOCUS,
              );
              const action = actions?.[step.id];
              item = action ? (
                <button type="button" onClick={action} className={className}>
                  {bar}
                  {label}
                </button>
              ) : (
                <Link href={step.href!} className={className}>
                  {bar}
                  {label}
                </Link>
              );
            }
            return (
              <li
                key={step.id}
                className={cn(
                  "min-w-0 transition-[flex-grow] duration-300",
                  // The current step takes the room to show its parts.
                  now ? "flex-[3]" : "flex-1",
                )}
              >
                {item}
              </li>
            );
          })}
        </ol>
      </nav>
    </header>
  );
}
