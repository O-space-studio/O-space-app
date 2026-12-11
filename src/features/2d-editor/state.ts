import {
  FloorplanDraft,
  type Appliance,
  Layout,
  confirmDraft,
  type Floor,
  type Furniture,
  type Light,
  type Scale,
  type Socket,
  type Surface,
  type Underlay,
  type WallKind,
} from "@/lib/schema";
import { LOOKS, type Role } from "@/lib/looks";
import {
  computeFaces,
  computeSurfaces,
  matchSurface,
  surfaceNeedsRedo,
} from "./faces";
import type { FacePlace } from "./style";
import { refitFinishes } from "./refitFinishes";
import { FURNITURE, floorWalls, hitsWall } from "./furniture3d";
import { detectRooms, roomAtPoint } from "./rooms";
import type { RoomDivider } from "./roomTypes";
import {
  PANEL_STEP_MM,
  fromMetres,
  isAxisAligned,
  nodeMap,
  type Vec,
} from "./geometry";
import {
  addOpening,
  applyLook,
  addNode,
  addWall,
  deleteNode,
  deleteOpening,
  deleteWall,
  moveNode,
  moveOpening,
  resizeOpening,
  nextId,
  paintSurface,
  removeStubs,
  slideWall,
  setOpeningWidth,
  setWallLength,
  type Op,
} from "./ops";
import type { Rect } from "./outline";
import {
  addCap,
  addJointWall,
  deletePiece,
  docShapes,
  drawWall,
  separateBlocks,
  setPieceLength,
  type JointSpot,
} from "./outlineDoc";
import {
  emptyDoc,
  type Anchor,
  type Doc,
  type OpeningType,
  type Origin,
  type Phase,
} from "./types";

const HISTORY_LIMIT = 100;

export interface EditorState {
  phase: Phase;
  doc: Doc;
  past: Doc[];
  future: Doc[];
  /** The plan as a drag or slider found it, which its moves refit from. */
  dragBase?: Doc;
  /** What the last wall change did to finishes; it's news while `doc` holds. */
  refit?: { id: number; doc: Doc; adjusted: number; removed: number };
  warnings: string[];
  reader: FloorplanDraft["reader"] | null;
  /** Why the last action was refused, if it was. */
  error: string | null;
  /** Bumped whenever a new file is loaded, so the canvas can re-fit its view. */
  loadId: number;
  /**
   * The confirmed plan was opened again to correct the flat's own walls.
   * Confirming then only freezes them again; the rest of the plan (panel
   * walls, height, finishes, appliances) stays as it is.
   */
  reopened?: boolean;
  /** The plan is an HDB flat template, so its sizes and walls are standard. */
  template?: boolean;
  /**
   * A template's sizes are still to be looked over on Size & height, though
   * they're filled in, so the user sees the steps and can change the height.
   */
  checkSizes?: boolean;
  /** A blank plan: the flat's own walls are drawn by hand on Walls. */
  blank?: boolean;
  /** A template's own scale, to go back to after measuring it again. */
  standardScale?: Scale;
}

export const initialState: EditorState = {
  phase: "empty",
  doc: emptyDoc,
  past: [],
  future: [],
  warnings: [],
  reader: null,
  error: null,
  loadId: 0,
};

