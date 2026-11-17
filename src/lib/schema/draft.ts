import { z } from "zod";
import {
  Layout,
  Node,
  Opening,
  PlanLabel,
  Scale,
  Underlay,
  Wall,
} from "./layout";

/**
 * What a floorplan reader (OpenCV, vector, AI…) emits for the editor's review
 * step. Same geometry as `Layout`, in the same drawing units, plus confidence
 * scores. Confidence is dropped when the user confirms the draft.
 */

const Confidence = z.number().min(0).max(1);

export const ReaderKind = z.enum(["opencv", "vector", "ai", "manual"]);

export const DraftWall = Wall.omit({ origin: true }).extend({
  confidence: Confidence,
});

export const DraftOpening = Opening.omit({
  origin: true,
  finish: true,
  open: true,
}).extend({
  confidence: Confidence,
});

export const DraftScale = Scale.extend({ confidence: Confidence });

export const FloorplanDraft = z.object({
  version: z.literal(1),
  reader: ReaderKind,
  scale: DraftScale.nullable(), // null: the user types it in at the side of the editor
  nodes: z.array(Node),
  walls: z.array(DraftWall),
  openings: z.array(DraftOpening),
  underlay: Underlay.optional(),
  labels: z.array(PlanLabel).default([]), // room names the reader found
  warnings: z.array(z.string()).default([]),
});

export type DraftWall = z.infer<typeof DraftWall>;
export type DraftOpening = z.infer<typeof DraftOpening>;
export type DraftScale = z.infer<typeof DraftScale>;
export type FloorplanDraft = z.infer<typeof FloorplanDraft>;

/**
 * The "Confirm" step: strips confidence and marks everything imported, which
 * the editor treats as frozen. Pass the draft as the user left it after review.
 * Throws if the result is not a valid `Layout` (e.g. a wall points at a node the
 * user deleted).
 */
export function confirmDraft(draft: FloorplanDraft): Layout {
  return Layout.parse({
    version: 3,
    scale: draft.scale && {
      metresPerUnit: draft.scale.metresPerUnit,
      source: draft.scale.source,
    },
    ceilingHeightM: null,
    nodes: draft.nodes,
    // Wall/Opening are plain z.object, so parse() strips the draft-only
    // `confidence` key.
    walls: draft.walls.map((w) => ({ ...w, origin: "imported" })),
    openings: draft.openings.map((o) => ({ ...o, origin: "imported" })),
    underlay: draft.underlay,
    labels: draft.labels,
  });
}
