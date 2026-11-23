import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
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
   * Why Next can't go on yet. Next then looks muted, the reason shows under
   * it, and clicking calls `onBlocked` (to point at the fix) instead.
   */
  blocked?: string | null;
  onBlocked?: () => void;
  /** Working on it: Next can't be pressed again until it's done. */
  pending?: boolean;
}

const NEXT = cn(buttonVariants({ variant: "accent", size: "lg" }), "px-4");
const BLOCKED =
  "bg-muted text-muted-foreground hover:bg-muted aria-disabled:cursor-not-allowed";

/** The accent Next button, a link when given `href`. */
export function NextButton({
  label,
  onClick,
  href,
  blocked,
  onBlocked,
  pending,
  className,
}: NextAction & { className?: string }) {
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
        className={cn(NEXT, BLOCKED, className)}
        onClick={onBlocked}
      >
        {content}
      </button>
    );
  }
  if (href && !pending) {
    return (
      <Link href={href} onClick={onClick} className={cn(NEXT, className)}>
        {content}
      </Link>
    );
  }
  return (
    <button
      type="button"
      disabled={pending}
      className={cn(NEXT, className)}
      onClick={onClick}
    >
      {content}
    </button>
  );
}

/**
 * The Back and Next pair at the foot of every part of the journey: Back on
 * the left, Next (in the accent colour) on the right, with an optional hint
 * between. When Next is blocked, the reason shows under it.
 */
export function StepNav({
  back,
  next,
  hint,
  className,
}: {
  back: BackTarget;
  next: NextAction;
  hint?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BackButton {...back} />
        <div className="ml-auto flex items-center gap-3">
          {hint && (
            <span className="text-caption text-muted-foreground">{hint}</span>
          )}
          <NextButton {...next} />
        </div>
      </div>
      {next.blocked && (
        <p className="text-right text-xs text-muted-foreground">
          {next.blocked}
        </p>
      )}
    </div>
  );
}
