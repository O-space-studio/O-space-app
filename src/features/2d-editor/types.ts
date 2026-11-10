import type { Vec } from "./geometry";
import type {
  FloorplanDraft,
  Node,
  Opening,
  Scale,
  Surface,
  Underlay,
  Wall,
} from "@/lib/schema";

/** A wall/opening as the editor sees it. `confidence` only exists while reviewing a draft. */
export type EditorWall = Wall & { confidence?: number };
export type EditorOpening = Opening & { confidence?: number };

/** The editable document: a `Layout` plus review-only fields. */
export interface Doc {
  scale: Scale | null;
  scaleConfidence?: number;
  ceilingHeightM: number | null;
  nodes: Node[];
  walls: EditorWall[];
  openings: EditorOpening[];
  /** Finishes. Only the 3D view shows and edits them. */
  surfaces: Surface[];
  underlay?: Underlay;
}

/**
 * empty:  nothing loaded yet
 * review: a reader's draft; everything is editable until the user confirms
 * edit:   the normal editor; imported walls and openings are frozen
 */
export type Phase = "empty" | "review" | "edit";

export type Tool =
  | "select"
  | "move"
  | "wall"
  | "node"
  | "door"
  | "window"
  | "measure"
  | "calibrate";

export type OpeningType = Opening["type"];
export type Origin = Wall["origin"];
export type Reader = FloorplanDraft["reader"];

/** A point to attach a wall to: an existing node, or a free point (maybe on a wall). */
export interface Anchor {
  x: number;
  y: number;
  nodeId?: string;
}

export type Selection = {
  kind: "wall" | "opening" | "node";
  id: string;
} | null;

export const emptyDoc: Doc = {
  scale: null,
  ceilingHeightM: null,
  nodes: [],
  walls: [],
  openings: [],
  surfaces: [],
};

/** Below LOW the item is flagged red, below MEDIUM it is flagged lighter. */
export const CONFIDENCE_LOW = 0.5;
export const CONFIDENCE_MEDIUM = 0.8;

export interface Settings {
  showDimensions: boolean;
  /** Thickness of newly drawn walls, in drawing units. */
  thickness: number;
  showUnderlay: boolean;
}

/** Two points picked on the canvas, for measuring or setting the scale. */
export interface Ruler {
  a: Vec;
  b: Vec | null;
}
