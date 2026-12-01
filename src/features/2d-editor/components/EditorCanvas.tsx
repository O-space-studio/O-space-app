"use client";

import { Maximize, Minus, Plus } from "lucide-react";
import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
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
  SIDES,
  buildingOffset,
  clearances,
  computeFaces,
  computeSurfaces,
  direction,
  faceAt,
  facingVector,
  lineThrough,
} from "../faces";
import {
  addNode,
  addOpening,
  addWall,
  builtSpan,
  doorSlots,
  isOpeningLocked,
  isWallLocked,
  placeOpening,
  slideAxis,
  slideWall,
} from "../ops";
import type { AirField } from "../airflow";
import type { CellField } from "../analysis";
import type { Isovist } from "../isovist";
import { dividerEnd } from "../roomTypes";
import type { Placement } from "../partition";
import { labelClearOf } from "../labelLayout";
import type { ApplianceSpot } from "../placeAppliance";
import type { Action, EditorState } from "../state";
import type { Anchor, Ruler, Selection, Settings, Tool } from "../types";
import {
  ApplianceMarker,
  applianceBadge,
  roomLabelSize,
  DimensionLine,
  DividerLine,
  DoorSlots,
  EndHandles,
  FaceDimensions,
  FaceHighlight,
  FieldOverlay,
  FlowArrows,
  FurniturePiece,
  IsovistShape,
  NodeDots,
  OpeningDimensions,
  OpeningShape,
  PartitionGhost,
  RejectedLine,
  RoomLabel,
  SnapMarker,
  SuggestionPreview,
  SurfaceDimensions,
  WallGhost,
  WallShape,
} from "./CanvasLayers";
import { fitView, useCanvasView, type View } from "./useCanvasView";

/** A layout idea's room in blue; the floor kept clear (walking routes, in front of doors) in grey. */
const IDEA_TINT: [number, number, number, number] = [59, 130, 246, 110];
const CLEAR_TINT: [number, number, number, number] = [100, 100, 100, 70];

/** How close, in screen pixels, the cursor must be to snap to something. */
const SNAP_PX = 10;
/** How far, in screen pixels, a press has to move before it counts as a drag. */
const DRAG_PX = 4;

export interface CanvasHandle {
  fit(): void;
  zoomIn(): void;
  zoomOut(): void;
  /**
   * Finish the wall being drawn at a typed length, in metres, measured from
   * the surface it leaves, in the direction the cursor last pointed. Returns
   * why it couldn't, or null.
   */
  placeWall(lengthM: number): string | null;
}

/** The Analyse view's layers: a heatmap, and what can be seen from the eye. */
export interface AnalysisLayer {
  field: CellField | null;
  /** The heatmap's colour range, when not the field's own, and how it's spread. */
  range?: [number, number];
  scale?: "linear" | "sqrt";
  /** Wind arrows, when shown. */
  arrows: AirField | null;
  /** The floor layout ideas keep clear (walking routes, in front of doors), drawn faintly. */
  clear: CellField | null;
  /** The room a layout idea proposes, shaded, with its name. */
  ideaRoom: { field: CellField; name: string; at: Vec } | null;
  /** Furniture placed in the idea's space, drawing units. */
  furniture: { label: string; corners: Vec[] }[];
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
    status: "ok" | "fix" | null;
    selected: boolean;
  }[];
  onRoom: (index: number) => void;
  /** Shown under the selected room's label: that room's numbers. */
  roomCard: ReactNode | null;
  /** The user's room dividers, in drawing units. */
  dividers: { a: Vec; b: Vec }[];
  /** While drawing a divider: where it starts, once the first click is in. */
  divider: { from: Vec | null } | null;
  onDividerPoint: (at: Vec) => void;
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
  | { kind: "node"; id: string; started: boolean }
  | { kind: "opening"; id: string; started: boolean }
  /** Stretching a window by one end; `fixed` is where its other end stays. */
  | { kind: "opening-end"; id: string; fixed: number; started: boolean }
  | {
      kind: "wall";
      id: string;
      started: boolean;
      /** Where the drag began, and how far the wall has slid so far. */
      origin: Vec;
      applied: number;
      warned: boolean;
    }
  /** Pressing to start a wall: a drag draws one wall, a click starts a chain. */
  | { kind: "draw"; x: number; y: number; started: boolean };

