"use client";

import { Scaling } from "lucide-react";
import { useState, type Dispatch } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/lib/ui/alert";
import { Badge } from "@/lib/ui/badge";
import { Button } from "@/lib/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import { Field, FieldLabel } from "@/lib/ui/field";
import { Input } from "@/lib/ui/input";
import { computeFaces, describeLine, lineThrough } from "../faces";
import { dist, formatMetres } from "../geometry";
import type { Action } from "../state";
import { CONFIDENCE_MEDIUM, type Doc, type Ruler, type Tool } from "../types";

const SOURCES = {
  "printed-area": "printed area",
  "printed-dimension": "printed dimension",
  "door-width": "assumed door width",
  "vector-units": "vector file",
  user: "set by you",
} as const;

export function ScaleCard({
  doc,
  tool,
  ruler,
  dispatch,
  onTool,
  onRuler,
}: {
  doc: Doc;
  tool: Tool;
  ruler: Ruler | null;
  dispatch: Dispatch<Action>;
  onTool: (tool: Tool) => void;
  onRuler: (ruler: Ruler | null) => void;
}) {
  // Typed in mm, like the plan's dimensions.
  const [mm, setMm] = useState("");
  const { scale } = doc;
  const calibrating = tool === "calibrate";
  const measured = ruler?.b ? dist(ruler.a, ruler.b) : null;
  const value = Number(mm) / 1000;
  const valid =
    measured !== null && measured > 0 && Number.isFinite(value) && value > 0;

  const apply = () => {
    if (!valid || !ruler?.b) return;
    const line = lineThrough(doc, computeFaces(doc), ruler.a, ruler.b);
    dispatch({
      type: "set-scale",
      scale: {
        metresPerUnit: value / measured,
        source: "user",
        reference: {
          a: ruler.a,
          b: ruler.b,
          lengthM: value,
          ...(line ? { along: line.along } : {}),
        },
      },
    });
    setMm("");
    onRuler(null);
    onTool("select");
  };

  return (
    <Card id="scale-card" className="scroll-mt-3">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Scale
          {scale ? (
            <Badge variant="secondary">{SOURCES[scale.source]}</Badge>
          ) : (
            <Badge variant="destructive">not set</Badge>
          )}
          {scale &&
            doc.scaleConfidence !== undefined &&
            doc.scaleConfidence < CONFIDENCE_MEDIUM && (
              <Badge variant="destructive">please verify</Badge>
            )}
        </CardTitle>
        <CardDescription>
          {scale
            ? `1 unit = ${(scale.metresPerUnit * 1000).toFixed(1)} mm`
            : "Measuring is switched off until the scale is set."}
          {scale?.reference && (
            <>
              <br />
              Set from {formatMetres(scale.reference.lengthM)}:{" "}
              {describeLine(scale.reference).toLowerCase()}.
            </>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {!scale && !calibrating && (
          <Alert>
            <Scaling />
            <AlertTitle>Tell us one real length</AlertTitle>
            <AlertDescription>
              Pick two points on something you know the size of, like a door or
              a wall, then type its real length.
            </AlertDescription>
          </Alert>
        )}

        {calibrating ? (
          <div className="flex flex-col gap-2">
            {!ruler && (
              <p className="text-sm">Click the first point on the canvas.</p>
            )}
            {ruler && !ruler.b && (
              <p className="text-sm">Now click the second point.</p>
            )}
            {!ruler && (
              <p className="text-xs text-muted-foreground">
                Points snap to the corners and faces of walls. The highlighted
                face is the one you are measuring along.
              </p>
            )}
            {ruler?.b && (
              <p className="text-xs text-muted-foreground">
                {describeLine(
                  lineThrough(doc, computeFaces(doc), ruler.a, ruler.b),
                )}
                .
              </p>
            )}
            {measured !== null && (
              <Field>
                <FieldLabel htmlFor="real-length">
                  Real length between the points (mm)
                </FieldLabel>
                <div className="flex gap-2">
                  <Input
                    id="real-length"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="1"
                    autoFocus
                    value={mm}
                    onChange={(e) => setMm(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && apply()}
                  />
                  <Button onClick={apply} disabled={!valid}>
                    Apply
                  </Button>
                </div>
              </Field>
            )}
            <Button variant="ghost" size="sm" onClick={() => onTool("select")}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button
            variant={scale ? "outline" : "default"}
            size="sm"
            onClick={() => onTool("calibrate")}
          >
            <Scaling />
            {scale ? "Set scale again" : "Set scale"}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
