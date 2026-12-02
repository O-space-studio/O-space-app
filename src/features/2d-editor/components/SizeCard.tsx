"use client";

import { Info, Ruler as RulerIcon, X } from "lucide-react";
import { useState, type ComponentProps, type Dispatch } from "react";
import { Button } from "@/lib/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/lib/ui/field";
import { Input } from "@/lib/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/lib/ui/tooltip";
import { SCALE_SOURCES } from "../scale";
import type { Action } from "../state";
import type { Doc, Ruler } from "../types";
import { Section } from "./Section";

const SCALE_TIP =
  "We use this wall's real length to work out the scale of your whole plan.";

/**
 * A field whose placeholder says what goes in it, and whose `hint`, with the
 * number to use, shows under it while it's being typed in, so it can still
 * be read. `filled` shows there instead until the value is edited, and again
 * once the field is left, if still given. An `error` takes the place of both.
 */
function HintField({
  id,
  label,
  hint,
  filled,
  tip,
  error,
  check,
  onBlur,
  onChange,
  ...input
}: {
  id: string;
  label: string;
  hint: string;
  /** Where the value already in the field came from. */
  filled?: string;
  /** More about the field, behind an icon beside its label. */
  tip?: string;
  /** Shown however it came about, such as Next being pressed. */
  error?: string | null;
  /**
   * What's wrong with what's typed, or null when it's fine. Only said once
   * the field has been left, so typing isn't met with an error.
   */
  check?: (text: string) => string | null;
} & ComponentProps<typeof Input>) {
  const [focused, setFocused] = useState(false);
  const [typed, setTyped] = useState(
    String(input.value ?? input.defaultValue ?? "") !== "",
  );
  const [edited, setEdited] = useState(false);
  // Not while a new value is being typed over the filled one.
  const source = focused && edited ? undefined : filled;
  // What the field's own check said when it was last left.
  const [left, setLeft] = useState<string | null>(null);
  error = error ?? (focused ? null : left);
  return (
    <Field data-invalid={!!error || undefined}>
      <div className="flex items-center gap-1.5">
        <FieldLabel htmlFor={id} required={input.required}>
          {label}
        </FieldLabel>
        {tip && (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={tip}
                  className="rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
                />
              }
            >
              <Info aria-hidden="true" className="size-4" />
            </TooltipTrigger>
            <TooltipContent>{tip}</TooltipContent>
          </Tooltip>
        )}
      </div>
      <Input
        id={id}
        aria-invalid={!!error || undefined}
        onFocus={() => setFocused(true)}
        onBlur={(e) => {
          setFocused(false);
          setLeft(check?.(e.target.value.trim()) ?? null);
          onBlur?.(e);
        }}
        onChange={(e) => {
          setTyped(e.target.value !== "");
          setEdited(true);
          onChange?.(e);
        }}
        {...input}
      />
      {error ? (
        <FieldError>{error}</FieldError>
      ) : source ? (
        <FieldDescription>{source}</FieldDescription>
      ) : (
        focused && typed && <FieldDescription>{hint}</FieldDescription>
      )}
    </Field>
  );
}

/**
 * The Size & height part of the editor: how the plan gets its real size,
 * and the ceiling height. A plan from an image is sized by measuring one wall
 * whose length is known, started with a button; a template or a blank plan
 * is already to size, so it only asks for the ceiling height.
 */
