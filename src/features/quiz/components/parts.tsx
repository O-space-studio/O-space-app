import type { ReactNode } from "react";
import type { BackTarget } from "@/lib/ui/back-button";
import {
  ISSUE_RING,
  IssueNote,
  StepNav,
  type NextAction,
  type StepIssue,
} from "@/lib/ui/step-nav";
import { cn } from "@/lib/utils";

/** How a step's text rises in when it appears (none for reduced motion). */
export const ENTER =
  "animate-in fade-in slide-in-from-bottom-1 duration-700 ease-out [animation-fill-mode:backwards] motion-reduce:animate-none";

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring";

/** A step's heading, with one word in italic brand brown, and its subtitle. */
export function StepHeading({
  before,
  em,
  after,
  sub,
}: {
  before: string;
  em: string;
  after?: string;
  sub: string;
}) {
  return (
    <div>
      <h1
        className={cn(
          "font-heading text-[clamp(2rem,5vw,3rem)] leading-[1.1] tracking-[-0.019em] text-balance",
          ENTER,
        )}
      >
        {before}
        <em className="tracking-[-0.0125em] text-primary">{em}</em>
        {after}
      </h1>
      <p
        className={cn(
          "mt-2 font-heading text-[1.25rem]/[1.6rem] text-muted-foreground",
          ENTER,
          "[animation-delay:90ms]",
        )}
      >
        {sub}
      </p>
    </div>
  );
}

/** A quiet text button, for Change. */
export function TextButton({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "min-h-11 rounded-sm text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline",
        FOCUS,
      )}
    >
      {children}
    </button>
  );
}

/** A choice that can be picked: a picture with a label under it. */
export function OptionTile({
  pressed,
  onClick,
  label,
  children,
  className,
}: {
  pressed: boolean;
  onClick: () => void;
  label?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-xl border bg-background/60 text-left transition-[border-color,box-shadow] duration-300",
        pressed
          ? "border-primary shadow-[0_0_0_1px_var(--color-primary),0_16px_32px_-20px_rgba(72,44,37,0.45)]"
          : "border-border hover:border-primary/40",
        FOCUS,
        className,
      )}
    >
      {children}
      {label && <span className="px-3 py-2 text-sm">{label}</span>}
    </button>
  );
}

/** Whether a screen's issues are showing, from `useStepIssues`. */
export interface Issues {
  shown: boolean;
  show: () => void;
}

/**
 * The step's footer: the shared Back and Next pair, with a hint beside Next.
 * With an `issue` left, Next shows it on the screen instead of going on.
 */
export function StepFooter({
  back,
  hint,
  next,
  issue,
  issues,
}: {
  back: BackTarget;
  hint?: ReactNode;
  next: NextAction;
  issue: StepIssue | null;
  issues: Issues;
}) {
  return (
    <StepNav
      back={back}
      hint={hint}
      next={{
        ...next,
        issues: issue ? [issue] : [],
        issuesShown: issues.shown,
        onShowIssues: issues.show,
      }}
    />
  );
}

/**
 * The choices a screen's issue is about, outlined with the issue under them
 * once Next has been pressed. Focusable, so Next can jump to it.
 */
export function IssueGroup({
  id,
  issue,
  className,
  children,
}: {
  id: string;
  issue: string | null;
  className?: string;
  children: ReactNode;
}) {
  return (
    <>
      <div
        id={id}
        tabIndex={-1}
        className={cn(className, "outline-none", issue && ISSUE_RING)}
      >
        {children}
      </div>
      {issue && <IssueNote className="mt-3">{issue}</IssueNote>}
    </>
  );
}
