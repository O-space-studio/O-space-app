import type { SurfaceGeo } from "./faces";
import type { Vec } from "./geometry";
import type {
  Appliance,
  Floor,
  FloorplanDraft,
  Furniture,
  Light,
  Node,
  Opening,
  PlanLabel,
  RoomFloor,
  RoomPaint,
  Scale,
  Socket,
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
  /** Room names printed on the plan, as the reader found them. */
  labels?: PlanLabel[];
  /** How the 3D view dresses the room. Defaults when absent. */
  floor?: Floor;
  wallPaint?: string;
  /** Aircons and fans, for the airflow. */
  appliances?: Appliance[];
  /** Power track sockets. Placed in the 3D view only. */
  sockets?: Socket[];
  furniture?: Furniture[];
  /** Ceiling lights, for the 3D view's looks. */
  lights?: Light[];
  /** Floors that differ from `floor`, by room. */
  roomFloors?: RoomFloor[];
  /** Paint on the plan's own walls that differs from `wallPaint`, by room. */
  roomPaints?: RoomPaint[];
  /** Compass bearing of the top of the drawing, for the feng shui lens. */
  northDeg?: number;
}

/**
 * empty:  nothing loaded yet
 * review: a reader's draft; everything is editable until the user confirms
 * edit:   the normal editor; imported walls and openings are frozen
 */
export type Phase = "empty" | "review" | "edit";

export type Tool =
  "select" | "wall" | "node" | "door" | "window" | "measure" | "calibrate";

export type OpeningType = Opening["type"];
export type Origin = Wall["origin"];
export type Reader = FloorplanDraft["reader"];

/**
 * How a wall being drawn is thick: along `axis`, to the `sign` side of where
 * it starts, by `thickness` drawing units. Chosen before its length.
 */
export interface WallSide {
  axis: "x" | "y";
  sign: 1 | -1;
  thickness: number;
}

/** A point to attach a wall to: an existing node, or a free point (maybe on a wall). */
export interface Anchor {
  x: number;
  y: number;
  nodeId?: string;
}

/** What was clicked in the 3D view: a wall face to finish, a door or window, an appliance, socket or piece of furniture. */
export type Picked =
  | { kind: "face"; surfaces: SurfaceGeo[] }
  | { kind: "opening"; id: string }
  | { kind: "appliance"; id: string }
  | { kind: "socket"; id: string }
  | { kind: "furniture"; id: string }
  | null;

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
  /** Draw the walls and openings; hidden ones can't be picked either. */
  showWalls: boolean;
  /** How strongly the walls and openings show, from 0.05 to 1. */
  wallOpacity: number;
}

/** Two points picked on the canvas, for measuring or setting the scale. */
export interface Ruler {
  a: Vec;
  b: Vec | null;
}
