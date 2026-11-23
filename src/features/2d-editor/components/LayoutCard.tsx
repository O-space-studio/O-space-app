import { PenLine } from "lucide-react";
import { Button } from "@/lib/ui/button";
import type { Doc } from "../types";
import { Section } from "./Section";

/**
 * The Your layout part of the editor: what to do there, and a way to start.
 * Once a partition is drawn, a short line on where Next goes instead.
 */
export function LayoutCard({
  doc,
  onDrawWall,
}: {
  doc: Doc;
  onDrawWall: () => void;
}) {
  const drawn = doc.walls.filter((w) => w.origin === "user").length;
  return (
    <Section
      title="Draw your layout"
      description={
        drawn === 0
          ? "Add partition walls, doors and sockets on top of your flat. Its own walls stay locked."
          : `${drawn} partition ${drawn === 1 ? "wall" : "walls"} drawn. When you're done, Next takes you to Check & improve.`
      }
      className="rounded-lg bg-muted p-4"
    >
      {drawn === 0 && (
        <Button className="self-start" onClick={onDrawWall}>
          <PenLine /> Draw a partition wall
        </Button>
      )}
    </Section>
  );
}
