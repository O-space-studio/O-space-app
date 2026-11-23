import { ScanSearch, TriangleAlert } from "lucide-react";
import { Alert, AlertDescription } from "@/lib/ui/alert";
import { Button } from "@/lib/ui/button";
import { ISSUE_RING, IssueNote } from "@/lib/ui/step-nav";
import { cn } from "@/lib/utils";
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
  issue,
  template = false,
}: {
  doc: Doc;
  warnings: string[];
  selection: Selection;
  onSelect: (s: Selection) => void;
  /** What to fix before the plan can be confirmed, once Next was pressed. */
  issue?: string | null;
  /** The walls are a template's, not read from an image. */
  template?: boolean;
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
      id="review-card"
      title="Check the detected plan"
      description={
        template
          ? "These are the template's walls. Move any that differ in your flat, then confirm."
          : "Compare the walls with your plan underneath and fix anything that's off. Once confirmed, the flat's own walls are locked."
      }
      className={cn("rounded-lg bg-muted p-4", issue && ISSUE_RING)}
    >
      {issue && <IssueNote>{issue}</IssueNote>}
      {warnings.map((w) => (
        <Alert key={w}>
          <TriangleAlert />
          <AlertDescription>{w}</AlertDescription>
        </Alert>
      ))}
      {/* Only the parts the reader wasn't sure of need pointing out. */}
      {next && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm">
            {uncertain.length} {uncertain.length === 1 ? "part" : "parts"} to
            look at, in red.
          </p>
          <Button
            variant="outline"
            onClick={() => onSelect({ kind: next.kind, id: next.id })}
          >
            <ScanSearch />
            Show {current < 0 ? "the first" : "the next"}
          </Button>
        </div>
      )}
    </Section>
  );
}
