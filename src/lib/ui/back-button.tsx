import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "./button";

type Target =
  { onClick: () => void; href?: never } | { href: string; onClick?: never };

/**
 * The Back button every part of the journey shows, in the same style: to the
 * part before, or from a step's first part to the last part of the step
 * before. Takes `onClick` to stay on the page, or `href` to go to another.
 */
export function BackButton({
  className,
  ...target
}: Target & { className?: string }) {
  const classes = cn(
    buttonVariants({ variant: "ghost", size: "lg" }),
    className,
  );
  const content = (
    <>
      <ArrowLeft /> Back
    </>
  );
  return target.href !== undefined ? (
    <Link href={target.href} className={classes}>
      {content}
    </Link>
  ) : (
    <Button
      variant="ghost"
      size="lg"
      className={className}
      onClick={target.onClick}
    >
      {content}
    </Button>
  );
}