export type Action =
  | { type: "load-draft"; draft: FloorplanDraft }
  | {
      type: "load-layout";
      layout: Layout;
      /**
       * An HDB flat template: opened for its sizes and walls to be looked
       * over, filled in, before it's confirmed.
       */
      template?: boolean;
    }
  | { type: "sizes-checked" }
  /** Put a template's own scale back, after measuring it again. */
  | { type: "use-standard-scale" }
  | { type: "new-blank" }
  | { type: "confirm" }
  /** Unfreeze the flat's own walls of a confirmed plan, to correct them. */
  | { type: "reopen" }
  | { type: "checkpoint" }
  /** The old way of adding a wall, between two points. Tests still use it. */
  | {
      type: "add-wall";
      origin: Origin;
      from: Anchor;
      to: Anchor;
      thickness: number;
    }
  | { type: "add-node"; x: number; y: number }
  /** A rectangle of wall, drawn corner, thickness, length; joins walls it touches. */
  | { type: "draw-wall"; rect: Rect; origin: Origin }
  /** A joint into an ö.Wall, and a new wall out of it on `side` of the run. */
  | { type: "joint-wall"; spot: JointSpot; side: 1 | -1; length: number }
  /** An end cap on an ö.Wall run's free end. */
  | { type: "add-cap"; spot: JointSpot }
  | {
      type: "add-opening";
      wallId: string;
      openingType: OpeningType;
      centre: number;
      width: number;
    }
  | { type: "move-opening"; id: string; centre: number }
  | { type: "set-opening-width"; id: string; width: number }
  /** Stretch an opening between two points along its wall (dragging an end). */
  | { type: "resize-opening"; id: string; from: number; to: number }
  | { type: "move-node"; id: string; x: number; y: number }
  | { type: "slide-wall"; id: string; shift: number }
  | { type: "set-wall-length"; id: string; length: number }
  | { type: "delete"; kind: "wall" | "opening" | "node"; id: string }
  | { type: "set-scale"; scale: Scale | null }
  | { type: "set-height"; metres: number | null }
  | {
      type: "paint-surface";
      place: Pick<Surface, "runs" | "facing" | "at" | "from" | "to">;
      material: string | null;
    }
  /** The same finish on several faces at once. */
  | {
      type: "paint-surfaces";
      places: Pick<Surface, "runs" | "facing" | "at" | "from" | "to">[];
      material: string | null;
    }
  /** Take every finish off the walls, out-of-date ones too. Doors keep theirs. */
  | { type: "clear-finishes" }
  | { type: "apply-look"; lookId: string }
  /**
   * A styled room, as one undo step: the quiz look on the walls, the plan's
   * floor (and per-room floors, each at a point inside its room) and a colour
   * for each furniture piece by id.
   */
  | {
      type: "apply-style";
      lookId: string;
      /** Paint for the flat's own walls (the look goes on the user's). */
      wallPaint: string;
      floor: Floor;
      roomFloors: { point: Vec; floor: Floor }[];
      /** O.space wall faces' finishes by the room they face; others: applyLook's. */
      faceRoles: (FacePlace & { role: Role })[];
      /** Paint on the flat's walls in a room, `point` inside it. */
      roomPaints: { point: Vec; color: string }[];
      /** New furniture for each room's type, added before the colours go on. */
      add: Furniture[];
      /** Pieces a style applied before added, taken off so styles swap. */
      replaces?: string[];
      pieces: { id: string; color: string }[];
    }
  | { type: "set-floor"; floor: Floor }
  /** One room's floor: `point` is inside it. `null` goes back to the plan's floor. */
  /** `dividers`: the user's room boundaries, which split rooms too. */
  | {
      type: "set-room-floor";
      point: Vec;
      floor: Floor | null;
      dividers?: RoomDivider[];
    }
  /** The floor for every room: sets the plan's floor and clears the per-room ones. */
  | { type: "set-all-floors"; floor: Floor }
  | { type: "set-wall-paint"; color: string }
  | { type: "set-door-finish"; id: string; material: string | null }
  /** `null` goes back to the default: shut in a room with an aircon, else open. */
  | { type: "set-opening-open"; id: string; open: number | null }
  /** Every door and window at once, as one undo step; null is the default. */
  | { type: "set-all-openings"; open: number | null }
  /** Hang a door from its other end, or have it swing into the other side. */
  | { type: "flip-door"; id: string; flip: "hinge" | "swing" }
  /** What one of the flat's walls is built as: whether it can be hacked. While checking the plan only. */
  | { type: "set-wall-kind"; id: string; kind: WallKind }
  /** A flat wall's thickness, in drawing units, while checking the plan. */
  | { type: "set-wall-thickness"; id: string; thickness: number }
  | { type: "place-appliance"; appliance: Omit<Appliance, "id"> }
  | {
      type: "set-appliance";
      id: string;
      /** Its settings, or where it is (dragged on the 2D plan). */
      change: Partial<
        Pick<Appliance, "on" | "turnDeg" | "speed" | "x" | "y" | "facing">
      >;
    }
  | { type: "delete-appliance"; id: string }
  | { type: "place-socket"; socket: Omit<Socket, "id"> }
  | { type: "place-light"; light: Omit<Light, "id"> }
  | { type: "delete-light"; id: string }
  /** `live` changes it without an undo step, for drags; `checkpoint` first. */
  | {
      type: "set-light";
      id: string;
      change: Partial<Pick<Light, "x" | "y" | "tone">>;
      live?: boolean;
    }
  /** Every light at once, as auto-placing puts them. */
  | { type: "set-lights"; lights: Omit<Light, "id">[] }
  | { type: "delete-socket"; id: string }
  /** `live` changes it without an undo step, for drags; `checkpoint` first. */
  | {
      type: "set-socket";
      id: string;
      change: Partial<Pick<Socket, "x" | "y" | "facing" | "heightM">>;
      live?: boolean;
    }
  | {
      type: "add-furniture";
      id: string;
      kind: Furniture["type"];
      at: Vec;
      turnDeg?: number;
    }
  | {
      type: "set-furniture";
      id: string;
      change: Partial<
        Pick<Furniture, "x" | "y" | "turnDeg" | "color" | "w" | "d">
      >;
      /** Changes it without an undo step, for drags and sliders; `checkpoint` first. */
      live?: boolean;
      /**
       * Mid-drag: it may pass over walls. The 3D view only lets it go where
       * it fits, and puts it back otherwise.
       */
      free?: boolean;
    }
  /** Several pieces as one undo step; none go in if any hits a wall. */
  | { type: "add-furnitures"; add: Furniture[] }
  | { type: "delete-furniture"; id: string }
  | { type: "delete-furnitures"; ids: string[] }
  | { type: "clear-furniture" }
  | { type: "set-north"; northDeg: number }
  | { type: "set-underlay"; underlay: Underlay | undefined }
  | { type: "set-underlay-opacity"; opacity: number }
  | {
      /** A layout suggestion's walls, as one undoable step; finishes and the rest stay. */
      type: "apply-walls";
      walls: Doc["walls"];
      nodes: Doc["nodes"];
      openings: Doc["openings"];
      /** Change it without an undo step, for drags; `checkpoint` first. */
      live?: boolean;
    }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "dismiss-error" };

