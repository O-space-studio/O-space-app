"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { BackButton, type BackTarget } from "./back-button";
import { buttonVariants } from "./button";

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
  /** Working on it: Next can't be pressed again until it's done. */
  pending?: boolean;
}

const SIZE = "h-11 rounded-full px-6 text-base";
const NEXT = cn(buttonVariants({ variant: "accent" }), SIZE);
const BLOCKED =
  "bg-muted text-muted-foreground hover:bg-muted aria-disabled:cursor-not-allowed";

/** The accent Next button, a link when given `href`. */
function NextButton({
  label,
  onClick,
  href,
  blocked,
  onBlocked,
  pending,
}: NextAction) {
  const content = (
    <>
      {label} <ArrowRight />
    </>
  );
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
  if (href && !pending) {
    return (
      <Link href={href} onClick={onClick} className={NEXT}>
        {content}
      </Link>
    );
  }
  return (
    <button type="button" disabled={pending} className={NEXT} onClick={onClick}>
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
 * accent colour, with an optional hint before them. When Next is blocked, the
 * reason shows just above it. Show one per screen.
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
