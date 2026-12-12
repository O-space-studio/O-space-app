"use client";

import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type ReactNode,
  type Ref,
} from "react";
import {
  EPS,
  OPENING_PANEL_MM,
  PANEL_STEP_MM,
  boundingBox,
  defaultOpeningWidth,
  dist,
  formatMm,
  fromMetres,
  hitTest,
  minWallLength,
  nearestWall,
  pointOnWall,
  projectOnSegment,
  snapPoint,
  toMetres,
  wallEnds,
  type Snap,
  type Vec,
} from "../geometry";
import {
  computeFaces,
  computeSurfaces,
  facingVector,
  lineThrough,
} from "../faces";
import { addOpening, builtSpan, doorSlots } from "../ops";
import {
  checkPlacement,
  contact,
  rectFrom,
  uncovered,
  type Face,
  type Rect,
} from "../outline";
import {
  docOutlines,
  docShapes,
  drawWall,
  isGroupLocked,
  moveShapeFace,
  pieceOfWall,
  slideBy,
  slideRun,
  standing,
  type DocShape,
  PARTITIONS,
  addJointWall,
  addCapWall,
  blocksIn,
  openSides,
  freeEnds,
  legFrom,
  planJoint,
  withCap,
  type JointSide,
  type JointSpot,
} from "../outlineDoc";
import {
  TYPED_REACH_MM,
  faceAhead,
  nearMissLabel,
  nearMissText,
  resolveEnd,
  type NearMiss,
} from "../endStop";
import {
  boxSide,
  landing,
  lineEnd,
  separated,
  sideToward,
  startAcrossWall,
  startPastWall,
} from "../wallDraft";
import { inBuildingWall, planSpan } from "../panels";
import type { AirField } from "../airflow";
import type { CellField } from "../analysis";
import type { Isovist } from "../isovist";
import {
  closeGap,
  dividerEnd,
  moveDivider,
  runsAlong,
  stretchDivider,
} from "../roomTypes";
import type { Placement } from "../partition";
import { labelClearOf } from "../labelLayout";
import type { ApplianceSpot } from "../placeAppliance";
import { APPLIANCE_NAMES } from "./ApplianceCard";
import type { Suggestion } from "../suggestAppliance";
import type { Action, EditorState } from "../state";
import type {
  Anchor,
  Doc,
  Ruler,
  Selection,
  Settings,
  Tool,
  WallSide,
} from "../types";
import {
  ApplianceMarker,
  applianceBadge,
  CornerDots,
  roomLabelSize,
  DimensionLine,
  DividerDelete,
  DividerLine,
  DoorSlots,
  FaceDimensions,
  FaceHandles,
  FaceHighlight,
  HANDLE_PX,
  FieldOverlay,
  FlowArrows,
  FurniturePiece,
  IsovistShape,
  JointPlus,
  JointSquares,
  OpeningDimensions,
  OpeningShape,
  PartitionGhost,
  PieceOutline,
  type PieceTone,
  WallOutlines,
  RectGhost,
  RejectedLine,
  RoomLabel,
  SnapMarker,
  SuggestionPreview,
  SurfaceDimensions,
  WallShape,
} from "./CanvasLayers";
import { fitView, padFor, useCanvasView, type View } from "./useCanvasView";
import { ZoomControl } from "./ZoomControl";

/** A layout idea's room, shaded in blue. */
const IDEA_TINT: [number, number, number, number] = [59, 130, 246, 110];

/** How close, in screen pixels, the cursor must be to snap to something. */
const SNAP_PX = 10;
/** How far, in screen pixels, a press has to move before it counts as a drag. */
const DRAG_PX = 4;

export interface CanvasHandle {
  fit(): void;
  zoomIn(): void;
  zoomOut(): void;
  /**
   * A typed size, in metres, for the step of the wall being drawn: its
   * thickness while that's being chosen (when it can be), else its length,
   * the way the cursor last pointed. Returns why it couldn't, or null.
   */
  placeWall(lengthM: number): string | null;
  /** Take the step in hand where the cursor is, as a click would. */
  confirmStep(): void;
}

/** A press or Enter on part of a ghost, without panning the plan under it. */
function pressable(label: string, run: () => void) {
  return {
    role: "button",
    tabIndex: 0,
    "aria-label": label,
    className: "cursor-pointer outline-none focus-visible:stroke-ring",
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      run();
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") run();
    },
  };
}

/** A suggested aircon or fan: click it to add it, ✕ to ignore it. */
function SuggestionGhost({
  doc,
  suggestion,
  k,
  onAccept,
  onIgnore,
}: {
  doc: Doc;
  suggestion: Suggestion;
  k: number;
  onAccept: () => void;
  onIgnore: () => void;
}) {
  const { spot, room } = suggestion;
  const name = APPLIANCE_NAMES[spot.type].toLowerCase();
  const { c, r } = applianceBadge(spot, k);
  const x = { x: c.x + r + 6 / k, y: c.y - r - 6 / k };
  const arm = 3 / k;
  return (
    <g>
      <ApplianceMarker doc={doc} appliance={spot} k={k} ghost />
      <circle
        cx={c.x}
        cy={c.y}
        r={r + 4 / k}
        strokeWidth={2 / k}
        fill="transparent"
        {...pressable(`Add ${name} to ${room}`, onAccept)}
      >
        <title>{`Add ${name}`}</title>
      </circle>
      <g {...pressable(`Ignore ${name} for ${room}`, onIgnore)}>
        <title>Ignore</title>
        <circle cx={x.x} cy={x.y} r={8 / k} className="fill-card" />
        <path
          d={`M ${x.x - arm} ${x.y - arm} l ${2 * arm} ${2 * arm} m 0 ${-2 * arm} l ${-2 * arm} ${2 * arm}`}
          strokeWidth={1.5 / k}
          className="stroke-foreground"
        />
      </g>
    </g>
  );
}

/** The Analyse view's layers: a heatmap, and what can be seen from the eye. */
export interface AnalysisLayer {
  /** Suggested aircons and fans, drawn faintly until added or ignored. */
  suggestions: {
    list: Suggestion[];
    onAccept: (suggestion: Suggestion) => void;
    onIgnore: (id: string) => void;
  } | null;
  field: CellField | null;
  /** The heatmap's colour range, when not the field's own, and how it's spread. */
  range?: [number, number];
  scale?: "linear" | "sqrt";
  /** Air speed, coloured in shades of blue. */
  blues?: boolean;
  /** Wind arrows, when shown. */
  arrows: AirField | null;
  /** The room a layout idea proposes, shaded, with its name. */
  ideaRoom: { field: CellField; name: string; at: Vec } | null;
  /** Furniture on the plan (the home's, with its `id` and middle; an idea's), drawing units. */
  furniture: {
    label: string;
    corners: Vec[];
    tone?: PieceTone;
    id?: string;
    at?: Vec;
    labelAt?: Vec;
  }[];
  /** Picking the suggested spaces, and dragging one. */
  pieces?: {
    onPick: (id: string | null) => void;
    onMove: (id: string, at: Vec) => void;
  };
  eye: Vec | null;
  isovist: Isovist | null;
  /** A click or drag on open floor moves the eye there. */
  /** Look from a spot on the plan; only Check & improve has the eye. */
  onEye?: (at: Vec) => void;
  /** A click (not a drag) on empty floor with Select, in drawing units. */
  onFloor?: (at: Vec) => void;
  /** Each room's name chip, in drawing units. */
  rooms: {
    name: string;
    at: Vec;
    status: "ok" | "fix" | "check" | null;
    selected: boolean;
  }[];
  onRoom: (index: number) => void;
  /** Closes the open room card or room numbers. */
  onRoomClose: () => void;
  /** Shown under the selected room's label: that room's numbers. */
  roomCard: ReactNode | null;
  /** The user's room dividers, in drawing units. */
  dividers: { a: Vec; b: Vec }[];
  /** While drawing a divider: where it starts, once the first click is in. */
  divider: { from: Vec | null } | null;
  /**
   * A click while drawing. `across` makes the whole line in one; `join`
   * moves another boundary's end onto this one's, so the two meet.
   */
  /** `closes`: the line ends on a wall or another boundary, so it stops there. */
  onDividerPoint: (
    at: Vec,
    across?: Vec,
    join?: DividerJoin,
    closes?: boolean,
    /** Meeting a dot a little off: the boundaries squared up, and the start. */
    gap?: { dividers: { a: Vec; b: Vec }[]; from: Vec },
  ) => void;
  /** The picked boundary, and picking one (absent: they can't be picked). */
  activeDivider?: number | null;
  onDividerSelect?: (index: number | null) => void;
  onDividerDelete?: (index: number) => void;
  /** A boundary moved or stretched on the plan: the whole list, once per drag. */
  onDividersChange?: (dividers: { a: Vec; b: Vec }[]) => void;
  /** While picking a room for a suggestion: a click picks, the cursor highlights. */
  pickRoom: ((at: Vec) => void) | null;
  onHover: ((at: Vec) => void) | null;
  /** When a search found nothing: the spots it tried, and why each failed. */
  rejected: { a: Vec; b: Vec; reason: string }[];
  /**
   * The aircons and fans on the plan, and which is selected. A click on one
   * selects it; dragging it moves it, to where `spotFor` puts it (an aircon
   * stays on a wall), kept with `onMove` on release.
   */
  appliances: {
    selected: string | null;
    onSelect: (id: string | null) => void;
    spotFor: (id: string, at: Vec) => ApplianceSpot | null;
    onMove: (id: string, spot: ApplianceSpot) => void;
    /** The selected one's controls, shown beside its icon. */
    card: ReactNode | null;
  } | null;
  /**
   * While adding an aircon or fan: where a click would put it (null where it
   * can't go), placing it, and what to say after a click where it can't.
   */
  placing: {
    spotAt: (at: Vec) => ApplianceSpot | null;
    onPlace: (spot: ApplianceSpot) => void;
    miss: string;
  } | null;
  /** A layout suggestion being looked at. */
  preview: {
    add: { a: Vec; b: Vec; thickness: number }[];
    remove: { a: Vec; b: Vec }[];
    dividers: { a: Vec; b: Vec }[];
  } | null;
}

/** A ready-made layout following the cursor; a click puts it there. */
export interface LayoutDraft {
  pieces: {
    label: string;
    corners: Vec[];
    tone: PieceTone;
    labelAt?: Vec;
  }[];
  onMove: (at: Vec) => void;
  onPlace: (at: Vec) => void;
}

/** Whether `p` is inside the polygon `poly`. */
function inside(p: Vec, poly: Vec[]) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
    ) {
      hit = !hit;
    }
  }
  return hit;
}

/** Where a click on an ö.Wall starts: a joint, or (`cap`) an end cap. */
type StartSpot = JointSpot;

/** Move boundary `index`'s end `end` to `to`, where a new one meets it. */
export interface DividerJoin {
  index: number;
  end: "a" | "b";
  to: Vec;
}

type Drag =
  | {
      kind: "pan";
      x: number;
      y: number;
      view: View;
      /** Pressed on empty floor with Select: a click there picks the room. */
      floor?: boolean;
    }
  | { kind: "eye" }
  /** Dragging an aircon or fan; `x`, `y` are where the press began, on screen. */
  | { kind: "appliance"; id: string; started: boolean; x: number; y: number }
  /** Dragging a piece of the home's furniture; `x`, `y` are where the press began, on screen. */
  | {
      kind: "piece";
      id: string;
      grab: Vec;
      started: boolean;
      x: number;
      y: number;
    }
  | { kind: "opening"; id: string; started: boolean }
  /**
   * Dragging a boundary: by one end (`end`), stretching it, or by its line,
   * sliding it across. Worked out from the boundaries as they were at the
   * press (`start`).
   */
  | {
      kind: "divider";
      index: number;
      end: "a" | "b" | null;
      origin: Vec;
      start: { a: Vec; b: Vec }[];
      started: boolean;
    }
  /** Stretching an opening by one end; `fixed` is where its other end stays. */
  | { kind: "opening-end"; id: string; fixed: number; started: boolean }
  /**
   * Dragging a face handle. Every move is worked out from the document as it
   * was when the drag began, so the face follows the cursor exactly.
   */
  | {
      kind: "face";
      shapeIndex: number;
      face: Face;
      origin: Vec;
      startDoc: Doc;
      /** Where the selected wall was, to select it again after. */
      selectedAt: Vec | null;
      /** An ö.Wall's end: the length of its piece, kept to whole panel steps. */
      pieceLength: number | null;
      /**
       * An ö.Wall run's side: the run, which moves across with its joints in
       * whole panel steps. `selectedAt` then moves with it.
       */
      run: Rect | null;
      /** How far the run has moved so far. */
      slid?: Vec;
      /**
       * An ö.Wall's end: whether its other end, the one that stays, is on a
       * building wall, so can take a starter.
       */
      fixedOnWall: boolean;
      /** Why an ö.Wall's end won't reach the wall it's close to, as said. */
      missed?: string | null;
      started: boolean;
      warned: boolean;
    };