/** An id for the next piece of furniture the editor places. */
export function newFurnitureId(doc: Doc) {
  return nextId(
    "f",
    (doc.furniture ?? []).map((f) => f.id),
  );
}

export function docFromLayout(layout: Layout): Doc {
  return {
    scale: layout.scale,
    ceilingHeightM: layout.ceilingHeightM,
    nodes: layout.nodes,
    walls: layout.walls,
    openings: layout.openings,
    surfaces: layout.surfaces,
    underlay: layout.underlay,
    labels: layout.labels,
    floor: layout.floor,
    wallPaint: layout.wallPaint,
    appliances: layout.appliances,
    sockets: layout.sockets,
    furniture: layout.furniture,
    roomFloors: layout.roomFloors,
    roomPaints: layout.roomPaints,
    lights: layout.lights,
    northDeg: layout.northDeg,
  };
}

function docFromDraft(draft: FloorplanDraft): Doc {
  return {
    scale: draft.scale && {
      metresPerUnit: draft.scale.metresPerUnit,
      source: draft.scale.source,
    },
    scaleConfidence: draft.scale?.confidence,
    ceilingHeightM: null,
    nodes: draft.nodes,
    walls: draft.walls.map((w) => ({ ...w, origin: "imported" as const })),
    openings: draft.openings.map((o) => ({
      ...o,
      origin: "imported" as const,
    })),
    surfaces: [],
    underlay: draft.underlay,
    labels: draft.labels,
  };
}

/** Walls that don't run north–south or east–west. Only a reader can make these. */
/** The longest straight wall of a plan, as a scale reference: its ends and real length. */
function longestWall(doc: Doc, metresPerUnit: number) {
  const nodes = new Map(doc.nodes.map((n) => [n.id, n]));
  let best: { a: Vec; b: Vec; length: number } | null = null;
  for (const w of doc.walls) {
    const a = nodes.get(w.from);
    const b = nodes.get(w.to);
    if (!a || !b) continue;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!best || length > best.length) {
      best = { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, length };
    }
  }
  return best
    ? { a: best.a, b: best.b, lengthM: best.length * metresPerUnit }
    : undefined;
}

export function crookedWalls(doc: Doc) {
  const nodes = nodeMap(doc);
  return doc.walls.filter((w) => {
    const a = nodes.get(w.from);
    const b = nodes.get(w.to);
    return a && b && !isAxisAligned(a, b);
  });
}

function crookedWarning(count: number) {
  return count === 1
    ? "1 wall isn't straight north–south or east–west (shown in red). Drag its points to straighten it before confirming."
    : `${count} walls aren't straight north–south or east–west (shown in red). Drag their points to straighten them before confirming.`;
}

/**
 * The document as a `Layout`, ready to save. Surfaces whose walls have changed
 * since their finishes were placed are marked `needsRedo`. Throws if it isn't
 * valid.
 */
export function docToLayout(doc: Doc): Layout {
  const current = computeSurfaces(doc, computeFaces(doc));
  return Layout.parse({
    version: 3,
    scale: doc.scale,
    ceilingHeightM: doc.ceilingHeightM,
    nodes: doc.nodes,
    walls: doc.walls,
    surfaces: doc.surfaces.map((s) => ({
      ...s,
      needsRedo: surfaceNeedsRedo(doc, s, current),
    })),
    openings: doc.openings,
    underlay: doc.underlay,
    labels: doc.labels,
    floor: doc.floor,
    wallPaint: doc.wallPaint,
    appliances: doc.appliances,
    sockets: doc.sockets,
    furniture: doc.furniture,
    roomFloors: doc.roomFloors,
    roomPaints: doc.roomPaints,
    lights: doc.lights,
    northDeg: doc.northDeg,
  });
}

