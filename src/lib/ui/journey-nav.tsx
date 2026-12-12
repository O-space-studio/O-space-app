"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { updateJourney, useJourney, type Journey } from "@/lib/journey";
import { setAdvanced, useAdvanced } from "@/lib/mode";
import { cn } from "@/lib/utils";
import { FieldRequirement } from "./field";
import { Label } from "./label";
import { Logo } from "./logo";
import { Switch } from "./switch";

export type JourneyStep = "editor" | "analyse" | "quiz" | "3d" | "buy";

const EDITOR_FIRST = "Finish the editor first: every part of it, up to Walls.";
const QUIZ_FIRST = "Finish the quiz first: pick a starting look.";

/**
 * The steps of a project, in order. A step opens only once every step before
 * it is done, all its parts included; `locked` says what's still needed, or
 * null when the step is open.
 */
const STEPS: {
  id: JourneyStep;
  label: string;
  href?: string;
  /** Said to be optional beside its name while it's the current step. */
  optional?: boolean;
  /** Shown only in Advanced mode. */
  advanced?: boolean;
  locked: (j: Journey) => string | null;
}[] = [
  { id: "editor", label: "Editor", href: "/editor", locked: () => null },
  {
    // Optional, so it never holds the later steps up.
    id: "analyse",
    label: "Check & improve",
    href: "/editor?view=analyse",
    optional: true,
    advanced: true,
    locked: (j) => (j.planReady ? null : EDITOR_FIRST),
  },
  {
    id: "quiz",
    label: "Quiz",
    href: "/quiz",
    locked: (j) => (j.planReady ? null : EDITOR_FIRST),
  },
  {
    id: "3d",
    label: "3D visualiser",
    href: "/editor?view=3d",
    locked: (j) => (!j.planReady ? EDITOR_FIRST : !j.look ? QUIZ_FIRST : null),
  },
  {
    id: "buy",
    label: "Buy / price",
    href: "/buy",
    locked: (j) =>
      !j.planReady
        ? EDITOR_FIRST
        : !j.look
          ? QUIZ_FIRST
          : j.stepReached < 3
            ? "Look at your design in the 3D visualiser first."
            : null,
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
const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/** A soft accent pill behind the line, marking the step you're on. */
function OnPill({ children }: { children: ReactNode }) {
  return (
    <div className="relative">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -inset-x-1.5 -top-1 h-[11px] rounded-full bg-accent ring-1 ring-ring/20"
      />
      <div className="relative">{children}</div>
    </div>
  );
}

/**
 * The current step's bar, split into one thin segment per part, each named
 * underneath: soft brown once explored, olive for the part open now, pale until
 * reached (its name in the muted text colour). Explored parts can be clicked to go there.
 */
function Segments({ parts }: { parts: StepParts }) {
  return (
    <OnPill>
      <ol aria-label="Parts of this step" className="relative flex gap-1.5">
        {parts.labels.map((label, i) => {
          const now = i === parts.at;
          const explored = i <= parts.reached;
          const open = parts.onSelect && !now && explored;
          const content = (
            <>
              <span
                aria-hidden="true"
                className={cn(
                  BAR,
                  now
                    ? "bg-ring dark:bg-accent-strong"
                    : explored
                      ? "bg-primary/70 dark:bg-primary"
                      : "bg-border dark:bg-foreground/25",
                )}
              />
              <span
                className={cn(
                  "mt-2.5 block truncate text-xs",
                  // Explored parts (which can be clicked) are darker than
                  // the ones still ahead; both stay readable (WCAG AA).
                  now
                    ? "font-medium text-foreground"
                    : explored
                      ? "text-foreground"
                      : "text-muted-foreground",
                )}
              >
                {label}
              </span>
            </>
          );
          return (
            <li key={label} className="min-w-0 flex-1" title={label}>
              {open ? (
                <button
                  type="button"
                  aria-label={
                    i < parts.at ? `Go back to ${label}` : `Go to ${label}`
                  }
                  onClick={() => parts.onSelect?.(i)}
                  className={cn(
                    "block w-full rounded-sm text-left transition-opacity hover:opacity-70",
                    FOCUS,
                  )}
                >
                  {content}
                </button>
              ) : (
                <div aria-current={now ? "step" : undefined}>{content}</div>
              )}
            </li>
          );
        })}
      </ol>
    </OnPill>
  );
}

/** The top of a page whose `JourneyNav` is an `overlay`: clear of the header. */
export const NAV_SPACE = "pt-22";

/**
 * The one bar along the top of the journey pages: the logo, then one section
 * per step, centred on the page, each named above its bar. The current step
 * is wider and its bar splits into its parts, each named underneath. Explored steps are brown, the rest are pale. Open
 * steps can be clicked to go to them; `actions` handles steps that live on
 * the current page instead of a link.
 */
export function JourneyNav({
  current,
  parts,
  actions,
  saved = true,
  tour,
  extra,
  overlay = false,
}: {
  current: JourneyStep;
  parts?: StepParts;
  actions?: Partial<Record<JourneyStep, () => void>>;
  /**
   * Whether the work is saved: true for "Saved", a note
   * (like "Saving…" or why it isn't saved yet), a warning when saving
   * failed, or null to say nothing (no work yet).
   */
  saved?: boolean | string | { warn: string } | null;
  /** Save now, from a Save button beside the status. */
  onSave?: () => void;
  /** Why it can't be saved yet, which disables the Save button. */
  cantSave?: string | null;
  /** A help button for the page, beside the logo (the Tour). */
  tour?: ReactNode;
  /** More buttons for the page, at the right (like Export). */
  extra?: ReactNode;
  /**
   * Floats over the page (which clears `NAV_SPACE` at its top), fading into
   * what's behind it. Only its own controls take clicks.
   */
  overlay?: boolean;
}) {
  const journey = useJourney();
  const advanced = useAdvanced();
  const at = STEPS.findIndex((s) => s.id === current);
  // Opening a step explores it, and every step before it.
  useEffect(() => {
    updateJourney((j) => (j.stepReached >= at ? j : { ...j, stepReached: at }));
  }, [at]);
  const explored = Math.max(at, journey.stepReached);

  return (
    <header
      className={cn(
        // Solid behind the steps, then fading out toward the page below.
        "grid grid-cols-[auto_1fr] items-start gap-x-4 bg-linear-to-b from-background from-75% to-background/0 px-4 pt-3 pb-2.5 sm:grid-cols-[1fr_minmax(0,56rem)_1fr] sm:gap-x-8 sm:px-6",
        overlay &&
          // Taller than NAV_SPACE: solid past the step names, then a fade.
          "pointer-events-none absolute inset-x-0 top-0 z-30 h-26 *:pointer-events-auto",
      )}
    >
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
            // Hidden, not removed: `stepReached` counts every step.
            if (step.advanced && !advanced && !now) return null;
            const locked = now ? null : step.locked(journey);
            const label = (
              <span
                className={cn(
                  "mb-2.5 block truncate text-sm",
                  now ? "font-medium text-foreground" : "text-muted-foreground",
                )}
              >
                {step.label}
                {now && step.optional && (
                  <>
                    {" "}
                    <FieldRequirement required={false} />
                  </>
                )}
              </span>
            );
            const bar = (
              <span
                aria-hidden="true"
                className={cn(
                  BAR,
                  // Explored steps are brown, the rest stay pale.
                  now
                    ? "bg-ring dark:bg-accent-strong"
                    : i <= explored
                      ? "bg-primary/70 dark:bg-primary"
                      : "bg-border dark:bg-foreground/25",
                )}
              />
            );

            let item: ReactNode;
            if (now) {
              item = (
                <div aria-current="step" className="py-1">
                  {label}
                  {parts ? <Segments parts={parts} /> : <OnPill>{bar}</OnPill>}
                </div>
              );
            } else if (locked) {
              item = (
                <span
                  aria-disabled="true"
                  title={locked}
                  className="block cursor-not-allowed py-1 opacity-60"
                >
                  {label}
                  {bar}
                  <span className="sr-only">: {locked}</span>
                </span>
              );
            } else {
              const className = cn(
                "block w-full rounded-sm py-1 text-left transition-opacity hover:opacity-70",
                FOCUS,
              );
              const action = actions?.[step.id];
              item = action ? (
                <button type="button" onClick={action} className={className}>
                  {label}
                  {bar}
                </button>
              ) : (
                <Link href={step.href!} className={className}>
                  {label}
                  {bar}
                </Link>
              );
            }
            return (
              <li
                key={step.id}
                className={cn(
                  "min-w-0 transition-[flex-grow] duration-300",
                  // The current step takes the room to name its parts.
                  now ? "flex-[3]" : "flex-1",
                )}
              >
                {item}
              </li>
            );
          })}
        </ol>
      </nav>
      {/* The utility controls, at the right: the save status, help, export, Advanced. */}
      <div className="flex items-center gap-3 justify-self-end pt-1 text-xs whitespace-nowrap shrink-0">
        {saved && (
          <span
            role="status"
            title="Saved on this device"
            className={cn(
              "flex shrink-0 items-center gap-1.5",
              typeof saved === "object"
                ? "text-destructive"
                : "text-muted-foreground",
            )}
          >
            {saved === true && (
              <Check aria-hidden="true" className="size-3.5 text-ring" />
            )}
            {saved === true
              ? "Saved"
              : typeof saved === "object"
                ? saved.warn
                : saved}
          </span>
        )}
        {saved && (tour || extra) && (
          <span aria-hidden="true" className="h-4 w-px bg-border" />
        )}
        {tour}
        {extra}
        <span className="flex shrink-0 items-center gap-1.5">
          <Switch
            id="advanced-mode"
            size="sm"
            checked={advanced}
            onCheckedChange={setAdvanced}
          />
          <Label
            htmlFor="advanced-mode"
            title="Show the analysis tools: Check & improve, airflow and temperature maps, and finding spots for new spaces"
            className="text-xs font-normal text-muted-foreground"
          >
            Advanced
          </Label>
        </span>
        {/* Hidden for now: auto-save keeps the plan on this device after
            every change, so a Save button isn't needed. */}
        {/* {onSave && (
          <Button
            variant="outline"
            size="sm"
            disabled={!!cantSave}
            title={cantSave ?? undefined}
            onClick={onSave}
          >
            Save
          </Button>
        )} */}
      </div>
    </header>
  );
}
