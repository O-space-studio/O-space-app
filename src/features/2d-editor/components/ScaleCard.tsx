"use client";

import { Check, TriangleAlert } from "lucide-react";
import { useState, type Dispatch } from "react";
import { cn } from "cn";
import { Badge } from "@/lib/ui/badge";
import { Button } from "@/lib/ui/button";
import { Input } from "@/lib/ui/input";
import { ISSUE_RING } from "@/lib/ui/step-nav";
import { computeFaces, describeLine, lineThrough } from "../faces";
import { formatMm } from "../geometry";
import { SCALE_SOURCES, measureScale } from "../scale";
import type { Action } from "../state";
import { CONFIDENCE_MEDIUM, type Doc, type Ruler } from "../types";
import { Section } from "./Section";

function Step({
  n,
  state,
  children,
}: {
  n: number;
  state: "done" | "now" | "todo";
  children: string;
}) {
  return (
    <li className="flex items-start gap-3">
      <span
        className={cn(
          "flex size-6 shrink-0 items-center justify-center rounded-full text-xs",
          state === "done" && "bg-ring text-background",
          state === "now" && "bg-primary text-primary-foreground",
          state === "todo" && "border text-muted-foreground",
        )}
      >
        {state === "done" ? <Check className="size-3.5" strokeWidth={3} /> : n}
      </span>
      <span
        className={cn(
          "text-sm leading-6",
          state === "todo" && "text-muted-foreground",
        )}
      >
        {children}
      </span>
    </li>
  );
}

/** Setting the scale: pick two points a known distance apart, then type it. */
export function ScaleCard({
  doc,
  ruler,
  dispatch,
  onDone,
  onCancel,
}: {
  doc: Doc;
  ruler: Ruler | null;
  dispatch: Dispatch<Action>;
  /** The scale is set. */
  onDone: () => void;
  /** Stop without setting it. Without this there's no Cancel: the scale is needed first. */
  onCancel?: () => void;
}) {
  // Typed in mm, like the plan's dimensions.
  const [mm, setMm] = useState("");
  const [error, setError] = useState<string | null>(null);

  const apply = () => {
    if (!ruler?.b) return;
    const result = measureScale(doc, ruler, mm);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    dispatch({ type: "set-scale", scale: result.scale });
    setMm("");
    onDone();
  };

  return (
    <Section
      // Scrolled to from the editor's journey nav ("Set scale").
      id="scale-card"
      className="scroll-mt-3"
      title="Set the scale"
      description={
        doc.scale
          ? "Tell us the real length of one thing on the plan and we'll resize everything to match."
          : "We couldn't read the scale on your plan. Tell us the real length of one wall and we'll size everything else."
      }
    >
      <ol className="flex flex-col gap-4">
        <Step n={1} state={ruler ? "done" : "now"}>
          Click one end of a wall you know the length of
        </Step>
        <Step n={2} state={ruler?.b ? "done" : ruler ? "now" : "todo"}>
          Click its other end
        </Step>
        <Step n={3} state={ruler?.b ? "now" : "todo"}>
          Type its real length
        </Step>
      </ol>
      {ruler?.b && (
        <div className="flex flex-col gap-2">
          <label htmlFor="real-length" className="text-sm">
            Real length between the points
          </label>
          <div className="relative">
            <Input
              id="real-length"
              inputMode="numeric"
              placeholder="e.g. 3200"
              autoFocus
              value={mm}
              aria-invalid={!!error}
              className="h-10 pr-10"
              onChange={(e) => {
                setMm(e.target.value.replace(/[^\d.]/g, ""));
                setError(null);
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") apply();
              }}
            />
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">
              mm
            </span>
          </div>
          <p
            role={error ? "alert" : undefined}
            className={cn(
              "text-xs",
              error ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {error ??
              `${describeLine(lineThrough(doc, computeFaces(doc), ruler.a, ruler.b))}.`}
          </p>
        </div>
      )}
      <div className="flex gap-2">
        <Button
          className="h-10 flex-1"
          disabled={!ruler?.b || mm === ""}
          onClick={apply}
        >
          Set scale
        </Button>
        {onCancel && (
          <Button variant="ghost" className="h-10" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Points snap to the corners and faces of walls. Tip: pick the longest
        straight wall and check the dimension lines on your plan.
      </p>
    </Section>
  );
}

/** Whether the plan has a scale, for the foot of the inspector. */
export function ScaleStatus({
  doc,
  onSetScale,
  issue,
}: {
  doc: Doc;
  onSetScale: () => void;
  /** The scale is still to set, and Next was pressed. */
  issue?: string | null;
}) {
  const { scale } = doc;
  if (!scale) {
    return (
      <div
        id="scale-status"
        tabIndex={-1}
        role="alert"
        className={cn(
          "flex gap-3 rounded-lg border border-destructive/35 bg-destructive/5 p-4 outline-none",
          issue && ISSUE_RING,
        )}
      >
        <TriangleAlert className="size-5 shrink-0 text-destructive" />
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-destructive">Scale not set</p>
          <p className="text-xs text-muted-foreground">
            You can keep editing, but you&apos;ll need it before the style quiz.
          </p>
          <Button variant="secondary" onClick={onSetScale}>
            Set scale
          </Button>
        </div>
      </div>
    );
  }
  const verify =
    doc.scaleConfidence !== undefined &&
    doc.scaleConfidence < CONFIDENCE_MEDIUM;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <Check className="size-3.5 text-ring" strokeWidth={3} />
          Scale set {SCALE_SOURCES[scale.source]}
          {verify && <Badge variant="destructive">please check</Badge>}
        </span>
        <Button
          variant="link"
          size="xs"
          className="h-auto px-0 text-xs"
          onClick={onSetScale}
        >
          Change
        </Button>
      </div>
      {scale.reference && (
        <p className="text-xs text-muted-foreground">
          From {formatMm(scale.reference.lengthM)}:{" "}
          {describeLine(scale.reference).toLowerCase()}.
        </p>
      )}
    </div>
  );
}
