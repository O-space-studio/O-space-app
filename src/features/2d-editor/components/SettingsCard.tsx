"use client";

import type { Dispatch } from "react";
import type { Scale } from "@/lib/schema";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/lib/ui/field";
import { Input } from "@/lib/ui/input";
import { Slider } from "@/lib/ui/slider";
import { fromMetres, toMetres } from "../geometry";
import type { Action } from "../state";
import type { Doc, Settings } from "../types";
import { Section } from "./Section";

const first = (v: number | readonly number[]) =>
  typeof v === "number" ? v : v[0];

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

/**
 * Thickness for new walls, in whole millimetres once the scale is known (in
 * drawing units before that). Drag the slider or type the number.
 */
function ThicknessField({
  scale,
  thickness,
  onChange,
}: {
  scale: Scale | null;
  /** Drawing units, as stored. */
  thickness: number;
  onChange: (units: number) => void;
}) {
  // Slider range; a typed value may go further, within `typed`.
  const range = scale ? { min: 50, max: 400 } : { min: 2, max: 30 };
  const typed = scale ? { min: 10, max: 1000 } : { min: 1, max: 100 };
  const shown = scale
    ? Math.round(toMetres(scale, thickness) * 1000)
    : Math.round(thickness);
  const toUnits = (v: number) => (scale ? fromMetres(scale, v / 1000) : v);
  const unit = scale ? "mm" : "units";

  return (
    <Field>
      <div className="flex items-center justify-between gap-3">
        <FieldLabel htmlFor="thickness">New wall thickness</FieldLabel>
        <div className="flex items-center gap-1.5">
          <Input
            // remounts when the value changes elsewhere (the slider)
            key={shown}
            id="thickness"
            type="number"
            inputMode="numeric"
            step="1"
            min={typed.min}
            max={typed.max}
            defaultValue={shown}
            className="h-7 w-20 text-right"
            onBlur={(e) => {
              const v = Math.round(Number(e.target.value));
              if (!Number.isFinite(v) || v <= 0) {
                e.target.value = String(shown);
                return;
              }
              const next = clamp(v, typed.min, typed.max);
              e.target.value = String(next);
              if (next !== shown) onChange(toUnits(next));
            }}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
          <span className="w-8 text-xs text-muted-foreground">{unit}</span>
        </div>
      </div>
      <Slider
        aria-label="New wall thickness"
        min={range.min}
        max={range.max}
        step={1}
        value={[clamp(shown, range.min, range.max)]}
        onValueChange={(v) => onChange(toUnits(first(v)))}
      />
    </Field>
  );
}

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
 * Settings for the plan as a whole: the thickness of new walls and how
 * strongly the floor plan image shows. Showing lengths and the image are
 * switches along the top of the canvas instead; the ceiling height is on
 * Scale & height.
 */
export function SettingsCard({
  doc,
  settings,
  onSettings,
  dispatch,
  thickness = true,
}: {
  doc: Doc;
  settings: Settings;
  onSettings: (change: Partial<Settings>) => void;
  dispatch: Dispatch<Action>;
  /** The thickness of new walls, only wanted while drawing them. */
  thickness?: boolean;
}) {
  const { scale } = doc;
  if (!thickness && !doc.underlay) return null;

  return (
    <Section title="Plan settings">
      <FieldGroup className="gap-5">
        {thickness && (
          <ThicknessField
            scale={scale}
            thickness={settings.thickness}
            onChange={(value) => onSettings({ thickness: value })}
          />
        )}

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
