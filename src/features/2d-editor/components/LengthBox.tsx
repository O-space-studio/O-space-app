"use client";

import { useState, type Ref } from "react";
import { Field, FieldDescription, FieldLabel } from "@/lib/ui/field";
import { Input } from "@/lib/ui/input";
import { PANEL_STEP_MM } from "../geometry";
import { STARTER_MAX_MM, STARTER_MIN_MM } from "../runPlan";
import { Section } from "./Section";

/**
 * Type an exact size for the wall being drawn: its length first, then its
 * thickness, where it can be chosen.
 */
export function LengthBox({
  onPlace,
  inputRef,
  step,
  thicknessSet,
}: {
  /** Returns why the size couldn't be used, or null. */
  onPlace: (lengthM: number) => string | null;
  inputRef?: Ref<HTMLInputElement>;
  step: "thickness" | "length";
  /** ö.Walls have a set thickness: only their length can be typed. */
  thicknessSet: boolean;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const asking = step === "thickness" && !thicknessSet ? "thickness" : "length";

  const place = () => {
    // Typed in mm, like the plan's dimensions; placed in metres.
    const mm = Number(text);
    if (!text.trim() || !Number.isFinite(mm) || mm <= 0) {
      setError(
        asking === "thickness"
          ? "Enter a thickness in mm, like 150"
          : "Enter a length in mm, like 2400",
      );
      return;
    }
    const problem = onPlace(mm / 1000);
    setError(problem);
    if (!problem) setText("");
  };

  const description =
    asking === "thickness"
      ? "Move out to the side the wall goes and click, or type its thickness."
      : step === "thickness"
        ? "Move to the side the wall goes and click. Esc stops."
        : "Click where it ends, or type its length. Esc stops.";
  const hint =
    asking === "thickness"
      ? "Out from the line, toward the cursor. Press Enter to place."
      : thicknessSet
        ? `From the point you started, toward the cursor. Rounds to whole ${PANEL_STEP_MM} mm panels, plus a starter that stretches ${STARTER_MIN_MM}–${STARTER_MAX_MM} mm where it meets a building wall. Press Enter to set it.`
        : "From the point you started, toward the cursor. Press Enter to set it.";

  // An ö.Wall's thickness is set: only its side is left, picked by a click.
  if (step === "thickness" && thicknessSet) {
    return <Section title="Drawing a wall" description={description} />;
  }

  return (
    <Section title="Drawing a wall" description={description}>
      <Field>
        <FieldLabel htmlFor="wall-length" required={false}>
          {asking === "thickness" ? "Wall thickness (mm)" : "Wall length (mm)"}
        </FieldLabel>
        <Input
          ref={inputRef}
          id="wall-length"
          type="number"
          inputMode="decimal"
          min="0"
          step={asking === "thickness" ? 10 : PANEL_STEP_MM}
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
          {error ?? hint}
        </FieldDescription>
      </Field>
    </Section>
  );
}
