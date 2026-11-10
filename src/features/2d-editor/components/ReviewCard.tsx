import { Check, ScanSearch, TriangleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/lib/ui/alert";
import { Button } from "@/lib/ui/button";
import { CONFIDENCE_MEDIUM, type Doc, type Selection } from "../types";
import { Section } from "./Section";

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
    <Section
      title="Check the detected plan"
      description="Compare the walls with your plan underneath. Fix anything that's off, then confirm. After that, structural walls stay where they are."
      className="rounded-lg bg-muted p-4"
    >
      <div className="flex flex-col gap-2">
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
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={!next}
          onClick={() => next && onSelect({ kind: next.kind, id: next.id })}
        >
          <ScanSearch />
          Next uncertain item
        </Button>
        <Button onClick={onConfirm}>
          <Check />
          Confirm floor plan
        </Button>
      </div>
    </Section>
  );
}
