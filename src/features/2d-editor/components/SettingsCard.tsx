"use client";

import type { Dispatch } from "react";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/lib/ui/field";
import { Input } from "@/lib/ui/input";
import { Slider } from "@/lib/ui/slider";
import type { Action } from "../state";
import type { Doc, Settings } from "../types";
import { Section } from "./Section";

const first = (v: number | readonly number[]) =>
  typeof v === "number" ? v : v[0];

/**
 * The ceiling height, in metres. Saved when the field loses focus or on
 * Enter; left empty, it's cleared.
 */
export function CeilingField({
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
 * Settings for the plan as a whole: how strongly the floor plan image
 * shows. Showing lengths and the image are
 * switches along the top of the canvas instead; the ceiling height is on
 * Scale & height.
 */
export function SettingsCard({
  doc,
  settings,
  dispatch,
}: {
  doc: Doc;
  settings: Settings;
  dispatch: Dispatch<Action>;
}) {
  if (!doc.underlay) return null;

  return (
    <Section title="Plan settings">
      <FieldGroup className="gap-5">
        {doc.underlay && (
          <Field>
            <FieldLabel htmlFor="opacity">Floor plan image opacity</FieldLabel>
            <Slider
              id="opacity"
              min={0.05}
              max={1}
              step={0.05}
              value={[doc.underlay.opacity]}
              disabled={!settings.showUnderlay}
              onValueChange={(v) =>
                dispatch({
                  type: "set-underlay-opacity",
                  opacity: first(v),
                })
              }
            />
          </Field>
        )}
      </FieldGroup>
    </Section>
  );
}