interface Props {
  state: EditorState;
  dispatch: Dispatch<Action>;
  tool: Tool;
  settings: Settings;
  selection: Selection;
  onSelect: (selection: Selection) => void;
  ruler: Ruler | null;
  onRuler: (ruler: Ruler | null) => void;
  /** Where the wall being drawn starts. */
  drawFrom: Anchor | null;
  onDrawFrom: (anchor: Anchor | null) => void;
  /** Its thickness, once chosen: only for the `drawFrom` it was chosen at. */
  drawSide: { from: Anchor; side: WallSide } | null;
  /** Its line, once its length is chosen: only for the `drawFrom` it's from. */
  drawLine: { from: Anchor; end: Vec } | null;
  onDrawLine: (line: { from: Anchor; end: Vec } | null) => void;
  /** Or the joint into an ö.Wall it starts from: for the `drawFrom` it's at. */
  drawJoint: { from: Anchor; spot: JointSpot } | null;
  onDrawJoint: (joint: { from: Anchor; spot: JointSpot } | null) => void;
  /** Where a new wall would go from the current measurement, if anywhere. */
  partition: Placement | null;
  onNotice: (message: string | null) => void;
  /** A drag on the plan finished: a finished input, worth saving. */
  onDragEnd?: () => void;
  /** A wall face, door or window is being dragged (true), or let go. */
  onDragging?: (on: boolean) => void;
  analysis?: AnalysisLayer;
  /** A ready-made layout being put on the plan. */
  layout?: LayoutDraft | null;
  /** The editing tools, shown centred along the bottom, beside the zoom controls. */
  toolbar?: ReactNode;
  /**
   * The wall tool draws ö.Wall partitions, a set thickness, joined through
   * joints. Otherwise it draws the flat's own walls, of any thickness.
   */
  partitions?: boolean;
  ref?: Ref<CanvasHandle>;
}

/**
 * A card by a room's label, kept inside the canvas: under the label, above it
 * when there isn't room below, else as high as fits, scrolling if it must.
 */
function CardSpot({
  x,
  top,
  bottom,
  canvas,
  onPress,
  children,
}: {
  /** The label's middle, top and bottom, px on the canvas. */
  x: number;
  top: number;
  bottom: number;
  canvas: { w: number; h: number };
  /** A press on the card, which lets go of any selected wall or door. */
  onPress: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () =>
      setSize({ w: el.offsetWidth, h: el.firstElementChild!.scrollHeight });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el.firstElementChild!);
    return () => watch.disconnect();
  }, []);
  const gap = 6;
  const h = Math.min(size.h, canvas.h - 2 * gap);
  const y =
    bottom + gap + h <= canvas.h - gap
      ? bottom + gap
      : top - gap - h >= gap
        ? top - gap - h
        : Math.max(gap, canvas.h - gap - h);
  const left = Math.max(gap, Math.min(x - size.w / 2, canvas.w - size.w - gap));
  return (
    <div
      ref={ref}
      onPointerDown={onPress}
      className="absolute top-(--card-y) left-(--card-x) z-20 max-h-(--card-max) overflow-y-auto rounded-lg"
      style={
        {
          "--card-x": `${left}px`,
          "--card-y": `${y}px`,
          "--card-max": `${canvas.h - 2 * gap}px`,
        } as CSSProperties
      }
    >
      {children}
    </div>
  );
}

/**
 * The drawing surface. Mount it with `key={state.loadId}` so the view re-fits
 * whenever a new file is loaded.
 */
