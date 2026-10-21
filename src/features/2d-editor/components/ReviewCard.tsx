import { Check, ScanSearch, TriangleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/lib/ui/alert";
import { Button } from "@/lib/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/lib/ui/card";
import { CONFIDENCE_MEDIUM, type Doc, type Selection } from "../types";

/** Walls and openings the reader wasn't sure about, least certain first. */
export function uncertainItems(doc: Doc) {
  return [
    ...doc.walls.map((w) => ({
      kind: "wall" as const,
      id: w.id,
      c: w.confidence,
    })),
    ...doc.openings.map((o) => ({
      kind: "opening" as const,
      id: o.id,
      c: o.confidence,
    })),
  ]
    .filter(
      (i): i is typeof i & { c: number } =>
        i.c !== undefined && i.c < CONFIDENCE_MEDIUM,
    )
    .sort((a, b) => a.c - b.c);
}

export function ReviewCard({
  doc,
  warnings,
  selection,
  onSelect,
  onConfirm,
}: {
  doc: Doc;
  warnings: string[];
  selection: Selection;
  onSelect: (s: Selection) => void;
  onConfirm: () => void;
}) {
  const uncertain = uncertainItems(doc);
  const current = uncertain.findIndex(
    (i) => selection && i.kind === selection.kind && i.id === selection.id,
  );
  const next = uncertain.length
    ? uncertain[(current + 1) % uncertain.length]
    : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Review the detected floor plan</CardTitle>
        <CardDescription>
          Compare the walls with the original plan underneath. Fix anything
          wrong, then confirm. Once confirmed, imported walls and openings are
          frozen.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <p className="text-sm">
          {doc.walls.length} walls, {doc.openings.length} openings
          {uncertain.length > 0
            ? `, ${uncertain.length} flagged as uncertain.`
            : ", none flagged."}
        </p>
        {uncertain.length > 0 && (
          <p className="text-xs text-muted-foreground">
            Red = low confidence, light red = medium.
          </p>
        )}
        {!doc.scale && (
          <Alert>
            <TriangleAlert />
            <AlertTitle>No scale found</AlertTitle>
            <AlertDescription>
              You can still confirm, but measuring stays off until you set it.
            </AlertDescription>
          </Alert>
        )}
        {warnings.map((w) => (
          <Alert key={w}>
            <TriangleAlert />
            <AlertDescription>{w}</AlertDescription>
          </Alert>
        ))}
      </CardContent>
      <CardFooter className="flex-wrap">
        <Button
          variant="outline"
          size="sm"
          disabled={!next}
          onClick={() => next && onSelect({ kind: next.kind, id: next.id })}
        >
          <ScanSearch />
          Next uncertain item
        </Button>
        <Button size="sm" onClick={onConfirm}>
          <Check />
          Confirm floor plan
        </Button>
      </CardFooter>
    </Card>
  );
}