export function SizeCard({
  doc,
  dispatch,
  canMeasure,
  kind,
  onStandard,
  measuring,
  onMeasure,
  ruler,
  mm,
  onMm,
  onApply,
  scaleIssue,
  ceilingIssue,
  standard = false,
}: {
  doc: Doc;
  dispatch: Dispatch<Action>;
  /** There's a wall or an image on the plan to measure. */
  canMeasure: boolean;
  /** Where the plan came from, which says where its size came from. */
  kind: "upload" | "template" | "blank";
  /** Go back to a template's own size, after measuring it again. */
  onStandard?: () => void;
  /** Measuring a wall now: clicks on the plan mark its ends. */
  measuring: boolean;
  onMeasure: (on: boolean) => void;
  /** The line drawn on the plan, once both ends are clicked. */
  ruler: Ruler | null;
  /** A wall length as typed, in mm, or null until something is. */
  mm: string | null;
  onMm: (mm: string) => void;
  /** Set the size from the line and its length (Enter in the field). */
  onApply: () => void;
  scaleIssue?: string | null;
  ceilingIssue?: string | null;
  /** A template: its sizes are the HDB standard, filled in. */
  standard?: boolean;
}) {
  const drawn = ruler?.b ? { a: ruler.a, b: ruler.b } : null;
  const reference = doc.scale?.reference;
  // The wall the length is for: a new one being measured, or the one the
  // size was set from.
  const line = measuring ? drawn : reference ? reference : null;
  const known = reference ? String(Math.round(reference.lengthM * 1000)) : "";
  // How the size was set; nothing to add for a template's own.
  const status = measuring
    ? "Click both ends of a wall whose length you know, e.g. one with a length printed on the plan."
    : kind === "blank" && !reference
      ? "Drawn in real sizes."
      : onStandard
        ? "Size set from a wall you measured."
        : kind === "template"
          ? null
          : !doc.scale
            ? "We need one real length to size your plan."
            : doc.scale.source === "user"
              ? "Size set by you."
              : `Size set ${SCALE_SOURCES[doc.scale.source]}.`;
  return (
    <Section
      title="Size & height"
      description={
        standard
          ? "This template is to size."
          : "Real sizes for the 3D view and your price. You'll fix and add walls next."
      }
      step
      required
    >
      <div
        id="scale-measure"
        tabIndex={-1}
        className="flex flex-col items-start gap-3 outline-none"
      >
        {status && <p className="text-sm">{status}</p>}
        <div className="w-full">
          <HintField
            // A fresh field for each wall, so a new one takes the focus.
            key={
              line ? `${line.a.x},${line.a.y},${line.b.x},${line.b.y}` : "none"
            }
            id="scale-length"
            label="Set scale: wall length (mm)"
            tip={SCALE_TIP}
            placeholder="e.g. 3200"
            hint="Use the length printed on your plan. Enter sets it."
            // Only while it's the template's own length, untouched.
            filled={
              standard && reference && !onStandard && !measuring && mm === null
                ? "Pre-filled estimate. Change it if yours differs."
                : undefined
            }
            error={scaleIssue}
            // Needed until the plan has a size, to finish measuring, and once
            // a measured length is in it, as it can't be left blank. A blank
            // plan's disabled field is left unmarked.
            required={measuring || !doc.scale || !!reference || undefined}
            inputMode="numeric"
            disabled={!line}
            autoFocus={measuring && !!drawn}
            value={mm ?? (measuring ? "" : known)}
            onChange={(e) => onMm(e.target.value.replace(/[^\d.]/g, ""))}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") onApply();
            }}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {measuring ? (
            <Button variant="ghost" onClick={() => onMeasure(false)}>
              <X /> Cancel
            </Button>
          ) : (
            <Button
              variant={doc.scale ? "outline" : "default"}
              disabled={!canMeasure}
              onClick={() => onMeasure(true)}
            >
              <RulerIcon />
              {reference
                ? "Measure a different wall"
                : "Measure a wall you know"}
            </Button>
          )}
          {onStandard && !measuring && (
            <Button variant="ghost" onClick={onStandard}>
              Use the template&apos;s size
            </Button>
          )}
        </div>
        {!canMeasure && (
          <p className="text-sm text-muted-foreground">
            Draw a wall first to measure it.
          </p>
        )}
      </div>
      <HintField
        key={doc.ceilingHeightM ?? "none"}
        id="ceiling"
        label="Ceiling height (m)"
        placeholder="e.g. 2.6"
        hint="2.6 m is the standard HDB ceiling height."
        filled={
          standard && doc.ceilingHeightM === 2.6
            ? "Pre-filled (HDB standard). Change it if yours differs."
            : undefined
        }
        error={ceilingIssue}
        check={(text) => {
          const metres = Number(text);
          return text === ""
            ? "Add the ceiling height."
            : Number.isFinite(metres) && metres >= 1.8 && metres <= 6
              ? null
              : "Enter a height between 1.8 and 6 m.";
        }}
        required
        type="number"
        inputMode="decimal"
        min="0"
        step="0.1"
        defaultValue={doc.ceilingHeightM ?? ""}
        onBlur={(e) => {
          const text = e.target.value.trim();
          const typed = text === "" ? null : Number(text);
          if (typed !== null && !(Number.isFinite(typed) && typed > 0)) return;
          // One decimal place, like 2.6.
          const metres = typed === null ? null : Math.round(typed * 10) / 10;
          if (metres !== doc.ceilingHeightM)
            dispatch({ type: "set-height", metres });
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
    </Section>
  );
}
