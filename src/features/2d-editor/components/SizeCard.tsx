"use client";

import type { Dispatch } from "react";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/lib/ui/field";
import { Input } from "@/lib/ui/input";
import { computeFaces, describeLine, lineThrough } from "../faces";
import { SCALE_SOURCES } from "../scale";
import type { Action } from "../state";
import type { Doc, Ruler } from "../types";
import { Section } from "./Section";

/**
 * The ceiling height, in metres. Saved when the field loses focus or on
 * Enter; left empty, it's cleared.
 */
function CeilingField({
  doc,
  dispatch,
  issue,
  hint = "Needed for the 3D view and the style quiz.",
}: {
  doc: Doc;
  dispatch: Dispatch<Action>;
  /** The ceiling height is still to add, and Next was pressed. */
  issue?: string | null;
  /** What's said under the field. */
  hint?: string;
}) {
  return (
    <Field data-invalid={!!issue || undefined}>
      <FieldLabel htmlFor="ceiling">Ceiling height (m)</FieldLabel>
      <Input
        key={doc.ceilingHeightM ?? "none"}
        id="ceiling"
        aria-invalid={!!issue || undefined}
        type="number"
        inputMode="decimal"
        min="0"
        step="0.05"
        placeholder="e.g. 2.6"
        defaultValue={doc.ceilingHeightM ?? ""}
        onBlur={(e) => {
          const text = e.target.value.trim();
          const metres = text === "" ? null : Number(text);
          if (metres !== null && !(Number.isFinite(metres) && metres > 0))
            return;
          if (metres !== doc.ceilingHeightM)
            dispatch({ type: "set-height", metres });
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      {issue ? (
        <FieldError>{issue}</FieldError>
      ) : (
        <FieldDescription>{hint}</FieldDescription>
      )}
    </Field>
  );
}

/**
 * The Scale & height part of the editor: the real length of a wall drawn on
 * the plan, which sets the scale, and the ceiling height. A blank plan is
 * drawn in real sizes, so it only asks for the ceiling height.
 */
export function SizeCard({
  doc,
  dispatch,
  measuring,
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
  /** Whether the plan has something to measure (an image or walls read from one). */
  measuring: boolean;
  /** The line drawn on the plan, once both ends are clicked. */
  ruler: Ruler | null;
  /** Its real length as typed, in mm. */
  mm: string;
  onMm: (mm: string) => void;
  /** Set the scale from the line and its length (Enter in the field). */
  onApply: () => void;
  scaleIssue?: string | null;
  ceilingIssue?: string | null;
  /** A template: its sizes are the HDB standard, filled in. */
  standard?: boolean;
}) {
  const drawn = ruler?.b ? ruler : null;
  const known = doc.scale?.reference
    ? String(Math.round(doc.scale.reference.lengthM * 1000))
    : "";
  const about = drawn
    ? `${describeLine(lineThrough(doc, computeFaces(doc), drawn.a, drawn.b!))}.`
    : doc.scale
      ? `Scale set ${SCALE_SOURCES[doc.scale.source]}. Click two points on the plan to measure again.`
      : "Click both ends of a wall you know on the plan.";
  return (
    <Section
      title="Scale & ceiling height"
      description={
        standard
          ? "This template is to scale. Check the ceiling height matches your flat."
          : "Real sizes for the 3D view and your price."
      }
      className="rounded-lg bg-muted p-4"
    >
      {measuring && (
        <Field data-invalid={!!scaleIssue || undefined}>
          <FieldLabel htmlFor="scale-length">
            Length of a wall you know (mm)
          </FieldLabel>
          <Input
            // A fresh field for each line drawn, so it takes the focus.
            key={drawn ? `${drawn.a.x},${drawn.a.y},${drawn.b!.x}` : "none"}
            id="scale-length"
            inputMode="numeric"
            placeholder="e.g. 3200"
            disabled={!drawn}
            autoFocus={!!drawn}
            value={drawn ? mm : known}
            aria-invalid={!!scaleIssue || undefined}
            onChange={(e) => onMm(e.target.value.replace(/[^\d.]/g, ""))}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") onApply();
            }}
          />
          {scaleIssue ? (
            <FieldError>{scaleIssue}</FieldError>
          ) : (
            <FieldDescription>{about}</FieldDescription>
          )}
        </Field>
      )}
      <CeilingField
        doc={doc}
        dispatch={dispatch}
        issue={ceilingIssue}
        hint={
          standard
            ? "Standard for HDB flats. Change it if yours differs."
            : undefined
        }
      />
    </Section>
  );
}
