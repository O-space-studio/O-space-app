import type { Scale } from "@/lib/schema";
import { computeFaces, lineThrough } from "./faces";
import { dist } from "./geometry";
import type { Doc, Ruler } from "./types";

/** Where a scale came from, as said after "Scale set". */
export const SCALE_SOURCES = {
  "printed-area": "from the printed area",
  "printed-dimension": "from a printed dimension",
  "door-width": "from a standard door width",
  "vector-units": "from the vector file",
  user: "set by you",
} as const;

/** The shortest and longest real lengths that make sense for one wall, in mm. */
const MIN_MM = 300;
const MAX_MM = 30000;

/** What's wrong with a typed wall length, in mm, or null when it's fine. */
export function lengthProblem(mm: string) {
  const value = Number(mm);
  return mm !== "" &&
    Number.isFinite(value) &&
    value >= MIN_MM &&
    value <= MAX_MM
    ? null
    : `Enter a length between ${MIN_MM} and 30 000 mm.`;
}

/**
 * The scale from a line drawn on the plan and its real length typed in mm,
 * or why it can't be made.
 */
export function measureScale(
  doc: Doc,
  ruler: Ruler | null,
  mm: string,
): { scale: Scale } | { error: string } {
  const measured = ruler?.b ? dist(ruler.a, ruler.b) : 0;
  if (!ruler?.b || !measured) {
    return { error: "Click both ends of a wall you know on the plan." };
  }
  const problem = lengthProblem(mm);
  if (problem) return { error: problem };
  const value = Number(mm);
  const line = lineThrough(doc, computeFaces(doc), ruler.a, ruler.b);
  return {
    scale: {
      metresPerUnit: value / 1000 / measured,
      source: "user",
      reference: {
        a: ruler.a,
        b: ruler.b,
        lengthM: value / 1000,
        ...(line ? { along: line.along } : {}),
      },
    },
  };
}
