"use client";

import { useState, type Ref } from "react";
import { Card, CardContent } from "@/lib/ui/card";
import { Field, FieldDescription, FieldLabel } from "@/lib/ui/field";
import { Input } from "@/lib/ui/input";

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
    const metres = Number(text);
    if (!text.trim() || !Number.isFinite(metres) || metres <= 0) {
      setError("Enter a length in metres, like 2.4");
      return;
    }
    const problem = onPlace(metres);
    setError(problem);
    if (!problem) setText("");
  };

  return (
    <Card className="w-64 gap-2 py-3 shadow-sm">
      <CardContent>
        <Field>
          <FieldLabel htmlFor="wall-length">Wall length (m)</FieldLabel>
          <Input
            ref={inputRef}
            id="wall-length"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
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
              "Measured from the wall surface it starts on, in the direction you are pointing. Press Enter to place."}
          </FieldDescription>
        </Field>
      </CardContent>
    </Card>
  );
}
