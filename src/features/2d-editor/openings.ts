import { openness } from "./airflow";
import type { Doc } from "./types";

/** Which of the doors and windows choices the plan matches. */
export type OpeningsMode = "auto" | "open" | "closed" | "custom";

export function openingsMode(doc: Doc): OpeningsMode {
  // Nothing set by hand: the default, closed only in aircon rooms.
  if (doc.openings.every((o) => o.open === undefined)) return "auto";
  const now = [...openness(doc).values()];
  if (now.every((v) => v === 1)) return "open";
  return now.every((v) => v === 0) ? "closed" : "custom";
}
