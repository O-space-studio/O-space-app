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
   * Why Next can't go on yet. Next then looks muted, the reason shows above
   * it, and clicking calls `onBlocked` (to point at the fix) instead.
   */
  blocked?: string | null;
  onBlocked?: () => void;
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
const NEXT = cn(buttonVariants({ variant: "accent" }), SIZE);
const BLOCKED =
  "bg-muted text-muted-foreground hover:bg-muted aria-disabled:cursor-not-allowed";

/**
 * The accent Next button, a link when given `href`. It always looks
 * available; with issues left, pressing it shows them instead of going on.
 */
function NextButton({
  label,
  onClick,
  href,
  blocked,
  onBlocked,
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
  if (blocked) {
    return (
      <button
        type="button"
        aria-disabled="true"
        className={cn(NEXT, BLOCKED)}
        onClick={onBlocked}
      >
        {content}
      </button>
    );
  }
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

/**
 * The Back and Next pair for whichever part of the journey is showing,
 * floating in the bottom right corner of every page: Back, then Next in the
 * accent colour, with an optional hint before them. Once Next has been
 * pressed with issues left, a line above it says how many. Show one per
 * screen.
 *
 * It's placed on the page body, so a blurred card around it can't pin it in
 * place (a backdrop filter traps fixed positioning inside it).
 */
export function StepNav({
  back,
  next,
  hint,
}: {
  back: BackTarget;
  next: NextAction;
  hint?: ReactNode;
}) {
  if (!useMounted()) return null;
  return createPortal(
    <nav
      aria-label="Back and next"
      className="fixed inset-x-4 bottom-4 z-40 flex flex-col items-end gap-1.5 sm:inset-x-auto sm:right-6 sm:bottom-6"
    >
      {next.issuesShown && !!next.issues?.length && (
        <p
          role="alert"
          className="rounded-full border border-destructive/30 bg-card px-3 py-1 text-sm text-destructive shadow-sm"
        >
          Fix {next.issues.length}{" "}
          {next.issues.length === 1 ? "thing" : "things"} first
        </p>
      )}
      {next.blocked && (
        <p
          role="status"
          className="rounded-full border bg-card px-3 py-1 text-xs text-muted-foreground shadow-sm"
        >
          {next.blocked}
        </p>
      )}
      <div className="flex w-full items-center gap-2 rounded-full border bg-card p-1.5 shadow-lg sm:w-auto">
        {hint && (
          <span className="hidden max-w-64 truncate px-3 text-sm text-muted-foreground sm:block">
            {hint}
          </span>
        )}
        <BackButton className={SIZE} {...back} />
        <span className="ml-auto">
          <NextButton {...next} />
        </span>
      </div>
    </nav>,
    document.body,
  );
}
