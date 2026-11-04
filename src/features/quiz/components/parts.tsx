import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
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

const PILL = cn(
  "group inline-flex items-center gap-2.5 rounded-full bg-primary px-[26px] py-[11px] text-base font-medium text-primary-foreground shadow-[0_10px_24px_-12px_rgba(72,44,37,0.5)] transition-[background-color,filter,opacity] duration-300 hover:brightness-[0.88] disabled:pointer-events-none disabled:opacity-40",
  FOCUS,
);

const Arrow = () => (
  <ArrowRight
    aria-hidden="true"
    className="size-[18px] transition-transform duration-[350ms] group-hover:translate-x-1"
  />
);

/** The brown pill that moves the quiz on. A link when given `href`; `onClick` runs either way. */
export function NextButton({
  children,
  onClick,
  disabled,
  href,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  href?: string;
}) {
  if (href && !disabled) {
    return (
      <Link href={href} onClick={onClick} className={PILL}>
        {children}
        <Arrow />
      </Link>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={PILL}
    >
      {children}
      <Arrow />
    </button>
  );
}

/** A quiet text button, for Back and Change. */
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

/** The step's footer: Back on the left, a hint and the next button on the right. */
export function StepFooter({
  back,
  hint,
  next,
}: {
  back?: ReactNode;
  hint?: ReactNode;
  next: ReactNode;
}) {
  return (
    <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-border/60 pt-5">
      <div className="flex items-center gap-4">{back}</div>
      <div className="ml-auto flex items-center gap-4">
        {hint && (
          <span className="text-caption text-muted-foreground">{hint}</span>
        )}
        {next}
      </div>
    </div>
  );
}
