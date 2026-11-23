import type { Doc } from "../types";
import { Section } from "./Section";

/**
 * The Your layout part of the editor: what to do there, then how many
 * partitions are drawn. The tools are in the toolbar on the canvas.
 */
export function LayoutCard({ doc }: { doc: Doc }) {
  const drawn = doc.walls.filter((w) => w.origin === "user").length;
  return (
    <Section
      title="Draw your layout"
      description={
        drawn === 0
          ? "Draw partition walls, doors and windows with the tools on the plan. The flat's own walls stay locked."
          : `${drawn} partition ${drawn === 1 ? "wall" : "walls"} drawn.`
      }
      className="rounded-lg bg-muted p-4"
    />
  );
}
