import type { Doc } from "../types";
import { Section } from "./Section";

/**
 * The Your new walls part of the editor: what to do there, then how many
 * partitions are drawn. The tools are in the toolbar on the canvas.
 */
export function LayoutCard({ doc }: { doc: Doc }) {
  const drawn = doc.walls.filter((w) => w.origin === "user").length;
  return (
    <Section
      title="Your new walls"
      description={
        drawn === 0
          ? "Draw the walls, doors and windows you want to add."
          : `${drawn} partition ${drawn === 1 ? "wall" : "walls"} drawn.`
      }
      step
    />
  );
}
