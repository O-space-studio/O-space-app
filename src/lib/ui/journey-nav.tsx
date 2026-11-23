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
const RING = "ring-4 ring-[#d2bca4]/70 dark:ring-primary/30";
const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/**
 * The current step's parts, in their own row under the steps: one labelled
 * segment each, so it's clear which are done, which one is open, and which
 * are still to come.
 */
function PartSteps({ parts }: { parts: StepParts }) {
  return (
    <ol
      aria-label="Parts of this step"
      className="mt-2 flex gap-2 border-t border-border/50 pt-2 sm:gap-3"
    >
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
                className={cn(
                  "block w-full rounded-sm py-1 text-left transition-opacity hover:opacity-70",
                  FOCUS,
                )}
              >
                {content}
              </button>
            ) : (
              <div aria-current={now ? "step" : undefined} className="py-1">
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
 * The bar along the top of the journey pages: the logo, then one segment per
 * step, centred on the page, with the current step's parts in a row beneath.
 * Explored steps are brown, the current one is ringed, the rest are pale. Open
 * steps can be clicked; `actions` handles steps that live on the current page
 * instead of a link.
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
        <ol className="grid grid-cols-5 gap-2 sm:gap-3">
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
              item = (
                <div aria-current="step" className="py-1">
                  {bar}
                  {label}
                  <span className="block text-caption whitespace-nowrap text-muted-foreground">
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
                  className="block cursor-not-allowed py-1 opacity-60"
                >
                  {bar}
                  {label}
                  <span className="sr-only">: {locked}</span>
                </span>
              );
            } else {
              const className = cn(
                "block w-full rounded-sm py-1 text-left transition-opacity hover:opacity-80",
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
              <li key={step.id} className="min-w-0">
                {item}
              </li>
            );
          })}
        </ol>
        {parts && <PartSteps parts={parts} />}
      </nav>
    </header>
  );
}
