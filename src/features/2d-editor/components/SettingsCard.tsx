"use client";

import type { Dispatch } from "react";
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
import { toMetres } from "../geometry";
import type { Action } from "../state";
import type { Doc, Settings } from "../types";

const first = (v: number | readonly number[]) =>
  typeof v === "number" ? v : v[0];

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
  const thickness = scale
    ? `${Math.round(toMetres(scale, settings.thickness) * 1000)} mm`
    : `${settings.thickness} units`;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Settings</CardTitle>
      </CardHeader>
      <CardContent>
        <FieldGroup className="gap-4">
          <Setting
            id="ortho"
            label="Right angles"
            hint="Walls snap to horizontal or vertical"
          >
            <Switch
              id="ortho"
              checked={settings.ortho}
              onCheckedChange={(ortho) => onSettings({ ortho })}
            />
          </Setting>

          <Setting
            id="dims"
            label="Show lengths"
            hint={scale ? "Label every wall" : "Needs the scale"}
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

          <Field>
            <div className="flex items-center justify-between">
              <FieldLabel htmlFor="thickness">New wall thickness</FieldLabel>
              <FieldDescription>{thickness}</FieldDescription>
            </div>
            <Slider
              id="thickness"
              min={2}
              max={30}
              step={1}
              value={[settings.thickness]}
              onValueChange={(v) => onSettings({ thickness: first(v) })}
            />
          </Field>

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
