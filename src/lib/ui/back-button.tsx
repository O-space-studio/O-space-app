import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { buttonVariants } from "./button";
import { LinkPending } from "./link-pending";

export type BackTarget =
  { onClick: () => void; href?: never } | { href: string; onClick?: never };

/**
 * The Back button every part of the journey shows, in the same style: to the
 * part before, or from a step's first part to the last part of the step
 * before. Takes `onClick` to stay on the page, or `href` to go to another.
 * Usually shown with Next in a `StepNav`.
 */
export function BackButton({
  className,
  ...target
}: BackTarget & { className?: string }) {
  const classes = cn(
    buttonVariants({ variant: "outline", size: "lg" }),
    "px-3.5 hover:bg-accent hover:text-accent-foreground",
    className,
  );
  return target.href !== undefined ? (
    <Link href={target.href} className={classes}>
      <LinkPending icon={<ArrowLeft />} /> Back
    </Link>
  ) : (
    <button type="button" className={classes} onClick={target.onClick}>
      <ArrowLeft /> Back
    </button>
  );
}
