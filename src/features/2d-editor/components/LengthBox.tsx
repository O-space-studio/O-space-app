"use client";

import { useState, type Ref } from "react";
import { Field, FieldDescription, FieldLabel } from "@/lib/ui/field";
import { Input } from "@/lib/ui/input";
import { PANEL_STEP_MM } from "../geometry";
import { Section } from "./Section";

/** Type an exact length for the wall being drawn. */
export function LengthBox({
  onPlace,
  inputRef,
}: {
  /** Returns why the wall couldn't be placed, or null. */
  onPlace: (lengthM: number) => string | null;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const place = () => {
    // Typed in mm, like the plan's dimensions; placed in metres.
    const mm = Number(text);
    if (!text.trim() || !Number.isFinite(mm) || mm <= 0) {
      setError("Enter a length in mm, like 2400");
      return;
    }
    const problem = onPlace(mm / 1000);
    setError(problem);
    if (!problem) setText("");
  };

  return (
    <Section
      title="Drawing a wall"
      description="Click where it ends, or type its length. Ending on a wall finishes; Esc stops."
    >
      <Field>
        <FieldLabel htmlFor="wall-length" required={false}>
          Wall length (mm)
        </FieldLabel>
        <Input
          ref={inputRef}
          id="wall-length"
          type="number"
          inputMode="decimal"
          min="0"
          step={PANEL_STEP_MM}
          value={text}
          aria-invalid={!!error}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") place();
            if (e.key === "Escape") e.currentTarget.blur();
          }}
        />
        <FieldDescription className={error ? "text-destructive" : undefined}>
          {error ??
            `Measured from where the wall starts (or the face of a building wall it starts on), in the direction you are pointing. Rounds to ${PANEL_STEP_MM} mm panels. Press Enter to place.`}
        </FieldDescription>
      </Field>
    </Section>
  );
}
