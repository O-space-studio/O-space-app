"use client";

import { ArrowRight, CircleAlert } from "lucide-react";
import Link from "next/link";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { BackButton, type BackTarget } from "./back-button";
import { buttonVariants } from "./button";

/** Something to fix before Next can go on, and the element where it shows. */
export interface StepIssue {
  /** The id of the element to jump to and focus. */
  id: string;
  message: string;
}

/** Where Next goes, and what can stop it. */
export interface NextAction {
  label: ReactNode;
  /** Runs on click; with `href` too, it runs on the way. */
  onClick?: () => void;
  href?: string;
  /**
   * What's still to fix. Next stays available; pressing it calls
   * `onShowIssues` (so the page shows each one where it is) and jumps to the
   * first, instead of going on.
   */
  issues?: StepIssue[];
  /** Whether the page is showing the issues, after Next was pressed. */
  issuesShown?: boolean;
  onShowIssues?: () => void;
  /** Working on it: Next can't be pressed again until it's done. */
  pending?: boolean;
}

/**
 * Whether the issues of a part are showing: off until Next is pressed on it,
 * and off again on any other part, keyed by `key`.
 */
export function useStepIssues(key: string | number) {
  const [shownFor, setShownFor] = useState<string | number | null>(null);
  return { shown: shownFor === key, show: () => setShownFor(key) };
}

/** Scroll to an issue's element and focus it, once the issues have shown. */
function jumpTo(id: string) {
  requestAnimationFrame(() => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.focus({ preventScroll: true });
  });
}

/** An issue's message, shown under the field or group it's about. */
export function IssueNote({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      className={cn(
        "flex items-start gap-1.5 text-sm text-destructive",
        className,
      )}
    >
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      {children}
    </p>
  );
}

/** The outline around a group (tiles, a card) that has an issue. */
export const ISSUE_RING =
  "rounded-xl ring-2 ring-destructive/50 ring-offset-2 ring-offset-background";

const SIZE = "h-11 rounded-full px-6 text-base";
// A set width for most labels, so Back beside it stays put as they change.
const NEXT = cn(buttonVariants({ variant: "accent" }), SIZE, "min-w-60");

/**
 * The accent Next button, a link when given `href`. It always looks
 * available; with issues left, pressing it shows them instead of going on.
 */
function NextButton({
  label,
  onClick,
  href,
  issues,
  onShowIssues,
  pending,
}: NextAction) {
  const content = (
    <>
      {label} <ArrowRight />
    </>
  );
  const first = issues?.[0];
  if (href && !pending && !first) {
    return (
      <Link href={href} onClick={onClick} className={NEXT}>
        {content}
      </Link>
    );
  }
  return (
    <button
      type="button"
      disabled={pending}
      className={NEXT}
      onClick={() => {
        if (!first) return onClick?.();
        onShowIssues?.();
        jumpTo(first.id);
      }}
    >
      {content}
    </button>
  );
}

const noSubscribe = () => () => {};

/** True once on the client, where the page body exists to float over. */
function useMounted() {
  return useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
}

/** The height the Back/Next bar takes at the foot of every page. */
export const STEP_BAR_SPACE = "pb-16";

/**
 * The Back and Next pair for whichever part of the journey is showing, in a
 * slim bar along the foot of the page: Back beside Next (in the accent
 * colour) at the right, with an optional hint before them. Next keeps a set
 * width, so its label doesn't move Back. Once Next has been pressed with issues
 * left, how many takes the hint's place. Pages keep `STEP_BAR_SPACE` clear at
 * their foot, so the bar covers nothing. Show one per screen.
 *
 * It's placed on the page body, so a blurred card around it can't pin it in
 * place (a backdrop filter traps fixed positioning inside it).
 */
export function StepNav({
  back,
  next,
  hint,
}: {
  /** Left out on the first page, where there's nothing to go back to. */
  back?: BackTarget;
  next: NextAction;
  hint?: ReactNode;
}) {
  if (!useMounted()) return null;
  const issues = next.issuesShown ? (next.issues?.length ?? 0) : 0;
  return createPortal(
    <nav
      aria-label="Back and next"
      className="fixed inset-x-0 bottom-0 z-40 flex h-16 items-center gap-4 border-t bg-background px-4 sm:px-6"
    >
      <div className="ml-auto flex min-w-0 items-center gap-3">
        {issues > 0 ? (
          <p role="alert" className="text-sm text-destructive">
            Fix {issues} {issues === 1 ? "thing" : "things"} first
          </p>
        ) : (
          hint && (
            <span className="hidden truncate text-sm text-muted-foreground sm:block">
              {hint}
            </span>
          )
        )}
        {back && <BackButton className={SIZE} {...back} />}
        <NextButton {...next} />
      </div>
    </nav>,
    document.body,
  );
}