/**
 * Delete the straight piece of wall a wall is in. A crooked wall from a
 * plan reader isn't part of any outline, so it goes on its own.
 */
function deleteWallPiece(doc: Doc, phase: Phase, id: string): Op {
  const inShape = docShapes(doc).some((s) => s.wallIds.includes(id));
  return inShape ? deletePiece(doc, phase, id) : deleteWall(doc, phase, id);
}

/** Run an operation and record it in the undo history. */
function commit(state: EditorState, op: Op): EditorState {
  if (!op.ok) return { ...state, error: op.error };
  return {
    ...state,
    doc: op.doc,
    past: [...state.past.slice(-(HISTORY_LIMIT - 1)), state.doc],
    future: [],
    error: null,
    phase: state.phase === "empty" ? "edit" : state.phase,
  };
}

/** Change the doc without adding an undo step (continuous drags, sliders). */
function replace(state: EditorState, op: Op): EditorState {
  if (!op.ok) return { ...state, error: op.error };
  return { ...state, doc: op.doc, error: null };
}

/**
 * Like `replace`, for a door or window being dragged: when it hasn't moved
 * (an ö.Wall door only moves a whole panel at a time), the state stays the
 * same object, so nothing that depends on the plan works it out again.
 */
function replaceOpenings(state: EditorState, op: Op): EditorState {
  const before = state.doc.openings;
  const same =
    op.ok &&
    !state.error &&
    op.doc.walls === state.doc.walls &&
    op.doc.openings.length === before.length &&
    op.doc.openings.every((o, i) => {
      const b = before[i];
      return (
        o.id === b.id &&
        o.wallId === b.wallId &&
        o.offset === b.offset &&
        o.width === b.width
      );
    });
  return same ? state : replace(state, op);
}

/** Each item that was the user's before confirming, as it was, without its confidence. */
function keepUserItems<T extends { id: string; origin: Origin }>(
  confirmed: T[],
  before: (T & { confidence?: number })[],
): T[] {
  const mine = new Map(
    before.filter((x) => x.origin === "user").map((x) => [x.id, x]),
  );
  return confirmed.map((x) => {
    const was = mine.get(x.id);
    if (!was) return x;
    const item = { ...was };
    delete item.confidence;
    return item;
  });
}

function confirm(state: EditorState): EditorState {
  // Sizes are only right once the scale is known, so it comes first.
  if (!state.doc.scale) {
    return {
      ...state,
      error: "Set the scale before confirming the floor plan.",
    };
  }
  const crooked = crookedWalls(state.doc).length;
  if (crooked > 0) return { ...state, error: crookedWarning(crooked) };
  if (state.reopened) {
    return {
      ...state,
      phase: "edit",
      reopened: false,
      past: [], // undoing past this point would unfreeze the flat's walls again
      future: [],
      warnings: [],
      error: null,
    };
  }
  try {
    const draft = FloorplanDraft.parse({
      version: 1,
      reader: state.reader ?? "manual",
      scale: state.doc.scale && {
        ...state.doc.scale,
        confidence: state.doc.scaleConfidence ?? 1,
      },
      nodes: state.doc.nodes,
      walls: state.doc.walls.map((w) => ({
        ...w,
        confidence: w.confidence ?? 1,
      })),
      openings: state.doc.openings.map((o) => ({
        ...o,
        confidence: o.confidence ?? 1,
      })),
      underlay: state.doc.underlay,
      labels: state.doc.labels,
    });
    const confirmed = docFromLayout(confirmDraft(draft));
    return {
      ...state,
      phase: "edit",
      // A draft holds only the flat's own walls, so it marks everything
      // imported: ö.Walls drawn while checking them go back as they were.
      doc: {
        ...confirmed,
        walls: keepUserItems(confirmed.walls, state.doc.walls),
        openings: keepUserItems(confirmed.openings, state.doc.openings),
      },
      past: [], // undoing past this point would unfreeze the imported walls
      future: [],
      warnings: [],
      error: null,
    };
  } catch (e) {
    return {
      ...state,
      error:
        e instanceof Error ? e.message : "Couldn't confirm the floor plan.",
    };
  }
}

/** What a wall face's size depends on. */
const GEOMETRY = [
  "nodes",
  "walls",
  "openings",
  "ceilingHeightM",
  "scale",
] as const;

/**
 * Apply an action, then refit any finishes to walls it changed, as part of
 * the same undo step.
 */