interface Props {
  state: EditorState;
  dispatch: Dispatch<Action>;
  tool: Tool;
  settings: Settings;
  selection: Selection;
  onSelect: (selection: Selection) => void;
  ruler: Ruler | null;
  onRuler: (ruler: Ruler | null) => void;
  drawFrom: Anchor | null;
  onDrawFrom: (anchor: Anchor | null) => void;
  /** Where a new wall would go from the current measurement, if anywhere. */
  partition: Placement | null;
  onNotice: (message: string | null) => void;
  /** A drag on the plan finished: a finished input, worth saving. */
  onDragEnd?: () => void;
  analysis?: AnalysisLayer;
  /** The editing tools, shown centred along the bottom, beside the zoom controls. */
  toolbar?: ReactNode;
  ref?: Ref<CanvasHandle>;
}

const neg = (v: Vec) => ({ x: -v.x, y: -v.y });
const along = (p: Vec, d: Vec, t: number) => ({
  x: p.x + d.x * t,
  y: p.y + d.y * t,
});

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
  partition,
  onNotice,
  onDragEnd,
  analysis,
  toolbar,
  ref,
}: Props) {
  const { doc, phase } = state;
  const faces = useMemo(() => computeFaces(doc), [doc]);
  const surfaces = useMemo(() => computeSurfaces(doc, faces), [doc, faces]);
  const svgRef = useRef<SVGSVGElement>(null);
  const [initialBox] = useState(() => boundingBox(doc));
  const nav = useCanvasView(svgRef, initialBox);
  const { view } = nav;
  const [hover, setHover] = useState<Vec | null>(null);
  const [dragKind, setDragKind] = useState<Drag["kind"] | null>(null);
  const [slidingWall, setSlidingWall] = useState<string | null>(null);
  // An aircon or fan being dragged, shown where it would go; kept on release,
  // so the airflow and rooms aren't worked out again on every move.
  const [movingAppliance, setMovingAppliance] = useState<{
    id: string;
    spot: ApplianceSpot;
  } | null>(null);
  const drag = useRef<Drag | null>(null);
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

  /**
   * Where a new wall starts: a point, or the surface of an existing wall. A
   * click anywhere inside a wall picks its nearer surface.
   */
  const startSnap = (world: Vec): Snap => {
    const snap = snapPoint(doc, world, snapRadius, {
      faces,
      corners: false,
      centrelines: false,
    });
    if (snap.kind !== "none") return snap;
    const hit = hitTest(doc, world, view.k);
    const f = hit?.kind === "wall" ? faces.get(hit.id) : undefined;
    if (!hit || !f) return snap;
    const [best] = SIDES.map((side) => ({
      side,
      proj: projectOnSegment(world, f[side].start, f[side].end),
    })).sort((p, q) => p.proj.distance - q.proj.distance);
    return {
      point: best.proj.point,
      kind: "face",
      wallId: hit.id,
      side: best.side,
    };
  };

  /** Drawn walls are built from 150 mm panel steps, so free ends land on that grid. */
  const panelGrid = (from: Anchor, toward: Vec) => {
    if (!doc.scale) return undefined;
    const dx = toward.x - from.x;
    const dy = toward.y - from.y;
    const d =
      Math.abs(dx) >= Math.abs(dy)
        ? { x: Math.sign(dx), y: 0 }
        : { x: 0, y: Math.sign(dy) };
    return {
      step: fromMetres(doc.scale, PANEL_STEP_MM / 1000),
      offset: buildingOffset(doc, from, d),
    };
  };

  const snapAt = (world: Vec, from: Anchor | null = drawFrom): Snap => {
    if (tool === "wall" && !from) return startSnap(world);
    return snapPoint(doc, world, snapRadius, {
      from: tool === "wall" ? from : null,
      ortho: tool === "wall",
      grid: tool === "wall" && from ? panelGrid(from, world) : undefined,
      // Measuring can be taken along either face of a wall.
      faces: tool === "measure" || tool === "calibrate" ? faces : undefined,
    });
  };

  /** A start snap as data: on a surface, the node goes on the centreline behind it. */
  const startAnchor = (snap: Snap): Anchor => {
    const wall = snap.wallId && doc.walls.find((w) => w.id === snap.wallId);
    const ends = wall && wallEnds(doc, wall);
    if (snap.kind === "face" && ends) {
      const p = projectOnSegment(snap.point, ends[0], ends[1]).point;
      return { x: p.x, y: p.y };
    }
    return { x: snap.point.x, y: snap.point.y, nodeId: snap.nodeId };
  };

  /**
   * The wall being drawn as the user sees it: from the surface it leaves to
   * the surface it reaches (or its free end), with that visible length.
   */
  const wallPreview = (from: Anchor, to: Snap) => {
    const centre = dist(from, to.point);
    if (centre < EPS) return null;
    const d = direction(from, to.point);
    const startOff = buildingOffset(doc, from, d);
    const endOff =
      to.kind === "none" ? 0 : buildingOffset(doc, to.point, neg(d));
    return {
      start: along(from, d, startOff),
      end: along(to.point, d, -endOff),
      visible: centre - startOff - endOff,
      fromSurface: startOff > 0,
      toSurface: endOff > 0,
    };
  };

  /**
   * End the wall being drawn at `world`. In a chain, ending in open space
   * carries on from there; a single dragged wall always stops.
   */
  const finishWall = (world: Vec, from: Anchor, chain: boolean) => {
    const snap = snapAt(world, from);
    const to: Anchor = {
      x: snap.point.x,
      y: snap.point.y,
      nodeId: snap.nodeId,
    };
    const input = { from, to, thickness: settings.thickness };
    const op = addWall(doc, phase, input);
    if (!op.ok) {
      onNotice(op.error);
      return;
    }
    dispatch({ type: "add-wall", ...input });
    onDrawFrom(chain && snap.kind === "none" ? to : null);
  };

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
      if (!doc.scale) return "Set the scale to type lengths.";
      const aim = hover && snapAt(hover);
      if (!aim || dist(drawFrom, aim.point) < EPS) {
        return "Point the cursor the way the wall should go.";
      }
      const d = direction(drawFrom, aim.point);
      const step = PANEL_STEP_MM / 1000;
      const panels = Math.max(1, Math.round(lengthM / step)) * step;
      const centre =
        fromMetres(doc.scale, panels) + buildingOffset(doc, drawFrom, d);
      const end = along(drawFrom, d, centre);
      const input = { from: drawFrom, to: end, thickness: settings.thickness };
      const op = addWall(doc, phase, input);
      if (!op.ok) return op.error;
      dispatch({ type: "add-wall", ...input });
      onDrawFrom(end);
      return null;
    },
  }));

  const openingTool = tool === "door" || tool === "window";

  const startPan = (e: React.PointerEvent<SVGSVGElement>) => {
    drag.current = { kind: "pan", x: e.clientX, y: e.clientY, view };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragKind("pan");
  };

  /** The ends of the selected window, when it can be resized. */
  const windowEnds = () => {
    const o =
      selection?.kind === "opening"
        ? doc.openings.find((x) => x.id === selection.id)
        : undefined;
    if (!o || o.type !== "window" || isOpeningLocked(doc, phase, o)) {
      return null;
    }
    const wall = doc.walls.find((w) => w.id === o.wallId);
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

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button === 1 || e.button === 2 || spaceHeld.current) {
      startPan(e);
      return;
    }
    if (e.button !== 0) return;
    const world = nav.toWorld(e.clientX, e.clientY);
    onNotice(null);

    if (analysis?.pickRoom) {
      analysis.pickRoom(world);
      return;
    }
    if (analysis?.divider) {
      analysis.onDividerPoint(world);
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

    if (tool === "move") {
      startPan(e);
      return;
    }

    if (tool === "select") {
      // The ends of a selected window can be dragged to change its width.
      const end = windowEndAt(world);
      if (end) {
        reclick.current = false;
        drag.current = { kind: "opening-end", ...end, started: false };
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragKind("opening");
        return;
      }
      const hit = hitTest(doc, world, view.k, { nodes: true });
      reclick.current =
        !!hit && hit.kind === selection?.kind && hit.id === selection.id;
      onSelect(hit);
      if (!hit && analysis?.onEye) {
        analysis.onEye(world);
        drag.current = { kind: "eye" };
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragKind("eye");
      } else if (!hit) {
        startPan(e);
        if (drag.current?.kind === "pan") drag.current.floor = true;
      } else if (hit.kind === "node") {
        const locked = doc.walls.some(
          (w) =>
            (w.from === hit.id || w.to === hit.id) && isWallLocked(phase, w),
        );
        if (!locked) {
          drag.current = { kind: "node", id: hit.id, started: false };
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragKind("node");
        }
      } else if (hit.kind === "wall") {
        // Dragging a wall slides it sideways; slideWall says if it can't.
        drag.current = {
          kind: "wall",
          id: hit.id,
          started: false,
          origin: world,
          applied: 0,
          warned: false,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragKind("wall");
      } else if (hit.kind === "opening") {
        const opening = doc.openings.find((o) => o.id === hit.id);
        if (opening && !isOpeningLocked(doc, phase, opening)) {
          drag.current = { kind: "opening", id: hit.id, started: false };
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragKind("opening");
        }
      }
      return;
    }

    if (tool === "wall") {
      if (drawFrom) {
        finishWall(world, drawFrom, true);
        return;
      }
      // Start here; whether it's a drag or a click is known once it moves.
      onDrawFrom(startAnchor(snapAt(world, null)));
      drag.current = {
        kind: "draw",
        x: e.clientX,
        y: e.clientY,
        started: false,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragKind("draw");
      return;
    }

    if (tool === "node") {
      const hit = snapAt(world);
      if (hit.kind === "node") {
        onSelect({ kind: "node", id: hit.nodeId! });
        return;
      }
      if (hit.kind !== "wall") {
        onNotice("Click on a wall to add a point.");
        return;
      }
      const op = addNode(doc, hit.point);
      if (!op.ok) {
        onNotice(op.error);
        return;
      }
      dispatch({ type: "add-node", x: hit.point.x, y: hit.point.y });
      const created = op.doc.nodes.at(-1);
      if (created) onSelect({ kind: "node", id: created.id });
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
    analysis?.onHover?.(world);
    const d = drag.current;
    if (!d) return;

    if (d.kind === "pan") {
      nav.setView({
        k: d.view.k,
        tx: d.view.tx + e.clientX - d.x,
        ty: d.view.ty + e.clientY - d.y,
      });
    } else if (d.kind === "eye") {
      analysis?.onEye?.(world);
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
    } else if (d.kind === "draw") {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) >= DRAG_PX) {
        d.started = true;
      }
    } else if (d.kind === "wall") {
      slide(d, world);
    } else if (d.kind === "node") {
      if (!d.started) {
        dispatch({ type: "checkpoint" });
        d.started = true;
      }
      dispatch({ type: "move-node", id: d.id, x: world.x, y: world.y });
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
    // A second click on the selection, not a drag, lets it go.
    if (reclick.current && e.type === "pointerup") {
      const moved = !!d && "started" in d && d.started;
      if (!moved) onSelect(null);
    }
    reclick.current = false;
    setDragKind(null);
    setSlidingWall(null);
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
    // A dragged wall is placed where the press ended; a click keeps drawing.
    if (d?.kind === "draw" && d.started && drawFrom && e.type === "pointerup") {
      finishWall(nav.toWorld(e.clientX, e.clientY), drawFrom, false);
    }
  };

  /**
   * Slide the dragged wall to follow the cursor across itself. With a scale,
   * the clear distance to the nearest parallel surface snaps to whole
   * centimetres, so a room can be set to an exact width.
   */
  const slide = (d: Extract<Drag, { kind: "wall" }>, world: Vec) => {
    const wall = doc.walls.find((w) => w.id === d.id);
    const axis = wall && slideAxis(doc, wall);
    if (!wall || !axis) return;
    const total = world[axis] - d.origin[axis];
    if (!d.started && Math.abs(total) * view.k < 3) return;

    let shift = total - d.applied;
    const trial = slideWall(doc, phase, d.id, shift);
    if (trial.ok && doc.scale) {
      const moved = trial.doc;
      const movedWall = moved.walls.find((w) => w.id === d.id)!;
      const movedFaces = computeFaces(moved);
      const [gap] = clearances(
        moved,
        movedWall,
        movedFaces,
        computeSurfaces(moved, movedFaces),
      );
      if (gap) {
        const metres = toMetres(doc.scale, gap.units);
        const target = fromMetres(doc.scale, Math.round(metres * 100) / 100);
        // Moving the wall towards +axis widens the gap on its -1 side.
        shift += (target - gap.units) * -gap.side;
      }
    }
    const op = slideWall(doc, phase, d.id, shift);
    if (!op.ok) {
      if (!d.warned) onNotice(op.error);
      d.warned = true;
      return;
    }
    if (!d.started) {
      dispatch({ type: "checkpoint" });
      d.started = true;
      setSlidingWall(d.id);
    }
    if (Math.abs(shift) < EPS) return;
    dispatch({ type: "slide-wall", id: d.id, shift });
    d.applied += shift;
    d.warned = false;
    onNotice(null);
  };

  // ---- what to draw on top of the document
  const hovered =
    tool === "select" && hover && dragKind === null && !analysis?.placing
      ? hitTest(doc, hover, view.k, { nodes: false })
      : null;
  // Where the aircon or fan being added would go.
  const applianceGhost =
    analysis?.placing && hover && dragKind === null
      ? analysis.placing.spotAt(hover)
      : null;
  const snap =
    hover &&
    (tool === "wall" ||
      tool === "node" ||
      tool === "measure" ||
      tool === "calibrate")
      ? snapAt(hover)
      : null;
  // The add-point tool only works on walls, so don't show a marker in open space.
  const marker = tool === "node" && snap?.kind === "none" ? null : snap;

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
      const placed = placeOpening(doc, near.wall.id, type, near.along, width);
      const locked = isWallLocked(phase, near.wall);
      openingGhost = {
        opening: {
          wallId: near.wall.id,
          type,
          offset: placed.ok
            ? placed.offset
            : Math.max(0, near.along - width / 2),
          width,
        },
        valid: placed.ok && !locked,
      };
    }
  }

  const selectedWall = selection?.kind === "wall" ? selection.id : undefined;
  const selectedWallData = selectedWall
    ? doc.walls.find((w) => w.id === selectedWall)
    : undefined;
  const selectedOpening =
    selection?.kind === "opening"
      ? doc.openings.find((o) => o.id === selection.id)
      : undefined;
  const k = view.k;
  const scale = doc.scale;
  const mm = (units: number) =>
    scale ? formatMm(toMetres(scale, units)) : undefined;

  const drawing =
    tool === "wall" && drawFrom && snap ? wallPreview(drawFrom, snap) : null;
  const drawingLabel =
    drawing && drawing.visible > EPS && scale
      ? `${mm(drawing.visible)}${
          drawing.fromSurface && drawing.toSurface
            ? " clear"
            : drawing.fromSurface
              ? " from wall surface"
              : drawing.toSurface
                ? " to wall surface"
                : ""
        }`
      : undefined;
  // The surfaces the new wall leaves and reaches, highlighted.
  const drawingFaces = drawing
    ? [
        drawing.fromSurface && faceAt(doc, faces, drawing.start),
        drawing.toSurface && faceAt(doc, faces, drawing.end),
      ].filter((f) => !!f)
    : [];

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
  // The new wall's dimension runs alongside it, clear of its own thickness.
  const drawingAway =
    drawing && dist(drawing.start, drawing.end) > EPS
      ? (() => {
          const d = direction(drawing.start, drawing.end);
          return { x: -d.y, y: d.x };
        })()
      : undefined;

  const cursor =
    dragKind === "pan" || dragKind === "appliance"
      ? "cursor-grabbing"
      : tool === "move"
        ? "cursor-grab"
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
  const cardSpot = analysis?.roomCard
    ? roomSpots.find((r) => r.selected)
    : undefined;

  // 100% is the whole plan fitted to the canvas.
  const fitK = fitView(boundingBox(doc), nav.size).k;
  const zoomPct = Math.round((k / fitK) * 100);

  return (
    <div className="relative size-full">
      <svg
        ref={svgRef}
        className={`size-full touch-none select-none ${cursor}`}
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
            />
          )}

          {doc.walls.map((w) => (
            <WallShape
              key={w.id}
              doc={doc}
              wall={w}
              faces={faces.get(w.id)}
              phase={phase}
              k={k}
              highlight={
                w.id === selectedWall
                  ? "selected"
                  : hovered?.kind === "wall" && hovered.id === w.id
                    ? "hover"
                    : null
              }
            />
          ))}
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
          {analysis?.eye && (
            <IsovistShape
              doc={doc}
              isovist={analysis.isovist}
              eye={analysis.eye}
              k={k}
            />
          )}
          {analysis?.clear && (
            <FieldOverlay doc={doc} field={analysis.clear} tint={CLEAR_TINT} />
          )}
          {analysis?.ideaRoom && (
            <FieldOverlay
              doc={doc}
              field={analysis.ideaRoom.field}
              tint={IDEA_TINT}
            />
          )}
          {analysis?.arrows && (
            <FlowArrows doc={doc} field={analysis.arrows} k={k} />
          )}
          {analysis?.preview && (
            <SuggestionPreview
              add={analysis.preview.add}
              remove={analysis.preview.remove}
              k={k}
            />
          )}
          {analysis?.furniture.map((f, i) => (
            <FurniturePiece key={`f${i}`} {...f} k={k} />
          ))}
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
          {analysis?.dividers.map((d, i) => (
            <DividerLine key={i} a={d.a} b={d.b} k={k} />
          ))}
          {analysis?.divider?.from && hover && (
            <DividerLine
              a={analysis.divider.from}
              b={dividerEnd(analysis.divider.from, hover)}
              k={k}
              ghost
            />
          )}
          {analysis?.ideaRoom && (
            <RoomLabel
              at={analysis.ideaRoom.at}
              name={analysis.ideaRoom.name}
              status={null}
              selected
              k={k}
              onSelect={() => {}}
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
              onSelect={() => analysis?.onRoom(index)}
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
          {applianceGhost && (
            <ApplianceMarker doc={doc} appliance={applianceGhost} k={k} ghost />
          )}
          <NodeDots
            doc={doc}
            k={k}
            selectedId={selection?.kind === "node" ? selection.id : undefined}
          />
          {selectedWallData && !isWallLocked(phase, selectedWallData) && (
            <EndHandles doc={doc} wall={selectedWallData} k={k} />
          )}

          {slots.length > 0 && <DoorSlots doc={doc} slots={slots} k={k} />}

          {settings.showDimensions && (
            <SurfaceDimensions doc={doc} surfaces={surfaces} k={k} />
          )}
          {slidingWall &&
            (() => {
              const wall = doc.walls.find((w) => w.id === slidingWall);
              if (!wall || !scale) return null;
              return clearances(doc, wall, faces, surfaces).map((gap) => (
                <DimensionLine
                  key={gap.side}
                  a={gap.from}
                  b={gap.to}
                  k={k}
                  label={`${mm(gap.units)} clear`}
                />
              ));
            })()}
          {selectedWall && !slidingWall && (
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

          {drawing && drawing.visible > EPS && (
            <>
              {drawingFaces.map((f) => (
                <FaceHighlight
                  key={`${f.wall.id}-${f.side}`}
                  face={f.face}
                  k={k}
                />
              ))}
              <WallGhost
                a={drawing.start}
                b={drawing.end}
                thickness={settings.thickness}
                k={k}
              />
              <DimensionLine
                a={drawing.start}
                b={drawing.end}
                k={k}
                label={drawingLabel}
                away={drawingAway}
                gap={settings.thickness / 2 + 12 / k}
              />
            </>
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
          {marker && !drawing && (
            <SnapMarker at={marker.point} kind={marker.kind} k={k} />
          )}
          {drawing && (
            <>
              <SnapMarker at={drawing.start} kind="node" k={k} />
              <SnapMarker
                at={drawing.end}
                kind={snap?.kind === "none" ? "none" : "node"}
                k={k}
              />
            </>
          )}
        </g>
      </svg>

      {/* The selected room's numbers, just under its label. */}
      {cardSpot && analysis?.roomCard && (
        <div
          className="absolute z-20 -translate-x-1/2"
          style={{
            left: cardSpot.at.x * k + view.tx,
            top: (cardSpot.at.y + cardSpot.h / 2) * k + view.ty + 6,
          }}
        >
          {analysis.roomCard}
        </div>
      )}

      {/* Tools centred along the bottom, zoom at the right; stacked when narrow. */}
      <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-col items-center gap-2 @3xl:grid @3xl:grid-cols-[1fr_auto_1fr] @3xl:items-end">
        <div
          role="group"
          aria-label="Zoom"
          className="pointer-events-auto flex h-9 items-center self-end rounded-full border bg-card shadow-xs @3xl:col-start-3 @3xl:row-start-1 @3xl:justify-self-end"
        >
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out"
            onClick={() => nav.zoomBy(0.8)}
            className="flex size-9 items-center justify-center rounded-full hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Minus className="size-4" />
          </button>
          <span className="min-w-11 text-center text-xs tabular-nums">
            {zoomPct}%
          </span>
          <button
            type="button"
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => nav.zoomBy(1.25)}
            className="flex size-9 items-center justify-center rounded-full hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Plus className="size-4" />
          </button>
          <button
            type="button"
            aria-label="Fit to screen (F)"
            title="Fit to screen (F)"
            onClick={() => nav.fit(boundingBox(doc))}
            className="flex size-9 items-center justify-center rounded-full border-l hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Maximize className="size-3.5" />
          </button>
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
