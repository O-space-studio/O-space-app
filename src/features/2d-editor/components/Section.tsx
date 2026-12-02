"use client";

import { Minus, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/lib/ui/button";
import { FieldRequirement } from "@/lib/ui/field";
import { Input } from "@/lib/ui/input";

/**
 * A titled part of the inspector, with an optional badge beside the title.
 * `step` makes it the heading of the editor part that's open: a larger
 * title over its one-line description.
 */
export function Section({
  id,
  title,
  badge,
  description,
  children,
  className,
  step = false,
  required,
}: {
  id?: string;
  title?: string;
  badge?: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  className?: string;
  step?: boolean;
  /** Marks the section as required or optional; leave out to mark neither. */
  required?: boolean;
}) {
  return (
    <section id={id} className={cn("flex flex-col gap-5", className)}>
      {(title || description) && (
        <header className={cn("flex flex-col", step ? "gap-1.5" : "gap-1")}>
          {title && (
            <div className="flex items-center justify-between gap-2">
              <h2 className={step ? "font-heading text-h3" : "text-h4"}>
                {title}
                {required !== undefined && (
                  <>
                    {" "}
                    <FieldRequirement required={required} />
                  </>
                )}
              </h2>
              {badge}
            </div>
          )}
          {description && (
            <p className="text-sm text-muted-foreground">{description}</p>
          )}
        </header>
      )}
      {children}
    </section>
  );
}

/** A label above some content, with a note below it. */
export function Group({
  label,
  htmlFor,
  aside,
  note,
  children,
}: {
  label: string;
  htmlFor?: string;
  /** Shown at the right end of the label line. */
  aside?: ReactNode;
  note?: ReactNode;
  children: ReactNode;
}) {
  const Label = htmlFor ? "label" : "span";
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <Label htmlFor={htmlFor}>{label}</Label>
        {aside && <span className="text-muted-foreground">{aside}</span>}
      </div>
      {children}
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
    </div>
  );
}

/** One label and value on a line. */
export function Row({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right tabular-nums">{children}</span>
    </div>
  );
}

/**
 * A length in mm to type, or step up and down with the buttons. Applies on
 * Enter or when the field loses focus; Esc puts the stored length back.
 */
export function MmField({
  id,
  value,
  step,
  onCommit,
  disabled,
  label = "length",
}: {
  id: string;
  /** The stored length in mm, or null when it can't be shown. */
  value: number | null;
  step: number;
  onCommit: (mm: number) => void;
  disabled?: boolean;
  /** What it is, for the buttons' labels: "Longer by 150 mm". */
  label?: "length" | "width";
}) {
  const shown = value === null ? "" : String(Math.round(value));
  const commit = (text: string) => {
    const mm = Number(text.replace(/[^\d.]/g, ""));
    if (text.trim() === "" || !Number.isFinite(mm) || mm <= 0) return;
    if (Math.round(mm) !== Math.round(value ?? NaN)) onCommit(mm);
  };
  const [less, more] =
    label === "width" ? ["Narrower", "Wider"] : ["Shorter", "Longer"];
  return (
    <div className="flex gap-2">
      <div className="relative min-w-0 flex-1">
        <Input
          // Remounts when the length changes elsewhere (dragging, undo).
          key={`${id}-${shown}`}
          id={id}
          inputMode="numeric"
          defaultValue={shown}
          placeholder="—"
          disabled={disabled || value === null}
          className="h-10 pr-10"
          onBlur={(e) => {
            commit(e.target.value);
            // A refused or rounded value wouldn't remount, so show the stored one.
            e.target.value = shown;
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              e.currentTarget.value = shown;
              e.currentTarget.blur();
            }
          }}
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">
          mm
        </span>
      </div>
      <Button
        variant="outline"
        size="icon-lg"
        className="size-10"
        aria-label={`${less} by ${step} mm`}
        disabled={disabled || value === null}
        onClick={() => value !== null && onCommit(value - step)}
      >
        <Minus />
      </Button>
      <Button
        variant="outline"
        size="icon-lg"
        className="size-10"
        aria-label={`${more} by ${step} mm`}
        disabled={disabled || value === null}
        onClick={() => value !== null && onCommit(value + step)}
      >
        <Plus />
      </Button>
    </div>
  );
}