export function reducer(state: EditorState, action: Action): EditorState {
  const next = step(state, action);
  if (action.type === "checkpoint") return { ...next, dragBase: state.doc };
  if (next === state) return state;
  const history = next.past !== state.past;
  const dragBase = history ? undefined : state.dragBase;
  // These bring back, or load, a plan whose finishes are already as saved.
  if (
    action.type === "undo" ||
    action.type === "redo" ||
    next.loadId !== state.loadId
  ) {
    return { ...next, dragBase, refit: undefined };
  }
  if (GEOMETRY.every((key) => next.doc[key] === state.doc[key])) {
    return { ...next, dragBase };
  }
  const before = dragBase ?? state.doc;
  // Each move of a drag starts again from the finishes the drag found.
  const from = dragBase
    ? { ...next.doc, surfaces: dragBase.surfaces }
    : next.doc;
  const { doc, adjusted, removed } = refitFinishes(before, from);
  const changed = adjusted.length + removed > 0;
  return {
    ...next,
    doc,
    dragBase,
    refit: changed
      ? {
          id: (state.refit?.id ?? 0) + 1,
          doc,
          adjusted: adjusted.length,
          removed,
        }
      : undefined,
  };
}

function step(state: EditorState, action: Action): EditorState {
  const { doc, phase } = state;
  switch (action.type) {
    case "load-draft": {
      // Plans saved before walls were blocks are made blocks once, here.
      const loaded = separateBlocks(
        removeStubs(docFromDraft(action.draft)).doc,
      );
      const crooked = crookedWalls(loaded).length;
      return {
        ...initialState,
        phase: "review",
        doc: loaded,
        warnings: [
          ...(crooked > 0 ? [crookedWarning(crooked)] : []),
          ...action.draft.warnings,
        ],
        reader: action.draft.reader,
        loadId: state.loadId + 1,
        // Looked over on Size & height before anything else.
        checkSizes: true,
      };
    }
    case "load-layout": {
      // Plans saved before walls were blocks are made blocks once, here.
      const loaded = separateBlocks(
        removeStubs(docFromLayout(action.layout)).doc,
      );
      // A template's size is shown as the length of its longest wall, so
      // the Size & height field has a real wall to show and change.
      const sized =
        action.template && loaded.scale && !loaded.scale.reference
          ? {
              ...loaded,
              scale: {
                ...loaded.scale,
                reference: longestWall(loaded, loaded.scale.metresPerUnit),
              },
            }
          : loaded;
      return {
        ...initialState,
        // A template is walked through Size & height and Walls,
        // filled in. Confirming it then only freezes its walls.
        ...(action.template
          ? {
              phase: "review",
              reopened: true,
              template: true,
              checkSizes: true,
              standardScale: sized.scale ?? undefined,
            }
          : { phase: "edit" }),
        doc: sized,
        loadId: state.loadId + 1,
      };
    }
    case "sizes-checked":
      return { ...state, checkSizes: false };
    case "new-blank":
      // Nothing to measure on a blank plan: it's drawn in real sizes from the
      // start, at a scale where the default wall thickness is 100 mm. It walks
      // every part, its own walls drawn on Walls, so they lock like a
      // read plan's once confirmed.
      return {
        ...initialState,
        phase: "review",
        reopened: true,
        blank: true,
        checkSizes: true,
        doc: { ...emptyDoc, scale: { metresPerUnit: 0.0125, source: "user" } },
        loadId: state.loadId + 1,
      };
    case "use-standard-scale":
      return state.standardScale
        ? commit(state, {
            ok: true,
            doc: { ...doc, scale: state.standardScale },
          })
        : state;
    case "confirm":
      return confirm(state);
    case "reopen":
      return state.phase === "edit"
        ? { ...state, phase: "review", reopened: true, error: null }
        : state;
    case "checkpoint":
      return {
        ...state,
        past: [...state.past.slice(-(HISTORY_LIMIT - 1)), doc],
        future: [],
      };
    case "add-wall":
      return commit(
        state,
        addWall(doc, action.origin, {
          from: action.from,
          to: action.to,
          thickness: action.thickness,
        }),
      );
    case "add-node":
      return commit(state, addNode(doc, { x: action.x, y: action.y }));
    case "add-opening":
      return commit(
        state,
        addOpening(doc, phase, {
          wallId: action.wallId,
          type: action.openingType,
          centre: action.centre,
          width: action.width,
        }),
      );
    case "move-opening":
      return replaceOpenings(
        state,
        moveOpening(doc, phase, action.id, action.centre),
      );
    case "resize-opening":
      return replaceOpenings(
        state,
        resizeOpening(doc, phase, action.id, action.from, action.to),
      );
    case "set-opening-width":
      return commit(
        state,
        setOpeningWidth(doc, phase, action.id, action.width),
      );
    case "move-node":
      return replace(
        state,
        moveNode(doc, phase, action.id, { x: action.x, y: action.y }),
      );
    case "slide-wall":
      return replace(state, slideWall(doc, phase, action.id, action.shift));
    case "set-wall-length":
      return commit(
        state,
        setPieceLength(doc, phase, action.id, action.length) ??
          setWallLength(doc, phase, action.id, action.length),
      );
    case "delete":
      return commit(
        state,
        action.kind === "wall"
          ? deleteWallPiece(doc, phase, action.id)
          : action.kind === "node"
            ? deleteNode(doc, phase, action.id)
            : deleteOpening(doc, phase, action.id),
      );
    case "set-scale":
      return commit(state, {
        ok: true,
        doc: { ...doc, scale: action.scale, scaleConfidence: undefined },
      });
    case "set-height":
      return commit(state, {
        ok: true,
        doc: { ...doc, ceilingHeightM: action.metres },
      });
    case "paint-surface":
      return commit(state, paintSurface(doc, action.place, action.material));
    case "paint-surfaces": {
      let next = doc;
      let failed: string | null = null;
      for (const place of action.places) {
        const op = paintSurface(next, place, action.material);
        if (op.ok) next = op.doc;
        else failed = op.error;
      }
      // Some faces may have changed since they were picked; only say so if none took.
      return commit(
        state,
        next === doc && failed
          ? { ok: false, error: failed }
          : { ok: true, doc: next },
      );
    }
    case "clear-finishes":
      return doc.surfaces.length
        ? commit(state, { ok: true, doc: { ...doc, surfaces: [] } })
        : state;
    case "apply-look": {
      const look = LOOKS.find((l) => l.id === action.lookId);
      if (!look)
        return { ...state, error: "That look isn't in the catalogue." };
      return commit(state, applyLook(doc, look));
    }
    case "apply-style": {
      const look = LOOKS.find((l) => l.id === action.lookId);
      if (!look)
        return { ...state, error: "That look isn't in the catalogue." };
      // Furniture, floors and colours go on even when there are no O.space
      // walls to paint yet (the card says so); the look needs drawn walls.
      const painted = applyLook(
        doc,
        look,
        (face) => action.faceRoles.find((f) => matchSurface(f, [face]))?.role,
      );
      const base = painted.ok ? painted.doc : doc;
      const colour = new Map(action.pieces.map((p) => [p.id, p.color]));
      return commit(state, {
        ok: true,
        doc: {
          ...base,
          wallPaint: action.wallPaint,
          floor: action.floor,
          roomFloors: action.roomFloors.map(({ point, floor }, i) => ({
            id: `rf${i + 1}`,
            ...point,
            floor,
          })),
          roomPaints: action.roomPaints.map(({ point, color }, i) => ({
            id: `rp${i + 1}`,
            ...point,
            color,
          })),
          furniture: [
            ...(base.furniture ?? []).filter(
              (f) => !action.replaces?.includes(f.id),
            ),
            ...action.add,
          ].map((f) => ({
            ...f,
            color: colour.get(f.id) ?? f.color,
          })),
        },
      });
    }
    case "set-floor":
      return commit(state, { ok: true, doc: { ...doc, floor: action.floor } });
    case "set-room-floor": {
      const found = detectRooms(doc, action.dividers);
      const room = found ? roomAtPoint(doc, found, action.point) : -1;
      if (!found || room < 0) {
        return { ...state, error: "That room has changed. Pick it again." };
      }
      // Replace whatever floor this room had.
      const others = (doc.roomFloors ?? []).filter(
        (rf) => roomAtPoint(doc, found, rf) !== room,
      );
      const id = nextId(
        "rf",
        (doc.roomFloors ?? []).map((rf) => rf.id),
      );
      return commit(state, {
        ok: true,
        doc: {
          ...doc,
          roomFloors: action.floor
            ? [...others, { id, ...action.point, floor: action.floor }]
            : others,
        },
      });
    }
    case "set-all-floors":
      return commit(state, {
        ok: true,
        doc: { ...doc, floor: action.floor, roomFloors: [] },
      });
    case "set-wall-paint":
      return commit(state, {
        ok: true,
        doc: { ...doc, wallPaint: action.color },
      });
    case "set-door-finish":
      // Cosmetic only, so plan (frozen) doors can take a finish too.
      return commit(state, {
        ok: true,
        doc: {
          ...doc,
          openings: doc.openings.map((o) =>
            o.id === action.id
              ? { ...o, finish: action.material ?? undefined }
              : o,
          ),
        },
      });
    case "set-opening-open":
      // Like a door finish, it doesn't change the plan, so plan openings can open too.
      return commit(state, {
        ok: true,
        doc: {
          ...doc,
          openings: doc.openings.map((o) =>
            o.id === action.id ? { ...o, open: action.open ?? undefined } : o,
          ),
        },
      });
    case "set-all-openings": {
      const open = action.open ?? undefined;
      if (doc.openings.every((o) => o.open === open)) return state;
      return commit(state, {
        ok: true,
        doc: { ...doc, openings: doc.openings.map((o) => ({ ...o, open })) },
      });
    }
    case "flip-door":
      // Like opening it, this doesn't change the plan, so plan doors flip too.
      return commit(state, {
        ok: true,
        doc: {
          ...doc,
          openings: doc.openings.map((o) =>
            o.id !== action.id || o.type !== "door"
              ? o
              : action.flip === "hinge"
                ? { ...o, hinge: o.hinge === "end" ? "start" : "end" }
                : { ...o, swing: o.swing === "back" ? "front" : "back" },
          ),
        },
      });
    case "set-wall-thickness":
      // Partitions are ö.Wall panels, a set thickness; the flat's own walls
      // are corrected while checking the plan.
      if (state.phase !== "review") {
        return {
          ...state,
          error:
            "Go back to Walls to change the thickness of the flat’s walls.",
        };
      }
      if (!(action.thickness > 0)) {
        return { ...state, error: "A wall needs some thickness." };
      }
      return commit(state, {
        ok: true,
        doc: {
          ...doc,
          walls: doc.walls.map((w) =>
            w.id === action.id && w.origin === "imported"
              ? { ...w, thickness: action.thickness }
              : w,
          ),
        },
      });
    case "set-wall-kind":
      if (state.phase !== "review") {
        return {
          ...state,
          error:
            "Fix the flat’s walls first to change what a wall is built as.",
        };
      }
      return commit(state, {
        ok: true,
        doc: {
          ...doc,
          walls: doc.walls.map((w) =>
            w.id === action.id && w.origin === "imported"
              ? { ...w, kind: action.kind }
              : w,
          ),
        },
      });
    case "apply-walls":
      return (action.live ? replace : commit)(state, {
        ok: true,
        doc: {
          ...doc,
          walls: action.walls,
          nodes: action.nodes,
          openings: action.openings,
        },
      });
    case "draw-wall":
      return commit(state, drawWall(doc, action.origin, action.rect));
    case "add-cap":
      if (!doc.scale) {
        return { ...state, error: "Set the scale before adding joints." };
      }
      return commit(
        state,
        addCap(doc, action.spot, fromMetres(doc.scale, PANEL_STEP_MM / 1000)),
      );
    case "joint-wall":
      if (!doc.scale) {
        return { ...state, error: "Set the scale before adding joints." };
      }
      return commit(
        state,
        addJointWall(
          doc,
          action.spot,
          action.side,
          action.length,
          fromMetres(doc.scale, PANEL_STEP_MM / 1000),
        ),
      );
    case "place-appliance": {
      const appliances = doc.appliances ?? [];
      const id = nextId(
        "a",
        appliances.map((a) => a.id),
      );
      return commit(state, {
        ok: true,
        doc: {
          ...doc,
          appliances: [...appliances, { ...action.appliance, id }],
        },
      });
    }
    case "set-appliance":
      return commit(state, {
        ok: true,
        doc: {
          ...doc,
          appliances: doc.appliances?.map((a) =>
            a.id === action.id ? { ...a, ...action.change } : a,
          ),
        },
      });
    case "delete-appliance":
      return commit(state, {
        ok: true,
        doc: {
          ...doc,
          appliances: doc.appliances?.filter((a) => a.id !== action.id),
        },
      });
    case "place-socket": {
      const sockets = doc.sockets ?? [];
      const id = nextId(
        "s",
        sockets.map((s) => s.id),
      );
      return commit(state, {
        ok: true,
        doc: { ...doc, sockets: [...sockets, { ...action.socket, id }] },
      });
    }
    case "place-light": {
      const lights = doc.lights ?? [];
      const id = nextId(
        "l",
        lights.map((l) => l.id),
      );
      return commit(state, {
        ok: true,
        doc: { ...doc, lights: [...lights, { ...action.light, id }] },
      });
    }
    case "delete-light":
      return commit(state, {
        ok: true,
        doc: { ...doc, lights: doc.lights?.filter((l) => l.id !== action.id) },
      });
    case "set-light":
      return (action.live ? replace : commit)(state, {
        ok: true,
        doc: {
          ...doc,
          lights: doc.lights?.map((l) =>
            l.id === action.id ? { ...l, ...action.change } : l,
          ),
        },
      });
    case "set-lights":
      return commit(state, {
        ok: true,
        doc: {
          ...doc,
          lights: action.lights.map((l, i) => ({ ...l, id: `l${i + 1}` })),
        },
      });
    case "delete-socket":
      return commit(state, {
        ok: true,
        doc: {
          ...doc,
          sockets: doc.sockets?.filter((s) => s.id !== action.id),
        },
      });
    case "add-furniture": {
      const furniture = doc.furniture ?? [];
      const piece: Furniture = {
        id: action.id,
        type: action.kind,
        ...action.at,
        turnDeg: action.turnDeg ?? 0,
        color: FURNITURE[action.kind].color,
      };
      if (hitsWall(doc, piece)) {
        return { ...state, error: "There's no room for it there." };
      }
      return commit(state, {
        ok: true,
        doc: { ...doc, furniture: [...furniture, piece] },
      });
    }
    case "add-furnitures": {
      if (action.add.some((f) => hitsWall(doc, f))) {
        return { ...state, error: "There's no room for it there." };
      }
      return commit(state, {
        ok: true,
        doc: { ...doc, furniture: [...(doc.furniture ?? []), ...action.add] },
      });
    }
    case "set-furniture": {
      // Furniture can't be moved or turned into a wall. One already in a
      // wall can still be moved, so it can be taken out of it.
      const was = doc.furniture?.find((f) => f.id === action.id);
      const next = was && { ...was, ...action.change };
      // Built only when checked: a drag sends this on every pointer move.
      const walls = !action.free && was && next && floorWalls(doc);
      if (
        walls &&
        next &&
        hitsWall(doc, next, walls) &&
        !hitsWall(doc, was, walls)
      ) {
        return action.live
          ? state
          : { ...state, error: "That would put it into a wall." };
      }
      return (action.live ? replace : commit)(state, {
        ok: true,
        doc: {
          ...doc,
          furniture: doc.furniture?.map((f) =>
            f.id === action.id ? { ...f, ...action.change } : f,
          ),
        },
      });
    }
    case "set-socket":
      return (action.live ? replace : commit)(state, {
        ok: true,
        doc: {
          ...doc,
          sockets: doc.sockets?.map((x) =>
            x.id === action.id ? { ...x, ...action.change } : x,
          ),
        },
      });
    case "delete-furniture":
      return commit(state, {
        ok: true,
        doc: {
          ...doc,
          furniture: doc.furniture?.filter((f) => f.id !== action.id),
        },
      });
    case "delete-furnitures":
      return commit(state, {
        ok: true,
        doc: {
          ...doc,
          furniture: doc.furniture?.filter((f) => !action.ids.includes(f.id)),
        },
      });
    case "clear-furniture":
      return commit(state, { ok: true, doc: { ...doc, furniture: [] } });
    case "set-north":
      // Where the plan sits on the compass; it doesn't change the plan itself.
      return commit(state, {
        ok: true,
        doc: { ...doc, northDeg: action.northDeg },
      });
    case "set-underlay":
      return commit(state, {
        ok: true,
        doc: { ...doc, underlay: action.underlay },
      });
    case "set-underlay-opacity":
      return replace(state, {
        ok: true,
        doc: doc.underlay
          ? { ...doc, underlay: { ...doc.underlay, opacity: action.opacity } }
          : doc,
      });
    case "undo": {
      const previous = state.past.at(-1);
      if (!previous) return state;
      return {
        ...state,
        doc: previous,
        past: state.past.slice(0, -1),
        future: [doc, ...state.future],
        error: null,
      };
    }
    case "redo": {
      const next = state.future[0];
      if (!next) return state;
      return {
        ...state,
        doc: next,
        past: [...state.past, doc],
        future: state.future.slice(1),
        error: null,
      };
    }
    case "dismiss-error":
      return { ...state, error: null };
  }
}