export function EditorCanvas({
  state,
  dispatch,
  tool,
  settings,
  selection,
  onSelect,
  ruler,
  onRuler,
  drawFrom,
  onDrawFrom,
  drawSide,
  drawLine,
  onDrawLine,
  drawJoint,
  onDrawJoint,
  partition,
  onNotice,
  onDragEnd,
  onDragging,
  analysis,
  layout,
  toolbar,
  partitions = false,
  ref,
}: Props) {
  const { doc, phase } = state;
  const faces = useMemo(() => computeFaces(doc), [doc]);
  const surfaces = useMemo(() => computeSurfaces(doc, faces), [doc, faces]);
  // The walls as they're edited: each of the flat's walls the block it was
  // drawn as, the ö.Walls joined into outlines.
  const shapes = useMemo(() => docShapes(doc), [doc]);
  // The walls as they stand, blocks that touch as one outline: what new
  // walls snap to and run up against.
  const outlines = useMemo(() => docOutlines(doc), [doc]);
  // The flat's walls that touch as one, whatever their kinds: where a new
  // wall may go, as drawing it checks.
  const together = useMemo(() => standing(shapes), [shapes]);
  // The walls whose bodies their shape's outline draws.
  const shaped = useMemo(
    () => new Set(shapes.flatMap((s) => s.wallIds)),
    [shapes],
  );
  // ö.Walls as building blocks: their runs of panels and their joints.
  const blocks = useMemo(
    () => shapes.map((s) => (s.group === PARTITIONS ? blocksIn(s) : null)),
    [shapes],
  );
  // Held, Alt swaps a panel for a joint instead of adding one.
  const [alt, setAlt] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const [initialBox] = useState(() => boundingBox(doc));
  const nav = useCanvasView(svgRef, initialBox);
  const { view } = nav;
  const [hover, setHover] = useState<Vec | null>(null);
  const [dragKind, setDragKind] = useState<Drag["kind"] | null>(null);
  // An aircon or fan being dragged, shown where it would go; kept on release,
  // so the airflow and rooms aren't worked out again on every move.
  /** The boundaries while one is dragged, until it's let go. */
  const [movingDividers, setMovingDividers] = useState<
    { a: Vec; b: Vec }[] | null
  >(null);
  const [movingAppliance, setMovingAppliance] = useState<{
    id: string;
    spot: ApplianceSpot;
  } | null>(null);
  const drag = useRef<Drag | null>(null);
  // Anything but panning changes the plan as it goes.
  const editing = dragKind !== null && dragKind !== "pan";
  useEffect(() => onDragging?.(editing), [editing, onDragging]);
  // Pressed on what's already selected: let go without dragging to deselect.
  const reclick = useRef(false);
  const spaceHeld = useRef(false);

  useEffect(() => {
    const isTyping = (e: KeyboardEvent) =>
      e.target instanceof HTMLElement &&
      (e.target.tagName === "INPUT" || e.target.isContentEditable);
    const down = (e: KeyboardEvent) => {
      if (e.code === "Space" && !isTyping(e)) {
        spaceHeld.current = true;
        e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") spaceHeld.current = false;
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  // Snapping reaches at least the shortest wall allowed, however far in you
  // zoom, so a click can't land a few millimetres from an existing point.
  const snapRadius = Math.max(SNAP_PX / view.k, minWallLength(doc));

  /** Drawing units for a length in mm, or 0 without a scale. */
  const unitsOf = (mm: number) =>
    doc.scale ? fromMetres(doc.scale, mm / 1000) : 0;
  /** Millimetres for a length in drawing units, or 0 without a scale. */
  const mmOf = (units: number) =>
    doc.scale ? toMetres(doc.scale, units) * 1000 : 0;
  /** A point a few mm along `axis` from `at`, in the middle across. */
  const probeAt = (axis: "x" | "y", at: number, across: number): Vec =>
    axis === "x" ? { x: at, y: across } : { x: across, y: at };
  /**
   * Where an ö.Wall's moving end stops, in drawing units: `length` from the
   * end that stays, with the building wall `ahead` that far off, if any.
   */
  const endStopAt = (
    ahead: number | null,
    length: number,
    fixedOnWall: boolean,
    typed: boolean,
    // A starter mounts on a building wall's tracks, not on another ö.Wall.
    takesStarter = true,
  ) => {
    const stop = resolveEnd({
      rawMm: mmOf(length),
      fixedOnWall,
      target: ahead === null ? null : { mm: mmOf(ahead), takesStarter },
      reachMm: typed ? TYPED_REACH_MM : mmOf(snapRadius),
      typed,
    });
    return {
      ...stop,
      units: stop.reached && ahead !== null ? ahead : unitsOf(stop.mm),
    };
  };
  /** The flat's own walls take any thickness. ö.Wall partitions are a set thickness. */
  const freeThickness = !partitions;
  // The thickness only counts for the start it was chosen at.
  const side = drawSide && drawSide.from === drawFrom ? drawSide.side : null;
  // Likewise the line, once its length is chosen.
  const line =
    !side && drawLine && drawLine.from === drawFrom ? drawLine.end : null;
  const joint =
    drawJoint && drawJoint.from === drawFrom ? drawJoint.spot : null;
  /** One 150 mm panel, in drawing units. */
  const panel = unitsOf(PANEL_STEP_MM);
  // The doc with the end cap a wall drawn from a free end would bring.
  const capped = useMemo(
    () => (joint?.cap ? withCap(doc, joint, panel) : null),
    [doc, joint, panel],
  );
  /** Why no wall comes out of the joint picked: its cap's reason, if it has one. */
  const noLeg = () =>
    capped && !capped.ok ? capped.error : "That wall has changed. Start again.";
  // ö.Walls only join each other through joints, so a new ö.Wall starts
  // from, and reaches, the flat's own walls; while checking the plan, any.
  const startShapes = freeThickness
    ? outlines
    : outlines.filter((s) => s.group !== PARTITIONS);

  /**
   * Where a new wall starts: a corner of a wall's outline, a point on one of
   * its faces (a click inside a wall picks its nearer face), or open floor.
   * Among `shapes`, by default those the wall in hand may start from.
   */
  const outlineSnap = (world: Vec, shapes = startShapes): Snap => {
    // Corners pull from further than faces: they're what walls join at.
    let corner: Vec | null = null;
    let cornerD = snapRadius * 1.5;
    for (const s of shapes) {
      for (const c of s.corners) {
        const d = dist(c.p, world);
        if (d <= cornerD) {
          corner = c.p;
          cornerD = d;
        }
      }
    }
    if (corner) return { point: corner, kind: "corner" };
    /** The nearest point on a face of `list`, within `radius`. */
    const nearestFace = (list: DocShape[], radius: number) => {
      let point: Vec | null = null;
      let best = radius;
      for (const s of list) {
        for (const f of s.faces) {
          const proj = projectOnSegment(world, f.a, f.b);
          if (proj.distance <= best) {
            point = proj.point;
            best = proj.distance;
          }
        }
      }
      return point;
    };
    const near = nearestFace(shapes, snapRadius);
    if (near) return { point: near, kind: "face" };
    const within = shapes.find((s) =>
      s.pieces.some(
        (p) =>
          world.x >= p.x0 &&
          world.x <= p.x1 &&
          world.y >= p.y0 &&
          world.y <= p.y1,
      ),
    );
    const inside = within && nearestFace([within], Infinity);
    return inside
      ? { point: inside, kind: "face" }
      : { point: world, kind: "none" };
  };

  /**
   * From a wall's corner, the point straight across on the wall facing it, the
   * way `toward` leans; null when there's none close enough.
   */
  const lineAcross = (corner: Vec, toward: Vec): Vec | null => {
    // Right on the corner there's no way to tell which way is meant.
    if (dist(corner, toward) < 4 / view.k) return null;
    const axis =
      Math.abs(toward.x - corner.x) >= Math.abs(toward.y - corner.y)
        ? "x"
        : "y";
    const cross = axis === "x" ? "y" : "x";
    const dir = toward[axis] < corner[axis] ? -1 : 1;
    const band = minWallLength(doc) / 4;
    const ahead = faceAhead(
      outlines,
      axis,
      corner[axis],
      dir,
      corner[cross] - band,
      corner[cross] + band,
    );
    // Shorter than a narrow doorway is a wall's own thickness or a sliver.
    const shortest = doc.scale ? unitsOf(500) : minWallLength(doc) * 3;
    if (ahead === null || ahead < shortest) return null;
    if (doc.scale && ahead > unitsOf(4000)) return null;
    const to = corner[axis] + dir * ahead;
    const lo = Math.min(corner[axis], to);
    const hi = Math.max(corner[axis], to);
    // Not a line down the side of a wall: that closes no gap.
    const alongAWall = outlines.some((s) =>
      s.faces.some(
        (f) =>
          f.axis === cross &&
          Math.abs(f.at - corner[cross]) <= band &&
          Math.min(f.to, hi) - Math.max(f.from, lo) > band,
      ),
    );
    // Nor one through a wall itself.
    const mid = { ...corner, [axis]: (lo + hi) / 2 };
    const inAWall = outlines.some((s) =>
      s.pieces.some(
        (p) => mid.x > p.x0 && mid.x < p.x1 && mid.y > p.y0 && mid.y < p.y1,
      ),
    );
    return alongAWall || inAWall ? null : { ...corner, [axis]: to };
  };

  /** The boundaries already drawn, and which way each runs. */
  const others = (analysis?.dividers ?? []).map((d, index) => ({
    ...d,
    index,
    axis: Math.abs(d.a.y - d.b.y) <= EPS ? ("x" as const) : ("y" as const),
  }));

  /**
   * How far straight ahead the nearest boundary is, going along `axis` from
   * `from` the way `dir` points; null when none crosses the way.
   */
  const boundaryAhead = (from: Vec, axis: "x" | "y", dir: 1 | -1) => {
    const cross = axis === "x" ? "y" : "x";
    let best: number | null = null;
    for (const d of others) {
      if (d.axis === axis) continue;
      const [lo, hi] = [d.a[cross], d.b[cross]].sort((p, q) => p - q);
      if (from[cross] < lo - EPS || from[cross] > hi + EPS) continue;
      const ahead = (d.a[axis] - from[axis]) * dir;
      if (ahead > EPS && (best === null || ahead < best)) best = ahead;
    }
    return best;
  };

  /**
   * How far straight ahead of `from` the first wall or boundary is, going
   * along `axis` the way `dir` points; null when there's none.
   */
  const stopAhead = (from: Vec, axis: "x" | "y", dir: 1 | -1) => {
    const cross = axis === "x" ? "y" : "x";
    const band = minWallLength(doc) / 4;
    const wall = faceAhead(
      outlines,
      axis,
      from[axis],
      dir,
      from[cross] - band,
      from[cross] + band,
    );
    const line = boundaryAhead(from, axis, dir);
    return wall === null ? line : line === null ? wall : Math.min(wall, line);
  };

  /**
   * Where a room boundary's point lands. It joins another boundary first (at
   * its end, then anywhere along it), then a wall's corner or face. An end
   * stays straight across or down from `from`, and where it reaches another
   * boundary near that one's end, that end moves to meet it: no stubs.
   */
  const dividerSnap = (world: Vec, from: Vec | null) => {
    const reach = snapRadius * 1.5;
    if (!from) {
      let end: Vec | null = null;
      let best = reach;
      for (const d of others) {
        for (const p of [d.a, d.b]) {
          if (dist(p, world) <= best) {
            end = p;
            best = dist(p, world);
          }
        }
      }
      if (end) return { point: end, kind: "node" as const, across: null };
      for (const d of others) {
        const proj = projectOnSegment(world, d.a, d.b);
        if (proj.distance <= snapRadius) {
          return { point: proj.point, kind: "face" as const, across: null };
        }
      }
      // Any wall, ö.Wall partitions and their joints included.
      const { point, kind } = outlineSnap(world, outlines);
      let across = kind === "corner" ? lineAcross(point, world) : null;
      // A boundary in the way, nearer than the facing wall, is where it stops.
      if (across) {
        const axis = across.x !== point.x ? "x" : "y";
        const dir = across[axis] > point[axis] ? 1 : -1;
        const near = boundaryAhead(point, axis, dir);
        if (near !== null && near < Math.abs(across[axis] - point[axis])) {
          across = { ...point, [axis]: point[axis] + dir * near };
        }
      }
      return { point, kind, across };
    }
    // Near another boundary's end dot, even a little off straight: the lines
    // square up to meet it, closing the gap.
    for (const d of others) {
      for (const dot of [d.a, d.b]) {
        if (dist(dot, world) > reach || dist(dot, from) <= EPS) continue;
        const gap = closeGap(analysis?.dividers ?? [], from, dot);
        if (gap) {
          return { point: gap.to, kind: "node" as const, across: null, gap };
        }
      }
    }
    const end = dividerEnd(from, world);
    const axis = end.y === from.y ? "x" : "y";
    const cross = axis === "x" ? "y" : "x";
    // Another boundary across the way, near the cursor.
    let met: { point: Vec; join?: DividerJoin } | null = null;
    let best = reach;
    for (const d of others) {
      if (d.axis === axis) continue;
      const at = { ...from, [axis]: d.a[axis] } as Vec;
      const gap = Math.abs(at[axis] - end[axis]);
      if (gap > best || dist(at, from) <= EPS) continue;
      const [lo, hi] = [d.a[cross], d.b[cross]].sort((p, q) => p - q);
      if (from[cross] < lo - snapRadius || from[cross] > hi + snapRadius) {
        continue;
      }
      // Near one of its ends: that end moves onto this line (an L corner).
      const nearEnd = (["a", "b"] as const).find(
        (k) => Math.abs(d[k][cross] - from[cross]) <= snapRadius,
      );
      best = gap;
      met = {
        point: at,
        join:
          nearEnd && dist(d[nearEnd], at) > EPS
            ? { index: d.index, end: nearEnd, to: at }
            : undefined,
      };
    }
    if (met) {
      return {
        point: met.point,
        kind: "node" as const,
        across: null,
        join: met.join,
      };
    }
    // The first wall or boundary straight ahead: an end near it, or past
    // it, lands right on it, so the line meets it square.
    const dir = end[axis] < from[axis] ? -1 : 1;
    const stop = stopAhead(from, axis, dir);
    const reached = (end[axis] - from[axis]) * dir;
    const onStop = stop !== null && reached >= stop - reach;
    return {
      point: onStop
        ? ({ ...from, [axis]: from[axis] + dir * stop } as Vec)
        : end,
      kind: onStop ? ("face" as const) : ("none" as const),
      across: null,
    };
  };

  /**
   * The wall the cursor would make from `from` with `s`: its length runs
   * across its thickness, toward the cursor. It reaches a face it comes
   * close to; otherwise ö.Walls keep to whole 150 mm panel steps and the
   * flat's walls to whole centimetres.
   */
  const rectAt = (from: Vec, s: WallSide, world: Vec, typed?: number) => {
    const along = s.axis === "x" ? "y" : "x";
    const off = world[along] - from[along];
    const dir = off < 0 ? -1 : 1;
    let length = typed ?? Math.abs(off);
    const t0 = from[s.axis];
    const t1 = t0 + s.sign * s.thickness;
    const [lo, hi] = t0 < t1 ? [t0, t1] : [t1, t0];
    let reached = false;
    let nearMiss: NearMiss | null = null;
    // An ö.Wall starting on a building wall can take a starter there.
    const startOnWall =
      !freeThickness &&
      !!doc.scale &&
      inBuildingWall(
        doc,
        probeAt(along, from[along] - dir * unitsOf(5), (t0 + t1) / 2),
      );
    if (!freeThickness && doc.scale) {
      // An ö.Wall: the same rules as every other way of setting its length.
      // A building wall ahead, or another ö.Wall, whichever is first.
      const wallAhead = faceAhead(startShapes, along, from[along], dir, lo, hi);
      const partAhead = faceAhead(
        outlines.filter((o) => o.group === PARTITIONS),
        along,
        from[along],
        dir,
        lo,
        hi,
      );
      const onPart =
        partAhead !== null && (wallAhead === null || partAhead < wallAhead);
      const stop = endStopAt(
        onPart ? partAhead : wallAhead,
        length,
        startOnWall,
        typed !== undefined,
        !onPart,
      );
      length = stop.units;
      reached = stop.reached;
      nearMiss = stop.nearMiss;
    } else if (typed === undefined) {
      // The flat's walls, or any before there's a scale: they reach any
      // face they come close to.
      let bestD = snapRadius;
      for (const shape of startShapes) {
        for (const f of shape.faces) {
          if (
            f.axis !== along ||
            Math.min(f.to, hi) - Math.max(f.from, lo) <= EPS
          ) {
            continue;
          }
          const reach = (f.at - from[along]) * dir;
          const d = Math.abs(reach - length);
          if (reach > EPS && d <= bestD) {
            length = reach;
            bestD = d;
            reached = true;
          }
        }
      }
      // Otherwise whole centimetres; a typed length stays exact.
      if (!reached && doc.scale) {
        const unit = unitsOf(10);
        length = Math.max(unit, Math.round(length / unit) * unit);
      }
    }
    const end = {
      [along]: from[along] + dir * length,
      [s.axis]: t1,
    } as unknown as Vec;
    return {
      rect: rectFrom(from, end),
      length,
      along,
      dir,
      reached,
      startOnWall,
      nearMiss,
    };
  };

  /** One step for the flat's walls: whole centimetres, or as drawn without a scale. */
  const cmStep = doc.scale ? unitsOf(10) : 0;
  const snapFaces = startShapes.flatMap((s) => s.faces);

  /**
   * The side already settled for the wall from `from`: set by a measurement,
   * or for an ö.Wall, whose thickness is set, wherever the cursor is. Such a
   * wall only needs its length.
   */
  const sideFor = (from: Vec, world: Vec): WallSide | null => {
    if (side || freeThickness) return side;
    const axis =
      Math.abs(world.x - from.x) >= Math.abs(world.y - from.y) ? "y" : "x";
    const sign = world[axis] < from[axis] ? -1 : 1;
    return { axis, sign, thickness: settings.thickness };
  };

  /**
   * The line of a flat's wall being drawn, from `from` toward the cursor: its
   * length, snapped to a corner, else a face, else whole centimetres.
   */
  const lineAt = (from: Vec, world: Vec, typed?: number) => {
    const l = lineEnd(from, world, {
      corners: startShapes.flatMap((s) => s.corners.map((c) => c.p)),
      faces: snapFaces,
      snapR: snapRadius,
      step: cmStep,
      typed,
    });
    return {
      ...l,
      reached: l.snap !== "none",
      startOnWall: false,
      nearMiss: null,
    };
  };

  /**
   * The box a drawn line makes toward the cursor: as thick as the cursor is
   * far out (lined up with a face beside it, else whole centimetres), or
   * `thickness` if typed.
   */
  const boxAt = (from: Vec, end: Vec, world: Vec, thickness?: number) => {
    const along =
      Math.abs(end.x - from.x) >= Math.abs(end.y - from.y) ? "x" : "y";
    const off = end[along] - from[along];
    const length = Math.abs(off);
    const picked = boxSide(
      from,
      { along, dir: off < 0 ? -1 : 1, length },
      world,
      {
        faces: snapFaces,
        snapR: snapRadius,
        step: cmStep,
        min: minWallLength(doc),
      },
    );
    const s = thickness === undefined ? picked : { ...picked, thickness };
    return { side: s, ...rectAt(from, s, end, length) };
  };

  /** The middle of the square just past a run's end: where its + sits. */
  const plusAt = (run: Rect, end: "lo" | "hi"): Vec => {
    const alongX = run.x1 - run.x0 >= run.y1 - run.y0;
    if (alongX) {
      const t = run.y1 - run.y0;
      return {
        x: end === "hi" ? run.x1 + t / 2 : run.x0 - t / 2,
        y: (run.y0 + run.y1) / 2,
      };
    }
    const t = run.x1 - run.x0;
    return {
      x: (run.x0 + run.x1) / 2,
      y: end === "hi" ? run.y1 + t / 2 : run.y0 - t / 2,
    };
  };

  /**
   * Every + on the ö.Walls: past each run's free end where an end cap fits;
   * and on each open side of a joint or cap, for a new wall out of it.
   */
  const pluses = useMemo(() => {
    if (freeThickness) return [];
    return shapes.flatMap((shape, shapeIndex) => {
      const b = blocks[shapeIndex];
      if (!b) return [];
      const ends = b.runs.flatMap((run) =>
        freeEnds(shapes, shape, run).flatMap((end) => {
          const alongX = run.x1 - run.x0 >= run.y1 - run.y0;
          const at = alongX
            ? end === "hi"
              ? run.x1
              : run.x0
            : end === "hi"
              ? run.y1
              : run.y0;
          const spot: StartSpot = {
            shapeIndex,
            run,
            at,
            mode: "insert",
            cap: true,
          };
          // No + where the cap would run into something.
          if (!withCap(doc, spot, panel).ok) return [];
          return [{ at: plusAt(run, end), spot }];
        }),
      );
      const sides = [...b.joints, ...b.caps].flatMap((joint) =>
        openSides(shapes, shape, joint).map((out) => {
          const t = joint.x1 - joint.x0;
          const mid = {
            x: (joint.x0 + joint.x1) / 2,
            y: (joint.y0 + joint.y1) / 2,
          };
          const spot: StartSpot = {
            shapeIndex,
            run: joint,
            at: 0,
            mode: "existing",
            out,
          };
          return {
            at: { ...mid, [out.axis]: mid[out.axis] + out.side * t } as Vec,
            spot,
          };
        }),
      );
      return [...ends, ...sides];
    });
  }, [shapes, blocks, freeThickness, doc, panel]);

  /**
   * Where a joint would go for the cursor: the + past a free end, or the
   * nearest whole panel along a run, counted from its fixed end.
   */
  const jointSpotAt = (world: Vec, onRuns = false): StartSpot | null => {
    if (freeThickness || !doc.scale || panel <= 0) return null;
    const mode = alt ? "replace" : "insert";
    let found: StartSpot | null = null;
    let bestD = snapRadius * 1.5;
    for (const plus of onRuns ? [] : pluses) {
      const d = dist(plus.at, world);
      if (d <= bestD) {
        // Alt on a run's +: swap its end panel for a joint instead of a cap.
        found =
          plus.spot.cap && alt
            ? { ...plus.spot, mode: "replace", cap: false }
            : plus.spot;
        bestD = d;
      }
    }
    if (found) return found;
    bestD = snapRadius;
    for (let shapeIndex = 0; shapeIndex < shapes.length; shapeIndex++) {
      for (const run of blocks[shapeIndex]?.runs ?? []) {
        const dx = Math.max(run.x0 - world.x, 0, world.x - run.x1);
        const dy = Math.max(run.y0 - world.y, 0, world.y - run.y1);
        const d = Math.hypot(dx, dy);
        if (d > bestD) continue;
        const axis = run.x1 - run.x0 >= run.y1 - run.y0 ? "x" : "y";
        const [lo, hi] = axis === "x" ? [run.x0, run.x1] : [run.y0, run.y1];
        const free = freeEnds(shapes, shapes[shapeIndex], run);
        // Whole panels from the end that stays put, after any starter there.
        const fromHi = !free.includes("hi") && free.includes("lo");
        const base = fromHi ? hi : lo;
        const cross = axis === "x" ? "y" : "x";
        const mid =
          cross === "x" ? (run.x0 + run.x1) / 2 : (run.y0 + run.y1) / 2;
        const onWall = inBuildingWall(
          doc,
          probeAt(axis, base + (fromHi ? 1 : -1) * unitsOf(5), mid),
        );
        const starter = onWall
          ? (planSpan(Math.round(mmOf(hi - lo)), 1).starters[0] ?? 0)
          : 0;
        const origin = base + (fromHi ? -1 : 1) * unitsOf(starter);
        const steps = Math.round((world[axis] - origin) / panel);
        const at = Math.max(lo, Math.min(hi, origin + steps * panel));
        found = { shapeIndex, run, at, mode };
        bestD = d;
      }
    }
    return found;
  };

  /**
   * An ö.Wall drawn to end on the side of another one: where it lands, then
   * the joint the target takes there, at the nearest panel step, with the new
   * wall leaving it. So the wall may slide along its start, by up to half a
   * panel, to line up. Null when it doesn't land on a run's side.
   */
  const ontoWall = (rect: Rect, length: number) => {
    if (freeThickness || !doc.scale) return null;
    for (let i = 0; i < shapes.length; i++) {
      const hit = landing(rect, blocks[i]?.runs ?? []);
      if (!hit) continue;
      const spot = jointSpotAt(hit.at, true);
      if (spot?.run !== hit.run) return null;
      const plan = planJoint(shapes, spot, panel, doc);
      return {
        spot,
        side: hit.side,
        length,
        plan,
        rect: plan.ok ? legFrom(plan, hit.side, length) : rect,
      };
    }
    return null;
  };

  /**
   * The wall out of a joint toward the cursor: the side of the run it's on,
   * and its length in whole panels, unless it reaches a face of the flat's.
   */
  const legAt = (spot: JointSpot, world: Vec, typed?: number) => {
    // Out of a joint or a free end, a wall may leave by any open side, the
    // one the cursor is toward, whichever + was clicked. A free end's cap
    // isn't in the doc yet: the wall is worked out against the doc with one.
    let at = spot;
    let within = shapes;
    let via: { cap: JointSpot; out: JointSide } | null = null;
    const joint = spot.cap
      ? capped?.ok
        ? {
            shapes: capped.shapes,
            shapeIndex: capped.shapeIndex,
            rect: capped.cap,
          }
        : null
      : spot.mode === "existing"
        ? { shapes, shapeIndex: spot.shapeIndex, rect: spot.run }
        : undefined;
    if (joint === null) return null;
    if (joint) {
      const { shapes: among, shapeIndex, rect } = joint;
      const out = sideToward(
        openSides(among, among[shapeIndex], rect),
        rect,
        world,
      );
      if (!out) return null;
      at = { shapeIndex, run: rect, at: 0, mode: "existing", out };
      within = among;
      if (spot.cap) via = { cap: spot, out };
    }
    const plan = planJoint(within, at, panel, doc);
    if (!plan.ok) return null;
    const cross = plan.axis === "x" ? "y" : "x";
    // Out of a joint that's already there, the side is the + clicked.
    const side: 1 | -1 =
      plan.side ?? (world[cross] < (plan.c0 + plan.c1) / 2 ? -1 : 1);
    const face = side > 0 ? plan.c1 : plan.c0;
    const [j0, j1] =
      plan.axis === "x"
        ? [plan.joint.x0, plan.joint.x1]
        : [plan.joint.y0, plan.joint.y1];
    // A joint takes no starter, so only the far end can have one: on a
    // building wall it reaches.
    const wallAhead = faceAhead(startShapes, cross, face, side, j0, j1);
    // Another ö.Wall ahead: the wall may end on it, and joins it there.
    const partAhead = faceAhead(
      shapes.filter((s, i) => i !== at.shapeIndex && s.group === PARTITIONS),
      cross,
      face,
      side,
      j0,
      j1,
    );
    const onPart =
      partAhead !== null && (wallAhead === null || partAhead < wallAhead);
    const stop = endStopAt(
      onPart ? partAhead : wallAhead,
      typed ?? Math.abs(world[cross] - face),
      false,
      typed !== undefined,
      !onPart,
    );
    const length = stop.units;
    return {
      plan,
      side,
      length,
      reached: stop.reached,
      nearMiss: stop.nearMiss,
      along: cross,
      rect: legFrom(plan, side, length),
      spot: at,
      via,
    };
  };

  /** Add a joint and the wall out of it. Returns why it couldn't, or null. */
  const placeLeg = (leg: {
    spot: JointSpot;
    side: 1 | -1;
    length: number;
    via: { cap: JointSpot; out: JointSide } | null;
  }) => {
    const { spot, side, length, via } = leg;
    // From a free end, the cap and the wall go in together, as one step.
    const op = via
      ? addCapWall(doc, via.cap, via.out, length, panel)
      : addJointWall(doc, spot, side, length, panel);
    if (!op.ok) return op.error;
    if (via)
      dispatch({ type: "cap-wall", spot: via.cap, out: via.out, length });
    else dispatch({ type: "joint-wall", spot, side, length });
    onDrawFrom(null);
    return null;
  };

  /** Add a drawn rectangle of wall. Returns why it couldn't, or null. */
  const placeRect = (rect: Rect) => {
    const origin = partitions ? "user" : "imported";
    const op = drawWall(doc, origin, rect);
    if (!op.ok) return op.error;
    dispatch({ type: "draw-wall", rect, origin });
    onDrawFrom(null);
    return null;
  };

  /** Place a drawn ö.Wall: a T joint on the wall it lands on, else as drawn. */
  const placeDrawn = (r: { rect: Rect; length: number }) => {
    const onto = ontoWall(r.rect, r.length);
    return onto ? placeLeg({ ...onto, via: null }) : placeRect(r.rect);
  };

  /** Take the next step of drawing a wall at `world`: start, length, thickness. */
  const drawStep = (world: Vec) => {
    if (!drawFrom) {
      // On an ö.Wall: a joint, which the new wall then leaves from.
      const spot = jointSpotAt(world);
      // A free end's + starts the wall like any joint: its cap goes in with it.
      if (spot) {
        const plan = planJoint(shapes, spot, panel, doc);
        if (!plan.ok) {
          onNotice(plan.error);
          return;
        }
        const from = {
          x: (plan.joint.x0 + plan.joint.x1) / 2,
          y: (plan.joint.y0 + plan.joint.y1) / 2,
        };
        onDrawFrom(from);
        onDrawJoint({ from, spot });
        return;
      }
      const s = outlineSnap(world);
      onDrawFrom({ x: s.point.x, y: s.point.y });
      return;
    }
    if (joint) {
      const leg = legAt(joint, world);
      const problem = leg ? placeLeg(leg) : noLeg();
      if (problem) onNotice(problem);
      return;
    }
    const settled = sideFor(drawFrom, world);
    if (settled) {
      if (dist(world, drawFrom) < EPS) return;
      const problem = placeDrawn(rectAt(drawFrom, settled, world));
      if (problem) onNotice(problem);
      return;
    }
    if (!line) {
      if (dist(world, drawFrom) < EPS) return;
      const l = lineAt(drawFrom, world);
      if (l.length > EPS) onDrawLine({ from: drawFrom, end: l.end });
      return;
    }
    const problem = placeRect(boxAt(drawFrom, line, world).rect);
    if (problem) onNotice(problem);
  };

  const snapAt = (world: Vec): Snap =>
    snapPoint(doc, world, snapRadius, {
      // Measuring can be taken along either face of a wall.
      faces: tool === "measure" || tool === "calibrate" ? faces : undefined,
    });

  /**
   * Face handles for a shape: every face of the flat's walls while they can
   * be changed; only the ends of ö.Walls, whose thickness is set.
   */
  const handlesFor = (shape: DocShape) => {
    if (isGroupLocked(phase, shape.group)) return [];
    const near = (a: number, b: number) => Math.abs(a - b) <= EPS;
    const endOf = (f: Face) =>
      shape.pieces.find((p) => {
        const w = p.x1 - p.x0;
        const h = p.y1 - p.y0;
        return f.axis === "x"
          ? w > h + EPS &&
              (near(p.x0, f.at) || near(p.x1, f.at)) &&
              near(f.from, p.y0) &&
              near(f.to, p.y1)
          : h > w + EPS &&
              (near(p.y0, f.at) || near(p.y1, f.at)) &&
              near(f.from, p.x0) &&
              near(f.to, p.x1);
      });
    const partition = shape.group.startsWith("user:");
    const { joints, caps } = blocksIn(shape);
    /** A piece's panels: its length, less any joint or cap inside it. */
    const panelsIn = (piece: Rect, axis: "x" | "y") => {
      const inside = [...joints, ...caps].filter(
        (j) =>
          j.x0 >= piece.x0 - EPS &&
          j.x1 <= piece.x1 + EPS &&
          j.y0 >= piece.y0 - EPS &&
          j.y1 <= piece.y1 + EPS,
      );
      const length = axis === "x" ? piece.x1 - piece.x0 : piece.y1 - piece.y0;
      return (
        length -
        inside.reduce(
          (sum, j) => sum + (axis === "x" ? j.x1 - j.x0 : j.y1 - j.y0),
          0,
        )
      );
    };
    /** Whether the end of a piece away from `face` is on a building wall. */
    const otherEndOnWall = (piece: Rect, face: Face) => {
      const [p0, p1] =
        face.axis === "x" ? [piece.x0, piece.x1] : [piece.y0, piece.y1];
      const atLo = Math.abs(face.at - p0) <= EPS;
      const past = atLo ? p1 + unitsOf(5) : p0 - unitsOf(5);
      return inBuildingWall(
        doc,
        probeAt(face.axis, past, (face.from + face.to) / 2),
      );
    };
    // A block's face lying against another block has no handle; one partly
    // against another has its handle on the part still in the open.
    const around = partition
      ? []
      : shapes.filter((s) => s !== shape).flatMap((s) => s.pieces);
    return shape.faces.flatMap((face) => {
      const piece = endOf(face);
      if (partition && !piece) return [];
      const open = partition
        ? [[face.from, face.to] as const]
        : uncovered(face, around);
      if (open.length === 0) return [];
      const [lo, hi] = open.reduce((p, q) =>
        q[1] - q[0] > p[1] - p[0] ? q : p,
      );
      const mid = (lo + hi) / 2;
      return [
        {
          face,
          at:
            face.axis === "x" ? { x: face.at, y: mid } : { x: mid, y: face.at },
          out: face.out,
          pieceLength: partition && piece ? panelsIn(piece, face.axis) : null,
          fixedOnWall: partition && piece ? otherEndOnWall(piece, face) : false,
          run: null as Rect | null,
        },
      ];
    });
  };

  /**
   * Handles on both long sides of an ö.Wall run that's on a joint: dragging
   * one moves the run and its joints across, so the walls on the other side
   * of the joints get longer or shorter, like pulling in one side of an L.
   * A run on no joint has none, as its thickness is set.
   */
  const sideHandles = (shape: DocShape, run: Rect) => {
    if (shape.group !== PARTITIONS || isGroupLocked(phase, shape.group)) {
      return [];
    }
    if (!blocksIn(shape).joints.some((j) => contact(j, run) === "edge")) {
      return [];
    }
    const along = run.x1 - run.x0 >= run.y1 - run.y0 ? "x" : "y";
    return ([-1, 1] as const).map((side) => {
      const face: Face =
        along === "x"
          ? {
              a: { x: run.x0, y: side < 0 ? run.y0 : run.y1 },
              b: { x: run.x1, y: side < 0 ? run.y0 : run.y1 },
              axis: "y",
              at: side < 0 ? run.y0 : run.y1,
              from: run.x0,
              to: run.x1,
              out: { x: 0, y: side },
            }
          : {
              a: { x: side < 0 ? run.x0 : run.x1, y: run.y0 },
              b: { x: side < 0 ? run.x0 : run.x1, y: run.y1 },
              axis: "x",
              at: side < 0 ? run.x0 : run.x1,
              from: run.y0,
              to: run.y1,
              out: { x: side, y: 0 },
            };
      return {
        face,
        at: { x: (face.a.x + face.b.x) / 2, y: (face.a.y + face.b.y) / 2 },
        out: face.out,
        pieceLength: null,
        fixedOnWall: false,
        run,
      };
    });
  };

  // The selected wall's piece and shape, and the handles on its faces.
  const selected =
    selection?.kind === "wall" ? pieceOfWall(doc, shapes, selection.id) : null;
  const handles =
    tool === "select" && selected
      ? [
          ...handlesFor(selected.shape),
          ...sideHandles(selected.shape, selected.piece),
        ]
      : [];

  /** Where a door panel fits on the partitions, while placing doors. */
  const slots = useMemo(() => {
    if (tool !== "door" || !doc.scale) return [];
    const width = fromMetres(doc.scale, OPENING_PANEL_MM / 1000);
    return doc.walls.flatMap((w) =>
      doorSlots(doc, w).map((offset) => ({ wallId: w.id, offset, width })),
    );
  }, [tool, doc]);

  /** The slot under the cursor, if any. */
  const slotAt = (world: Vec) =>
    slots.find((s) => {
      const wall = doc.walls.find((w) => w.id === s.wallId);
      const ends = wall && wallEnds(doc, wall);
      if (!ends) return false;
      const proj = projectOnSegment(world, ends[0], ends[1]);
      const at = proj.t * dist(ends[0], ends[1]);
      return (
        proj.distance <= 9 / view.k + EPS &&
        at >= s.offset - EPS &&
        at <= s.offset + s.width + EPS
      );
    });

  useImperativeHandle(ref, () => ({
    fit: () => nav.fit(boundingBox(doc)),
    zoomIn: () => nav.zoomBy(1.25),
    zoomOut: () => nav.zoomBy(0.8),
    placeWall: (lengthM) => {
      if (!drawFrom) return "Start the wall first.";
      if (!doc.scale) return "Set the scale to type sizes.";
      if (!hover || (!line && dist(drawFrom, hover) < EPS)) {
        return "Point the cursor the way the wall should go.";
      }
      const units = fromMetres(doc.scale, lengthM);
      if (joint) {
        // Snaps in legAt, like a wall drawn from anywhere else.
        const leg = legAt(joint, hover, units);
        return leg ? placeLeg(leg) : noLeg();
      }
      // Only the length is needed: the number places the wall.
      // An ö.Wall's typed length snaps in rectAt: whole panels, and a
      // starter where it starts on a building wall.
      const settled = sideFor(drawFrom, hover);
      if (settled) {
        return placeDrawn(rectAt(drawFrom, settled, hover, units));
      }
      // First the length: the line toward the cursor.
      if (!line) {
        onDrawLine({ from: drawFrom, end: lineAt(drawFrom, hover, units).end });
        return null;
      }
      // Then the thickness.
      if (units < minWallLength(doc)) return "That's too thin for a wall.";
      return placeRect(boxAt(drawFrom, line, hover, units).rect);
    },
    confirmStep: () => {
      if (tool === "wall" && hover) drawStep(hover);
    },
  }));

  const openingTool = tool === "door" || tool === "window";

  const startPan = (e: React.PointerEvent<SVGSVGElement>) => {
    drag.current = { kind: "pan", x: e.clientX, y: e.clientY, view };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragKind("pan");
  };

  /**
   * The ends of the selected opening, when it can be resized: doors and
   * windows from the floor plan, and ö.Wall glass, which snaps to the glass
   * panel widths. An ö.Wall door is one fixed 900 mm module.
   */
  const windowEnds = () => {
    const o =
      selection?.kind === "opening"
        ? doc.openings.find((x) => x.id === selection.id)
        : undefined;
    const wall = o && doc.walls.find((w) => w.id === o.wallId);
    if (!o || !wall || (wall.origin === "user" && o.type === "door")) {
      return null;
    }
    const a = wall && pointOnWall(doc, wall, o.offset);
    const b = wall && pointOnWall(doc, wall, o.offset + o.width);
    if (!a || !b) return null;
    return {
      id: o.id,
      start: { at: a.point, fixed: o.offset + o.width },
      end: { at: b.point, fixed: o.offset },
    };
  };
  /** The selected window's end under a point, if any. */
  const windowEndAt = (p: Vec) => {
    const w = windowEnds();
    if (!w) return null;
    const r = 9 / view.k;
    const hit = [w.start, w.end].find((e) => dist(e.at, p) <= r);
    return hit ? { id: w.id, fixed: hit.fixed } : null;
  };

  /** A boundary's end dot under `world`, if any. */
  const dividerEndAt = (world: Vec) => {
    const list = analysis?.dividers ?? [];
    for (let index = 0; index < list.length; index++) {
      for (const end of ["a", "b"] as const) {
        if (dist(list[index][end], world) <= 8 / view.k) return { index, end };
      }
    }
    return null;
  };

  /** The boundary within a few pixels of `world`, or -1. */
  const dividerAt = (world: Vec) =>
    (analysis?.dividers ?? []).findIndex(
      (d) => projectOnSegment(world, d.a, d.b).distance <= 6 / view.k,
    );

  /** The home's piece of furniture under a point, topmost first. */
  const pieceAt = (p: Vec) =>
    analysis?.pieces
      ? analysis.furniture.findLast((f) => f.id && inside(p, f.corners))
      : undefined;

  // The wall or opening under a point; none while the walls are hidden.
  const pick = (p: Vec) =>
    settings.showWalls ? hitTest(doc, p, view.k, { nodes: false }) : null;

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button === 1 || e.button === 2 || spaceHeld.current) {
      startPan(e);
      return;
    }
    if (e.button !== 0) return;
    const world = nav.toWorld(e.clientX, e.clientY);
    onNotice(null);

    // A layout being placed goes where the plan is clicked.
    if (layout) {
      layout.onPlace(world);
      return;
    }
    // With Select, a press on a piece of furniture picks it, to drag or delete.
    const piece = tool === "select" ? pieceAt(world) : undefined;
    if (piece?.id && piece.at && analysis?.pieces) {
      analysis.pieces.onPick(piece.id);
      drag.current = {
        kind: "piece",
        id: piece.id,
        grab: { x: world.x - piece.at.x, y: world.y - piece.at.y },
        started: false,
        x: e.clientX,
        y: e.clientY,
      };
      setDragKind("piece");
      return;
    }
    if (tool === "select") analysis?.pieces?.onPick(null);

    if (analysis?.pickRoom) {
      analysis.pickRoom(world);
      return;
    }
    if (analysis?.divider) {
      const { from } = analysis.divider;
      const s = dividerSnap(world, from);
      analysis.onDividerPoint(
        s.point,
        s.across ?? undefined,
        "join" in s ? s.join : undefined,
        // An end on a wall or another boundary closes the room.
        !!from && s.kind !== "none",
        "gap" in s ? s.gap : undefined,
      );
      return;
    }
    if (analysis?.placing) {
      const spot = analysis.placing.spotAt(world);
      if (spot) analysis.placing.onPlace(spot);
      else onNotice(analysis.placing.miss);
      return;
    }
    // Clicking anywhere else lets go of the aircon or fan.
    if (analysis?.appliances?.selected) analysis.appliances.onSelect(null);

    if (tool === "select") {
      // A press on a room boundary picks it, to delete it; dragging its line
      // or one of its end dots moves it.
      if (analysis?.onDividerSelect) {
        const end = dividerEndAt(world);
        const i = end?.index ?? dividerAt(world);
        analysis.onDividerSelect(i < 0 ? null : i);
        if (i >= 0) {
          analysis.onRoomClose();
          onSelect(null);
          if (analysis.onDividersChange) {
            drag.current = {
              kind: "divider",
              index: i,
              end: end?.end ?? null,
              origin: world,
              start: analysis.dividers,
              started: false,
            };
            setDragKind("divider");
          }
          return;
        }
      }
      // A face handle of the selected wall moves that face.
      const handle = handles.find(
        (h) => dist(h.at, world) <= HANDLE_PX / view.k,
      );
      // Pressing a wall, door or handle leaves the room card (empty floor is on release).
      if (analysis?.roomCard && (handle || pick(world))) {
        analysis.onRoomClose();
      }
      if (handle && selected) {
        reclick.current = false;
        const wall = doc.walls.find((w) => w.id === selection?.id);
        const ends = wall && wallEnds(doc, wall);
        drag.current = {
          kind: "face",
          shapeIndex: selected.index,
          face: handle.face,
          origin: world,
          startDoc: doc,
          selectedAt: ends
            ? {
                x: (ends[0].x + ends[1].x) / 2,
                y: (ends[0].y + ends[1].y) / 2,
              }
            : null,
          pieceLength: handle.pieceLength,
          fixedOnWall: handle.fixedOnWall,
          run: handle.run,
          started: false,
          warned: false,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragKind("face");
        return;
      }
      // The ends of a selected opening can be dragged to change its width.
      const end = windowEndAt(world);
      if (end) {
        reclick.current = false;
        drag.current = { kind: "opening-end", ...end, started: false };
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragKind("opening");
        return;
      }
      // Corners aren't dragged: walls change by their face handles.
      const hit = pick(world);
      reclick.current =
        !!hit && hit.kind === selection?.kind && hit.id === selection.id;
      onSelect(hit);
      // With a card open, a floor click only closes it.
      const cardOpen = analysis?.roomCard || analysis?.appliances?.card;
      if (!hit && analysis?.onEye && !cardOpen) {
        analysis.onEye(world);
        drag.current = { kind: "eye" };
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragKind("eye");
      } else if (!hit) {
        startPan(e);
        if (drag.current?.kind === "pan") drag.current.floor = true;
      } else if (hit.kind === "opening") {
        const opening = doc.openings.find((o) => o.id === hit.id);
        if (opening) {
          drag.current = { kind: "opening", id: hit.id, started: false };
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragKind("opening");
        }
      }
      return;
    }

    if (tool === "wall") {
      drawStep(world);
      return;
    }

    if (openingTool) {
      const slot = tool === "door" ? slotAt(world) : undefined;
      const near = slot ? null : nearestWall(doc, world, 14 / view.k);
      if (!slot && !near) return;
      const input = {
        wallId: slot ? slot.wallId : near!.wall.id,
        type: tool as "door" | "window",
        centre: slot ? slot.offset + slot.width / 2 : near!.along,
        width: defaultOpeningWidth(tool as "door" | "window", doc.scale),
      };
      const op = addOpening(doc, phase, input);
      if (!op.ok) {
        onNotice(op.error);
        return;
      }
      dispatch({
        type: "add-opening",
        wallId: input.wallId,
        openingType: input.type,
        centre: input.centre,
        width: input.width,
      });
      const created = op.doc.openings.at(-1);
      if (created) onSelect({ kind: "opening", id: created.id });
      return;
    }

    // measure and calibrate
    if (tool === "measure" && !doc.scale) {
      onNotice("Set the scale before measuring.");
      return;
    }
    const p = snapAt(world).point;
    onRuler(!ruler || ruler.b ? { a: p, b: null } : { a: ruler.a, b: p });
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const world = nav.toWorld(e.clientX, e.clientY);
    setHover(world);
    if (e.altKey !== alt) setAlt(e.altKey);
    analysis?.onHover?.(world);
    layout?.onMove(world);
    const d = drag.current;
    if (!d) return;

    if (d.kind === "piece") {
      if (
        !d.started &&
        Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_PX
      ) {
        return;
      }
      d.started = true;
      analysis?.pieces?.onMove(d.id, {
        x: world.x - d.grab.x,
        y: world.y - d.grab.y,
      });
    } else if (d.kind === "pan") {
      nav.setView({
        k: d.view.k,
        tx: d.view.tx + e.clientX - d.x,
        ty: d.view.ty + e.clientY - d.y,
      });
    } else if (d.kind === "eye") {
      analysis?.onEye?.(world);
    } else if (d.kind === "face") {
      moveFaceTo(d, world);
    } else if (d.kind === "divider") {
      if (!d.started && dist(world, d.origin) * view.k < DRAG_PX) return;
      d.started = true;
      setMovingDividers(dragDivider(d, world));
    } else if (d.kind === "appliance") {
      if (
        !d.started &&
        Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_PX
      ) {
        return;
      }
      d.started = true;
      // Where it can't go (an aircon away from any wall), it stays put.
      const spot = analysis?.appliances?.spotFor(d.id, world);
      if (spot) setMovingAppliance({ id: d.id, spot });
    } else if (d.kind === "opening-end") {
      const opening = doc.openings.find((o) => o.id === d.id);
      const wall = opening && doc.walls.find((w) => w.id === opening.wallId);
      const ends = wall && wallEnds(doc, wall);
      if (!ends) return;
      if (!d.started) {
        dispatch({ type: "checkpoint" });
        d.started = true;
      }
      const at =
        projectOnSegment(world, ends[0], ends[1]).t * dist(ends[0], ends[1]);
      dispatch({ type: "resize-opening", id: d.id, from: d.fixed, to: at });
    } else {
      const opening = doc.openings.find((o) => o.id === d.id);
      const wall = opening && doc.walls.find((w) => w.id === opening.wallId);
      const ends = wall && wallEnds(doc, wall);
      if (!opening || !ends) return;
      if (!d.started) {
        dispatch({ type: "checkpoint" });
        d.started = true;
      }
      const at =
        projectOnSegment(world, ends[0], ends[1]).t * dist(ends[0], ends[1]);
      dispatch({ type: "move-opening", id: d.id, centre: at });
    }
  };

  const endDrag = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    drag.current = null;
    // A click (not a pan) on empty floor closes the room card.
    if (
      e.type === "pointerup" &&
      d?.kind === "pan" &&
      d.floor &&
      Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4
    ) {
      analysis?.onRoomClose();
    }
    // A second click on the selection, not a drag, lets it go.
    if (reclick.current && e.type === "pointerup") {
      const moved = !!d && "started" in d && d.started;
      if (!moved) onSelect(null);
    }
    reclick.current = false;
    setDragKind(null);
    if (d?.kind === "divider") {
      if (d.started && e.type === "pointerup" && movingDividers) {
        analysis?.onDividersChange?.(movingDividers);
      }
      setMovingDividers(null);
    }
    if (d?.kind === "appliance") {
      if (d.started && e.type === "pointerup" && movingAppliance?.id === d.id) {
        analysis?.appliances?.onMove(d.id, movingAppliance.spot);
      }
      setMovingAppliance(null);
    }
    if (d && "started" in d && d.started) onDragEnd?.();
    // A click on empty floor, not a pan, picks what's there.
    if (
      d?.kind === "pan" &&
      d.floor &&
      e.type === "pointerup" &&
      Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_PX
    ) {
      analysis?.onFloor?.(nav.toWorld(e.clientX, e.clientY));
    }
    // A moved wall may have new ids: select the piece where it was.
    if (d?.kind === "face" && d.started && d.selectedAt) {
      const at = {
        x: d.selectedAt.x + (d.slid?.x ?? 0),
        y: d.selectedAt.y + (d.slid?.y ?? 0),
      };
      const nodes = new Map(doc.nodes.map((n) => [n.id, n]));
      const nearest = doc.walls
        .map((w) => {
          const a = nodes.get(w.from);
          const b = nodes.get(w.to);
          if (!a || !b) return null;
          return {
            id: w.id,
            d: projectOnSegment(at, a, b).distance,
          };
        })
        .filter((w) => !!w)
        .sort((p, q) => p.d - q.d)[0];
      if (nearest) onSelect({ kind: "wall", id: nearest.id });
    }
  };

  /**
   * The boundaries with the dragged one following the cursor. By an end, it
   * stretches along its line, stopping on the first wall or boundary ahead
   * it comes near; by its line, it slides across, landing on a wall face or
   * boundary running alongside that it comes near.
   */
  const dragDivider = (d: Extract<Drag, { kind: "divider" }>, world: Vec) => {
    const line = d.start[d.index];
    const axis = runsAlong(line);
    const cross = axis === "x" ? "y" : "x";
    const reach = snapRadius * 1.5;
    if (d.end) {
      const fixed = line[d.end === "a" ? "b" : "a"];
      const dir = world[axis] < fixed[axis] ? -1 : 1;
      const stop = stopAhead(fixed, axis, dir);
      const reached = (world[axis] - fixed[axis]) * dir;
      const to =
        stop !== null && Math.abs(reached - stop) <= reach
          ? fixed[axis] + dir * stop
          : world[axis];
      return stretchDivider(d.start, d.index, d.end, {
        ...line[d.end],
        [axis]: to,
      });
    }
    let at = line.a[cross] + world[cross] - d.origin[cross];
    const [lo, hi] = [line.a[axis], line.b[axis]].sort((p, q) => p - q);
    let best = snapRadius;
    const alongside = [
      ...outlines.flatMap((sh) => sh.faces).filter((f) => f.axis === cross),
      ...d.start
        .filter((e, j) => j !== d.index && runsAlong(e) === axis)
        .map((e) => ({
          at: e.a[cross],
          from: Math.min(e.a[axis], e.b[axis]),
          to: Math.max(e.a[axis], e.b[axis]),
        })),
    ];
    let snapped = at;
    for (const f of alongside) {
      if (Math.min(f.to, hi) - Math.max(f.from, lo) <= EPS) continue;
      if (Math.abs(f.at - at) <= best) {
        best = Math.abs(f.at - at);
        snapped = f.at;
      }
    }
    at = snapped;
    return moveDivider(d.start, d.index, at - line.a[cross]);
  };

  /**
   * Move the dragged face to follow the cursor, along the way it faces. An
   * ö.Wall's end keeps its piece to whole 150 mm panel steps; the flat's
   * walls move in whole centimetres.
   */
  const moveFaceTo = (d: Extract<Drag, { kind: "face" }>, world: Vec) => {
    const raw =
      (world.x - d.origin.x) * d.face.out.x +
      (world.y - d.origin.y) * d.face.out.y;
    if (!d.started && Math.abs(raw) * view.k < 3) return;
    let by = raw;
    const sign = d.face.out.x + d.face.out.y;
    if (d.run) {
      // An ö.Wall run moving across: the walls it pulls stay buildable.
      const snapped = slideBy(d.startDoc, d.shapeIndex, d.run, raw * sign);
      if (snapped === null) {
        if (!d.warned) onNotice("The walls it pulls can't be built there.");
        d.warned = true;
        return;
      }
      by = snapped * sign;
    } else if (doc.scale) {
      if (d.pieceLength !== null) {
        // An ö.Wall's end: the same rules as every other way of setting
        // its length, measured from the end that stays.
        const fixedAt = d.face.at - sign * d.pieceLength;
        const stop = endStopAt(
          faceAhead(
            startShapes,
            d.face.axis,
            fixedAt,
            sign > 0 ? 1 : -1,
            d.face.from,
            d.face.to,
          ),
          d.pieceLength + raw,
          d.fixedOnWall,
          false,
        );
        by = stop.units - d.pieceLength;
        // Why it won't reach the wall it's close to: said once it's moved.
        d.missed = stop.nearMiss ? nearMissText(stop.nearMiss) : null;
      } else {
        const unit = unitsOf(10);
        by = Math.round(raw / unit) * unit;
      }
    }
    const op = d.run
      ? slideRun(d.startDoc, phase, d.shapeIndex, d.run, by * sign)
      : moveShapeFace(d.startDoc, phase, d.shapeIndex, d.face, by);
    if (!op.ok) {
      if (!d.warned) onNotice(op.error);
      d.warned = true;
      return;
    }
    if (!d.started) {
      dispatch({ type: "checkpoint" });
      d.started = true;
    }
    dispatch({
      type: "apply-walls",
      walls: op.doc.walls,
      nodes: op.doc.nodes,
      openings: op.doc.openings,
      live: true,
    });
    if (d.run) d.slid = { x: d.face.out.x * by, y: d.face.out.y * by };
    d.warned = false;
    // It moved: any refusal is over, but a near miss still holds.
    onNotice(d.missed ?? null);
  };

  // ---- what to draw on top of the document
  const hovered =
    tool === "select" && hover && dragKind === null && !analysis?.placing
      ? pick(hover)
      : null;
  // Where the aircon being added would go. Fans never preview on hover.
  const hoverSpot =
    analysis?.placing && hover && dragKind === null
      ? analysis.placing.spotAt(hover)
      : null;
  const applianceGhost = hoverSpot?.type === "aircon" ? hoverSpot : null;
  const snap =
    hover && (tool === "measure" || tool === "calibrate")
      ? snapAt(hover)
      : null;
  const marker = snap;
  // The piece of wall under the cursor, outlined before it's clicked.
  const hoveredPiece =
    hovered?.kind === "wall" && hovered.id !== selection?.id
      ? pieceOfWall(doc, shapes, hovered.id)
      : null;

  let openingGhost: {
    opening: {
      wallId: string;
      type: "door" | "window";
      offset: number;
      width: number;
    };
    valid: boolean;
  } | null = null;
  // Over a slot, the slot itself shows where the door goes.
  if (openingTool && hover && !(tool === "door" && slotAt(hover))) {
    const near = nearestWall(doc, hover, 14 / view.k);
    if (near) {
      const type = tool as "door" | "window";
      const width = defaultOpeningWidth(type, doc.scale);
      // Shown where a click would put it, at the width it would get.
      const op = addOpening(doc, phase, {
        wallId: near.wall.id,
        type,
        centre: near.along,
        width,
      });
      const made = op.ok ? op.doc.openings.at(-1) : undefined;
      openingGhost = {
        opening: {
          wallId: near.wall.id,
          type,
          offset: made ? made.offset : Math.max(0, near.along - width / 2),
          width: made ? made.width : width,
        },
        valid: !!made,
      };
    }
  }

  const selectedWall = selection?.kind === "wall" ? selection.id : undefined;
  const selectedOpening =
    selection?.kind === "opening"
      ? doc.openings.find((o) => o.id === selection.id)
      : undefined;
  const k = view.k;
  const scale = doc.scale;
  const mm = (units: number) =>
    scale ? formatMm(toMetres(scale, units)) : undefined;

  // The wall being drawn, at the step it's at: where it would start, its
  // line (its length), or the whole rectangle it would make.
  const startSpot =
    tool === "wall" && hover && !drawFrom ? jointSpotAt(hover) : null;
  const startPlan = startSpot && planJoint(shapes, startSpot, panel, doc);
  const settledSide = drawFrom && hover ? sideFor(drawFrom, hover) : null;
  const wallDraft =
    tool !== "wall" || !hover || startSpot
      ? null
      : !drawFrom
        ? { step: "start" as const, snap: outlineSnap(hover) }
        : joint
          ? (() => {
              const leg = legAt(joint, hover);
              return leg && { step: "leg" as const, ...leg };
            })()
          : settledSide
            ? (() => {
                const r = rectAt(drawFrom, settledSide, hover);
                return {
                  step: "length" as const,
                  ...r,
                  onto: ontoWall(r.rect, r.length),
                };
              })()
            : !line
              ? { step: "line" as const, ...lineAt(drawFrom, hover) }
              : { step: "thickness" as const, ...boxAt(drawFrom, line, hover) };
  // The joint the cursor would put in, or the one being drawn from.
  const onto = wallDraft?.step === "length" ? wallDraft.onto : null;
  const draftJoint = startPlan?.ok
    ? startPlan.joint
    : wallDraft?.step === "leg"
      ? wallDraft.plan.joint
      : onto?.plan.ok
        ? onto.plan.joint
        : null;
  const draftRect =
    wallDraft?.step === "length" ||
    wallDraft?.step === "leg" ||
    wallDraft?.step === "thickness"
      ? (onto?.rect ?? wallDraft.rect)
      : null;
  /**
   * The starters an ö.Wall being drawn would have, for its length label:
   * one at each end on a building wall that needs one.
   */
  const startersLabel = (draft: {
    length: number;
    reached: boolean;
    startOnWall?: boolean;
  }) => {
    if (freeThickness || !doc.scale) return "";
    const ends = Number(!!draft.startOnWall) + Number(draft.reached);
    const { starters, gapMm } = planSpan(Math.round(mmOf(draft.length)), ends);
    if (gapMm > 0 || !starters.length) return "";
    return ` · starter${starters.length > 1 ? "s" : ""} ${starters.join(" + ")} mm`;
  };
  /** A drawn wall's live length, with where it ends and any starters. */
  const lengthLabel = (draft: {
    length: number;
    reached: boolean;
    startOnWall?: boolean;
    nearMiss: NearMiss | null;
  }) =>
    `${mm(draft.length)}${draft.reached ? " to wall" : ""}${startersLabel(draft)}${draft.nearMiss ? ` · ${nearMissLabel(draft.nearMiss)}` : ""}`;
  const draftValid = onto
    ? addJointWall(doc, onto.spot, onto.side, onto.length, panel).ok
    : (wallDraft?.step === "length" || wallDraft?.step === "thickness") &&
        draftRect
      ? !checkPlacement([draftRect], together)
      : wallDraft?.step === "leg" && joint
        ? (wallDraft.via
            ? addCapWall(
                doc,
                wallDraft.via.cap,
                wallDraft.via.out,
                wallDraft.length,
                panel,
              )
            : addJointWall(
                doc,
                wallDraft.spot,
                wallDraft.side,
                wallDraft.length,
                panel,
              )
          ).ok
        : true;
  // Drawn the wrong way. A flat's wall: the box turned back over the wall its
  // line starts on. An ö.Wall, a set thickness so drawn in one step: it heads
  // into the building wall it starts on. Its length stops at that wall's far
  // face, so the box is taken out to the cursor instead. The start then moves
  // past that wall, at once.
  const wrongWay: { end: Vec; box: Rect } | null =
    draftValid || !drawFrom || !wallDraft
      ? null
      : wallDraft.step === "thickness" && line
        ? { end: line, box: wallDraft.rect }
        : wallDraft.step === "length" && !freeThickness && hover
          ? (() => {
              const { rect } = wallDraft;
              const along = wallDraft.along === "x" ? "x" : "y";
              const end = { ...drawFrom, [along]: hover[along] } as Vec;
              const lo = Math.min(drawFrom[along], end[along]);
              const hi = Math.max(drawFrom[along], end[along]);
              const box =
                along === "x"
                  ? { ...rect, x0: lo, x1: hi }
                  : { ...rect, y0: lo, y1: hi };
              return { end, box };
            })()
          : null;
  const startPieces = outlines.flatMap((s) => s.pieces);
  // The line pulled across the wall it starts on: its start goes to the far
  // face as soon as the cursor is clear of it.
  const acrossStart =
    wallDraft?.step === "line" && drawFrom && hover
      ? startAcrossWall(
          drawFrom,
          { ...drawFrom, [wallDraft.along]: hover[wallDraft.along] } as Vec,
          startPieces,
          minWallLength(doc),
        )
      : null;
  const pastStart =
    acrossStart ??
    (wrongWay && drawFrom
      ? startPastWall(
          drawFrom,
          wrongWay.end,
          wrongWay.box,
          startPieces,
          minWallLength(doc),
        )
      : null);
  const wrongWayKey =
    pastStart && drawFrom
      ? `${drawFrom.x},${drawFrom.y}>${pastStart.x},${pastStart.y}`
      : null;
  const moveStart = useRef<(() => void) | null>(null);
  useEffect(() => {
    moveStart.current = pastStart
      ? () => {
          const from = { x: pastStart.x, y: pastStart.y };
          onDrawFrom(from);
          // A flat's wall keeps its line; an ö.Wall only had its start.
          if (line) onDrawLine({ from, end: line });
        }
      : null;
  });
  useEffect(() => {
    if (wrongWayKey) moveStart.current?.();
  }, [wrongWayKey]);

  // A measurement along a face is drawn just off it, into the room.
  const rulerEnd = ruler ? (ruler.b ?? snap?.point ?? ruler.a) : null;
  const rulerLine =
    ruler && rulerEnd && dist(ruler.a, rulerEnd) > EPS
      ? lineThrough(doc, faces, ruler.a, rulerEnd)
      : null;
  const rulerAway =
    rulerLine && rulerLine.along !== "centre"
      ? facingVector(rulerLine.along)
      : undefined;
  const reference = doc.scale?.reference;
  const referenceAway =
    reference?.along && reference.along !== "centre"
      ? facingVector(reference.along)
      : undefined;
  // The boundary under the cursor, to pick it.
  const overDivider =
    tool === "select" &&
    hover &&
    dragKind === null &&
    !analysis?.divider &&
    analysis?.onDividerSelect
      ? dividerAt(hover)
      : -1;
  const overPiece =
    tool === "select" && !!hover && dragKind === null && !!pieceAt(hover);
  const cursor =
    dragKind === "pan" ||
    dragKind === "appliance" ||
    dragKind === "divider" ||
    dragKind === "piece"
      ? "cursor-grabbing"
      : layout
        ? "cursor-copy"
        : overPiece
          ? "cursor-grab"
          : overDivider >= 0
            ? "cursor-move"
            : tool === "select" &&
                !analysis?.divider &&
                !analysis?.pickRoom &&
                !analysis?.placing
              ? "cursor-default"
              : "cursor-crosshair";

  // Room labels: hidden while placing an aircon or fan, so any spot can be
  // clicked, and moved off any aircon or fan they'd cover.
  const keepOut = analysis?.appliances
    ? (doc.appliances ?? []).flatMap((a) => applianceBadge(a, k).keepOut)
    : [];
  const roomSpots = analysis?.placing
    ? []
    : (analysis?.rooms ?? []).map((r, index) => {
        const { w, h } = roomLabelSize(r.name, r.status, k);
        const at = keepOut.length
          ? labelClearOf(r.at, w, h, keepOut, 3 / k)
          : r.at;
        return { ...r, at, h, index };
      });
  // The toolbar's height, so the card stays above it.
  const dockRef = useRef<HTMLDivElement>(null);
  const [dockH, setDockH] = useState(0);
  useLayoutEffect(() => {
    const el = dockRef.current;
    if (!el) return;
    const measure = () => setDockH(el.offsetHeight + 12);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const divHover =
    analysis?.divider && hover
      ? dividerSnap(hover, analysis.divider.from)
      : null;
  const cardSpot = analysis?.roomCard
    ? roomSpots.find((r) => r.selected)
    : undefined;

  // Beside the selected aircon or fan, and out of the way while it's dragged.
  const picked = analysis?.appliances?.card
    ? doc.appliances?.find((a) => a.id === analysis.appliances?.selected)
    : undefined;
  const pickedAt =
    picked && !movingAppliance ? applianceBadge(picked, k).c : null;

  // 100% is the whole plan fitted to the canvas.
  const fitK = fitView(boundingBox(doc), nav.size, padFor(nav.right)).k;
  const zoomLevel = k / fitK;

  return (
    <div className="relative size-full">
      <svg
        ref={svgRef}
        // Runs past the plan's box to the screen's edges, under the floating panel.
        className={`absolute -top-22 -left-4 h-[calc(100%+10.5rem)] w-[calc(100%+1rem+var(--side-panel-inset,0px))] touch-none select-none ${cursor}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        // While drawing, keep aiming where the cursor left, so a length can be typed.
        onPointerLeave={() => !(tool === "wall" && drawFrom) && setHover(null)}
        onContextMenu={(e) => e.preventDefault()}
        aria-label="Floor plan canvas"
      >
        <g transform={`translate(${view.tx} ${view.ty}) scale(${view.k})`}>
          {doc.underlay && settings.showUnderlay && (
            <image
              href={doc.underlay.src}
              x={0}
              y={0}
              width={doc.underlay.width}
              height={doc.underlay.height}
              opacity={doc.underlay.opacity}
              preserveAspectRatio="none"
              pointerEvents="none"
            />
          )}
          {analysis?.field && (
            <FieldOverlay
              doc={doc}
              field={analysis.field}
              lo={analysis.range?.[0]}
              hi={analysis.range?.[1]}
              scale={analysis.scale}
              blues={analysis.blues}
            />
          )}

          {/* Layout suggestions sit above the floor plan and under the walls. */}
          {analysis?.furniture.map((f, i) => (
            <FurniturePiece key={`f${i}`} {...f} k={k} />
          ))}
          {layout?.pieces.map((f, i) => (
            <FurniturePiece key={`l${i}`} {...f} k={k} />
          ))}
          {/* One group, so overlapping wall pieces fade as one shape. */}
          {settings.showWalls && (
            <g opacity={settings.wallOpacity}>
              <WallOutlines doc={doc} shapes={shapes} k={k} />
              {doc.walls.map((w) => (
                <WallShape
                  key={w.id}
                  doc={doc}
                  wall={w}
                  faces={faces.get(w.id)}
                  phase={phase}
                  k={k}
                  highlight={null}
                  inShape={shaped.has(w.id)}
                />
              ))}
            </g>
          )}
          {/* The whole straight piece of wall, not just one stretch of it. */}
          {hoveredPiece && (
            <PieceOutline
              rect={hoveredPiece.piece}
              selected={false}
              k={view.k}
            />
          )}
          {selected && (
            <PieceOutline rect={selected.piece} selected k={view.k} />
          )}
          {settings.showWalls && (
            <g opacity={settings.wallOpacity}>
              {doc.openings.map((o) => (
                <OpeningShape
                  key={o.id}
                  doc={doc}
                  opening={o}
                  phase={phase}
                  k={k}
                  highlight={
                    o.id === selectedOpening?.id
                      ? "selected"
                      : hovered?.kind === "opening" && hovered.id === o.id
                        ? "hover"
                        : null
                  }
                />
              ))}
            </g>
          )}
          {analysis?.eye && (
            <IsovistShape
              doc={doc}
              isovist={analysis.isovist}
              eye={analysis.eye}
              k={k}
            />
          )}
          {analysis?.ideaRoom && (
            <FieldOverlay
              doc={doc}
              field={analysis.ideaRoom.field}
              tint={IDEA_TINT}
            />
          )}
          {analysis?.arrows && <FlowArrows doc={doc} field={analysis.arrows} />}
          {analysis?.preview && (
            <SuggestionPreview
              add={analysis.preview.add}
              remove={analysis.preview.remove}
              k={k}
            />
          )}
          {analysis?.rejected.map((d, i) => (
            <RejectedLine
              key={`r${i}`}
              a={d.a}
              b={d.b}
              reason={d.reason}
              k={k}
            />
          ))}
          {analysis?.preview?.dividers.map((d, i) => (
            <DividerLine key={`p${i}`} a={d.a} b={d.b} k={k} ghost />
          ))}
          {(
            movingDividers ??
            (divHover && "gap" in divHover ? divHover.gap?.dividers : null) ??
            analysis?.dividers
          )?.map((d, i) => (
            <DividerLine
              key={i}
              a={d.a}
              b={d.b}
              k={k}
              active={analysis?.activeDivider === i}
              hovered={overDivider === i}
            />
          ))}
          {analysis?.onDividerDelete &&
            analysis.activeDivider != null &&
            !movingDividers &&
            analysis.dividers[analysis.activeDivider] && (
              <DividerDelete
                a={analysis.dividers[analysis.activeDivider].a}
                b={analysis.dividers[analysis.activeDivider].b}
                k={k}
                onDelete={() =>
                  analysis.onDividerDelete?.(analysis.activeDivider!)
                }
              />
            )}
          {divHover && analysis?.divider && (
            <>
              {analysis.divider.from ? (
                <DividerLine
                  a={
                    "gap" in divHover && divHover.gap
                      ? divHover.gap.from
                      : analysis.divider.from
                  }
                  b={divHover.point}
                  k={k}
                  ghost
                />
              ) : (
                divHover.across && (
                  <DividerLine
                    a={divHover.point}
                    b={divHover.across}
                    k={k}
                    ghost
                  />
                )
              )}
              <SnapMarker at={divHover.point} kind={divHover.kind} k={k} />
            </>
          )}
          {analysis?.ideaRoom && (
            <RoomLabel
              at={analysis.ideaRoom.at}
              name={analysis.ideaRoom.name}
              status={null}
              selected
              k={k}
            />
          )}
          {roomSpots.map(({ index, name, at, status, selected }) => (
            <RoomLabel
              key={index}
              name={name}
              at={at}
              status={status}
              selected={selected}
              k={k}
              onSelect={() =>
                selected ? analysis?.onRoomClose() : analysis?.onRoom(index)
              }
            />
          ))}
          {analysis?.appliances &&
            doc.appliances?.map((a) => (
              <ApplianceMarker
                key={a.id}
                doc={doc}
                appliance={
                  movingAppliance?.id === a.id
                    ? {
                        ...a,
                        x: movingAppliance.spot.x,
                        y: movingAppliance.spot.y,
                        facing: movingAppliance.spot.facing,
                      }
                    : a
                }
                k={k}
                selected={analysis.appliances?.selected === a.id}
                onOpen={() => analysis.appliances?.onSelect(a.id)}
                onPress={(e) => {
                  analysis.appliances?.onSelect(a.id);
                  drag.current = {
                    kind: "appliance",
                    id: a.id,
                    started: false,
                    x: e.clientX,
                    y: e.clientY,
                  };
                  svgRef.current?.setPointerCapture(e.pointerId);
                  setDragKind("appliance");
                }}
              />
            ))}
          {analysis?.suggestions?.list.map((s) => (
            <SuggestionGhost
              key={s.id}
              doc={doc}
              suggestion={s}
              k={k}
              onAccept={() => analysis.suggestions?.onAccept(s)}
              onIgnore={() => analysis.suggestions?.onIgnore(s.id)}
            />
          ))}
          {applianceGhost && (
            <ApplianceMarker doc={doc} appliance={applianceGhost} k={k} ghost />
          )}
          {/* Corners: where new walls start, and the selected wall's shape. */}
          {tool === "wall" && (
            <CornerDots corners={startShapes.flatMap((s) => s.corners)} k={k} />
          )}
          {/* ö.Wall joints: the 90° adaptors and T joints between runs. */}
          <JointSquares
            joints={blocks.flatMap((b) => [
              ...(b?.joints ?? []),
              ...(b?.caps ?? []),
            ])}
            k={k}
          />
          {tool === "wall" && !drawFrom && (
            <JointPlus
              at={separated(
                pluses.map((p) => p.at),
                hover,
                12 / k,
              )}
              k={k}
            />
          )}
          {tool === "select" && selected && (
            <CornerDots corners={selected.shape.corners} k={k} />
          )}
          {handles.length > 0 && (
            <FaceHandles
              handles={handles.map((h) => ({ ...h, move: !!h.run }))}
              active={
                hover
                  ? handles.findIndex((h) => dist(h.at, hover) <= HANDLE_PX / k)
                  : undefined
              }
              k={k}
            />
          )}

          {slots.length > 0 && <DoorSlots doc={doc} slots={slots} k={k} />}

          {settings.showDimensions && (
            <SurfaceDimensions doc={doc} surfaces={surfaces} k={k} />
          )}
          {selectedWall && dragKind !== "face" && (
            <FaceDimensions
              doc={doc}
              wallId={selectedWall}
              faces={faces.get(selectedWall)}
              k={k}
            />
          )}
          {/* Handles to drag a selected window wider or narrower. */}
          {(() => {
            const w = tool === "select" ? windowEnds() : null;
            return (
              w &&
              [w.start, w.end].map((e, i) => (
                <circle
                  key={i}
                  cx={e.at.x}
                  cy={e.at.y}
                  r={5 / k}
                  strokeWidth={1.5 / k}
                  className="cursor-ew-resize fill-card stroke-primary"
                />
              ))
            );
          })()}
          {selectedOpening && dragKind !== "opening" && (
            <OpeningDimensions
              doc={doc}
              opening={selectedOpening}
              span={(() => {
                const wall = doc.walls.find(
                  (w) => w.id === selectedOpening.wallId,
                );
                return wall ? builtSpan(doc, wall) : { start: 0, end: 0 };
              })()}
              k={k}
            />
          )}

          {(tool === "measure" || tool === "calibrate") &&
            !ruler &&
            doc.scale?.reference && (
              <DimensionLine
                a={doc.scale.reference.a}
                b={doc.scale.reference.b}
                k={k}
                muted
                away={referenceAway}
                gap={referenceAway ? 18 / k : 0}
                label={`Scale set here: ${formatMm(doc.scale.reference.lengthM)}`}
              />
            )}

          {draftRect && (
            <>
              <RectGhost rect={draftRect} valid={draftValid} k={k} />
              {(wallDraft?.step === "length" || wallDraft?.step === "leg") &&
                scale && (
                  <DimensionLine
                    a={
                      wallDraft.along === "y"
                        ? { x: draftRect.x1, y: draftRect.y0 }
                        : { x: draftRect.x0, y: draftRect.y1 }
                    }
                    b={{ x: draftRect.x1, y: draftRect.y1 }}
                    k={k}
                    label={lengthLabel(wallDraft)}
                    away={
                      wallDraft.along === "y" ? { x: 1, y: 0 } : { x: 0, y: 1 }
                    }
                    gap={12 / k}
                  />
                )}
              {wallDraft?.step === "thickness" && scale && (
                <DimensionLine
                  a={drawFrom!}
                  b={{
                    ...drawFrom!,
                    [wallDraft.side.axis]:
                      drawFrom![wallDraft.side.axis] +
                      wallDraft.side.sign * wallDraft.side.thickness,
                  }}
                  k={k}
                  label={`${mm(wallDraft.side.thickness)} thick`}
                  away={
                    wallDraft.side.axis === "x"
                      ? { x: 0, y: -1 }
                      : { x: -1, y: 0 }
                  }
                  gap={12 / k}
                />
              )}
            </>
          )}
          {draftJoint && (
            <RectGhost
              rect={draftJoint}
              valid={startPlan ? startPlan.ok : draftValid}
              k={k}
            />
          )}
          {startPlan && !startPlan.ok && startSpot && (
            <RectGhost rect={startSpot.run} valid={false} k={k} />
          )}
          {wallDraft?.step === "line" && drawFrom && (
            <>
              <line
                x1={drawFrom.x}
                y1={drawFrom.y}
                x2={wallDraft.end.x}
                y2={wallDraft.end.y}
                strokeWidth={2 / k}
                strokeLinecap="round"
                className="stroke-primary"
                pointerEvents="none"
              />
              {scale && (
                <DimensionLine
                  a={drawFrom}
                  b={wallDraft.end}
                  k={k}
                  label={lengthLabel(wallDraft)}
                  gap={12 / k}
                />
              )}
              <SnapMarker at={wallDraft.end} kind={wallDraft.snap} k={k} />
            </>
          )}
          {wallDraft?.step === "start" && (
            <SnapMarker
              at={wallDraft.snap.point}
              kind={wallDraft.snap.kind}
              k={k}
            />
          )}
          {drawFrom && tool === "wall" && (
            <SnapMarker at={drawFrom} kind="corner" k={k} />
          )}

          {openingGhost && (
            <OpeningShape
              doc={doc}
              opening={openingGhost.opening}
              phase={phase}
              k={k}
              ghost={openingGhost.valid ? "valid" : "invalid"}
            />
          )}

          {ruler && (tool === "measure" || tool === "calibrate") && (
            <>
              <DimensionLine
                a={ruler.a}
                b={rulerEnd ?? ruler.a}
                k={k}
                away={rulerAway}
                gap={rulerAway ? 18 / k : 0}
                label={
                  tool === "measure"
                    ? mm(dist(ruler.a, ruler.b ?? snap?.point ?? ruler.a))
                    : undefined
                }
              />
              <SnapMarker at={ruler.a} kind="node" k={k} />
              {ruler.b && <SnapMarker at={ruler.b} kind="node" k={k} />}
            </>
          )}

          {tool === "measure" && partition && (
            <PartitionGhost
              mark={partition.mark}
              farEdge={partition.farEdge}
              out={partition.out}
              thickness={settings.thickness}
              k={k}
            />
          )}

          {marker?.kind === "face" && marker.wallId && marker.side && (
            <FaceHighlight
              face={faces.get(marker.wallId)?.[marker.side]}
              k={k}
            />
          )}
          {marker && <SnapMarker at={marker.point} kind={marker.kind} k={k} />}
        </g>
      </svg>

      {/* The selected room's card, by its label. */}
      {cardSpot && analysis?.roomCard && (
        <CardSpot
          x={cardSpot.at.x * k + view.tx}
          top={(cardSpot.at.y - cardSpot.h / 2) * k + view.ty}
          bottom={(cardSpot.at.y + cardSpot.h / 2) * k + view.ty}
          canvas={{ w: nav.size.w, h: nav.size.h - dockH }}
          onPress={() => onSelect(null)}
        >
          {analysis.roomCard}
        </CardSpot>
      )}

      {picked && pickedAt && (
        <CardSpot
          key={picked.id}
          x={pickedAt.x * k + view.tx}
          // Clear of the badge and its arrow, in screen pixels.
          top={pickedAt.y * k + view.ty - 28}
          bottom={pickedAt.y * k + view.ty + 28}
          canvas={{ w: nav.size.w, h: nav.size.h - dockH }}
          onPress={() => onSelect(null)}
        >
          <div className="w-56">{analysis?.appliances?.card}</div>
        </CardSpot>
      )}

      {/* Tools centred along the bottom, zoom at the right; stacked when narrow. */}
      <div
        ref={dockRef}
        className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-col items-center gap-2 @3xl:grid @3xl:grid-cols-[1fr_auto_1fr] @3xl:items-end"
      >
        <div className="pointer-events-auto self-end @3xl:col-start-3 @3xl:row-start-1 @3xl:justify-self-end">
          <ZoomControl
            level={zoomLevel}
            onLevel={(level) => nav.zoomBy(level / zoomLevel)}
            onFit={() => nav.fit(boundingBox(doc))}
            fitLabel="Fit to screen (F)"
          />
        </div>
        {toolbar && (
          <div className="pointer-events-auto max-w-full @3xl:col-start-2 @3xl:row-start-1">
            {toolbar}
          </div>
        )}
      </div>
    </div>
  );
}
