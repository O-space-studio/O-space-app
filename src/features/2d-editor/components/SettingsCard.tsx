"use client";

import type { Dispatch } from "react";
import type { Scale } from "@/lib/schema";
import { Card, CardContent, CardHeader, CardTitle } from "@/lib/ui/card";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/lib/ui/field";
import { Input } from "@/lib/ui/input";
import { Slider } from "@/lib/ui/slider";
import { Switch } from "@/lib/ui/switch";
import { fromMetres, toMetres } from "../geometry";
import type { Action } from "../state";
import type { Doc, Settings } from "../types";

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

function Setting({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        {hint && <FieldDescription>{hint}</FieldDescription>}
      </FieldContent>
      {children}
    </Field>
  );
}

export function SettingsCard({
  doc,
  settings,
  onSettings,
  dispatch,
}: {
  doc: Doc;
  settings: Settings;
  onSettings: (change: Partial<Settings>) => void;
  dispatch: Dispatch<Action>;
}) {
  const { scale } = doc;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Settings</CardTitle>
      </CardHeader>
      <CardContent>
        <FieldGroup className="gap-4">
          <Setting
            id="dims"
            label="Show lengths"
            hint={scale ? "Label every wall surface" : "Needs the scale"}
          >
            <Switch
              id="dims"
              checked={settings.showDimensions && !!scale}
              disabled={!scale}
              onCheckedChange={(showDimensions) =>
                onSettings({ showDimensions })
              }
            />
          </Setting>

          <ThicknessField
            scale={scale}
            thickness={settings.thickness}
            onChange={(thickness) => onSettings({ thickness })}
          />

          <Field>
            <FieldLabel htmlFor="ceiling">Ceiling height (m)</FieldLabel>
            <Input
              key={doc.ceilingHeightM ?? "none"}
              id="ceiling"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.05"
              placeholder="Used by the 3D view"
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
          </Field>

          {doc.underlay && (
            <>
              <Setting
                id="underlay"
                label="Original image"
                hint="Shown behind the walls"
              >
                <Switch
                  id="underlay"
                  checked={settings.showUnderlay}
                  onCheckedChange={(showUnderlay) =>
                    onSettings({ showUnderlay })
                  }
                />
              </Setting>
              <Field>
                <FieldLabel htmlFor="opacity">Image opacity</FieldLabel>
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
            </>
          )}
        </FieldGroup>
      </CardContent>
    </Card>
  );
}