/**
 * Everything to fix before the plan can go on, each with the id of the
 * element where it's fixed and the part of the editor it belongs to: the
 * scale and the ceiling height on Size & height ("size"), and straight walls
 * before the read plan is confirmed ("check").
 */
export function planIssues(state: EditorState) {
  const issues: { id: string; message: string; part: "size" | "check" }[] = [];
  if (state.phase === "empty") return issues;
  if (!state.doc.scale) {
    issues.push({
      id: "scale-length",
      message: "Click both ends of a wall you know on the plan.",
      part: "size",
    });
  }
  if (state.doc.ceilingHeightM === null) {
    issues.push({
      id: "ceiling",
      message: "Add the ceiling height.",
      part: "size",
    });
  }
  if (state.phase === "review") {
    const crooked = crookedWalls(state.doc).length;
    if (crooked > 0) {
      issues.push({
        id: "review-card",
        message: crookedWarning(crooked),
        part: "check",
      });
    }
  }
  return issues;
}

/** What still stands between the plan and the style quiz, or null when nothing does. */
export function quizBlocker(state: EditorState) {
  if (state.phase === "empty") return "Open a floor plan first.";
  if (!state.doc.scale) return "Set the scale first.";
  if (state.phase === "review") return "Confirm the floor plan first.";
  if (state.doc.ceilingHeightM === null) {
    return "Add the ceiling height in Plan settings first.";
  }
  return null;
}
