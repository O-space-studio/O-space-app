import {
  FloorplanDraft,
  Layout,
  confirmDraft,
  type Scale,
  type Underlay,
} from "@/lib/schema";
import { computeFaces, needsRedo } from "./faces";
import {
  addOpening,
  addNode,
  addWall,
  deleteOpening,
  deleteWall,
  moveNode,
  moveOpening,
  setOpeningWidth,
  type Op,
} from "./ops";
import {
  emptyDoc,
  type Anchor,
  type Doc,
  type OpeningType,
  type Phase,
} from "./types";

const HISTORY_LIMIT = 100;

export interface EditorState {
  phase: Phase;
  doc: Doc;
  past: Doc[];
  future: Doc[];
  warnings: string[];
  reader: FloorplanDraft["reader"] | null;
  /** Why the last action was refused, if it was. */
  error: string | null;
  /** Bumped whenever a new file is loaded, so the canvas can re-fit its view. */
  loadId: number;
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
  | { type: "load-layout"; layout: Layout }
  | { type: "new-blank" }
  | { type: "confirm" }
  | { type: "checkpoint" }
  | {
      type: "add-wall";
      from: Anchor;
      to: Anchor;
      thickness: number;
      ortho: boolean;
    }
  | { type: "add-node"; x: number; y: number }
  | {
      type: "add-opening";
      wallId: string;
      openingType: OpeningType;
      centre: number;
      width: number;
    }
  | { type: "move-opening"; id: string; centre: number }
  | { type: "set-opening-width"; id: string; width: number }
  | { type: "move-node"; id: string; x: number; y: number; ortho: boolean }
  | { type: "delete"; kind: "wall" | "opening"; id: string }
  | { type: "set-scale"; scale: Scale | null }
  | { type: "set-height"; metres: number | null }
  | { type: "set-underlay"; underlay: Underlay | undefined }
  | { type: "set-underlay-opacity"; opacity: number }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "dismiss-error" };

export function docFromLayout(layout: Layout): Doc {
  return {
    scale: layout.scale,
    ceilingHeightM: layout.ceilingHeightM,
    nodes: layout.nodes,
    walls: layout.walls,
    openings: layout.openings,
    underlay: layout.underlay,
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
    underlay: draft.underlay,
  };
}

/**
 * The document as a `Layout`, ready to save. Finishes whose face has changed
 * since they were placed are marked `needsRedo`. Throws if it isn't valid.
 */
export function docToLayout(doc: Doc): Layout {
  const faces = computeFaces(doc);
  const walls = doc.walls.map((w) => {
    if (!w.sides) return w;
    const flag = (side: "left" | "right") => {
      const stored = w.sides?.[side];
      return stored && { ...stored, needsRedo: needsRedo(doc, w, side, faces) };
    };
    return { ...w, sides: { left: flag("left"), right: flag("right") } };
  });
  return Layout.parse({
    version: 3,
    scale: doc.scale,
    ceilingHeightM: doc.ceilingHeightM,
    nodes: doc.nodes,
    walls,
    openings: doc.openings,
    underlay: doc.underlay,
  });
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

function confirm(state: EditorState): EditorState {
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
    });
    return {
      ...state,
      phase: "edit",
      doc: docFromLayout(confirmDraft(draft)),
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

export function reducer(state: EditorState, action: Action): EditorState {
  const { doc, phase } = state;
  switch (action.type) {
    case "load-draft":
      return {
        ...initialState,
        phase: "review",
        doc: docFromDraft(action.draft),
        warnings: action.draft.warnings,
        reader: action.draft.reader,
        loadId: state.loadId + 1,
      };
    case "load-layout":
      return {
        ...initialState,
        phase: "edit",
        doc: docFromLayout(action.layout),
        loadId: state.loadId + 1,
      };
    case "new-blank":
      return { ...initialState, phase: "edit", loadId: state.loadId + 1 };
    case "confirm":
      return confirm(state);
    case "checkpoint":
      return {
        ...state,
        past: [...state.past.slice(-(HISTORY_LIMIT - 1)), doc],
        future: [],
      };
    case "add-wall":
      return commit(
        state,
        addWall(doc, phase, {
          from: action.from,
          to: action.to,
          thickness: action.thickness,
          ortho: action.ortho,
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
      return replace(state, moveOpening(doc, phase, action.id, action.centre));
    case "set-opening-width":
      return commit(
        state,
        setOpeningWidth(doc, phase, action.id, action.width),
      );
    case "move-node":
      return replace(
        state,
        moveNode(
          doc,
          phase,
          action.id,
          { x: action.x, y: action.y },
          action.ortho,
        ),
      );
    case "delete":
      return commit(
        state,
        action.kind === "wall"
          ? deleteWall(doc, phase, action.id)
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
