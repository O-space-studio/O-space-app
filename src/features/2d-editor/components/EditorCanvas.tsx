"use client";

import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type Ref,
} from "react";
import {
  boundingBox,
  defaultOpeningWidth,
  formatMetres,
  hitTest,
  nearestWall,
  projectOnSegment,
  snapPoint,
  toMetres,
  wallEnds,
  dist,
  type Vec,
} from "../geometry";
import { computeFaces } from "../faces";
import { addNode, addOpening, addWall, isLocked, placeOpening } from "../ops";
import type { Action, EditorState } from "../state";
import type { Anchor, Ruler, Selection, Settings, Tool } from "../types";
import {
  Dimensions,
  FaceDimensions,
  FaceHighlight,
  GuideLine,
  NodeDots,
  OpeningShape,
  SnapMarker,
  WallShape,
} from "./CanvasLayers";
import { useCanvasView, type View } from "./useCanvasView";

/** How close, in screen pixels, the cursor must be to snap to something. */
const SNAP_PX = 10;

export interface CanvasHandle {
  fit(): void;
  zoomIn(): void;
  zoomOut(): void;
}

type Drag =
  | { kind: "pan"; x: number; y: number; view: View }
  | { kind: "node"; id: string; started: boolean }
  | { kind: "opening"; id: string; started: boolean };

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
  onNotice: (message: string | null) => void;
  ref?: Ref<CanvasHandle>;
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
  onNotice,
  ref,
}: Props) {
  const { doc, phase } = state;
  const faces = useMemo(() => computeFaces(doc), [doc]);
  const svgRef = useRef<SVGSVGElement>(null);
  const [initialBox] = useState(() => boundingBox(doc));
  const nav = useCanvasView(svgRef, initialBox);
  const { view } = nav;
  const [hover, setHover] = useState<Vec | null>(null);
  const [dragKind, setDragKind] = useState<Drag["kind"] | null>(null);
  const drag = useRef<Drag | null>(null);
  const spaceHeld = useRef(false);

  useImperativeHandle(ref, () => ({
    fit: () => nav.fit(boundingBox(doc)),
    zoomIn: () => nav.zoomBy(1.25),
    zoomOut: () => nav.zoomBy(0.8),
  }));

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

  const snapAt = (world: Vec) =>
    snapPoint(doc, world, SNAP_PX / view.k, {
      from: tool === "wall" ? drawFrom : null,
      ortho: tool === "wall" && settings.ortho,
      // Measuring can be taken along either face of a wall.
      faces: tool === "measure" || tool === "calibrate" ? faces : undefined,
    });

  const openingTool = tool === "door" || tool === "window";

  const startPan = (e: React.PointerEvent<SVGSVGElement>) => {
    drag.current = { kind: "pan", x: e.clientX, y: e.clientY, view };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragKind("pan");
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button === 1 || e.button === 2 || spaceHeld.current) {
      startPan(e);
      return;
    }
    if (e.button !== 0) return;
    const world = nav.toWorld(e.clientX, e.clientY);
    onNotice(null);

    if (tool === "select") {
      const hit = hitTest(doc, world, view.k, { nodes: true });
      onSelect(hit);
      if (!hit) {
        startPan(e);
      } else if (hit.kind === "node") {
        const frozen = doc.walls.some(
          (w) =>
            (w.from === hit.id || w.to === hit.id) && isLocked(phase, w.origin),
        );
        if (!frozen) {
          drag.current = { kind: "node", id: hit.id, started: false };
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragKind("node");
        }
      } else if (hit.kind === "opening") {
        const opening = doc.openings.find((o) => o.id === hit.id);
        if (opening && !isLocked(phase, opening.origin)) {
          drag.current = { kind: "opening", id: hit.id, started: false };
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragKind("opening");
        }
      }
      return;
    }

    if (tool === "wall") {
      const snap = snapAt(world);
      const anchor: Anchor = {
        x: snap.point.x,
        y: snap.point.y,
        nodeId: snap.nodeId,
      };
      if (!drawFrom) {
        onDrawFrom(anchor);
        return;
      }
      const input = {
        from: drawFrom,
        to: anchor,
        thickness: settings.thickness,
        ortho: settings.ortho,
      };
      const op = addWall(doc, phase, input);
      if (!op.ok) {
        onNotice(op.error);
        return;
      }
      dispatch({ type: "add-wall", ...input });
      // Ending on an existing wall or point closes the chain; ending in open space continues it.
      onDrawFrom(snap.kind === "none" ? anchor : null);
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
      const near = nearestWall(doc, world, 14 / view.k);
      if (!near) return;
      const input = {
        wallId: near.wall.id,
        type: tool as "door" | "window",
        centre: near.along,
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
    const d = drag.current;
    if (!d) return;

    if (d.kind === "pan") {
      nav.setView({
        k: d.view.k,
        tx: d.view.tx + e.clientX - d.x,
        ty: d.view.ty + e.clientY - d.y,
      });
    } else if (d.kind === "node") {
      if (!d.started) {
        dispatch({ type: "checkpoint" });
        d.started = true;
      }
      dispatch({
        type: "move-node",
        id: d.id,
        x: world.x,
        y: world.y,
        ortho: settings.ortho,
      });
    } else {
      const opening = doc.openings.find((o) => o.id === d.id);
      const wall = opening && doc.walls.find((w) => w.id === opening.wallId);
      const ends = wall && wallEnds(doc, wall);
      if (!opening || !ends) return;
      if (!d.started) {
        dispatch({ type: "checkpoint" });
        d.started = true;
      }
      const along =
        projectOnSegment(world, ends[0], ends[1]).t * dist(ends[0], ends[1]);
      dispatch({ type: "move-opening", id: d.id, centre: along });
    }
  };

  const endDrag = () => {
    drag.current = null;
    setDragKind(null);
  };

  // ---- what to draw on top of the document
  const hovered =
    tool === "select" && hover && dragKind === null
      ? hitTest(doc, hover, view.k, { nodes: false })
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
  if (openingTool && hover) {
    const near = nearestWall(doc, hover, 14 / view.k);
    if (near) {
      const type = tool as "door" | "window";
      const width = defaultOpeningWidth(type, doc.scale);
      const placed = placeOpening(doc, near.wall.id, near.along, width);
      const frozen = isLocked(phase, near.wall.origin);
      openingGhost = {
        opening: {
          wallId: near.wall.id,
          type,
          offset: placed.ok
            ? placed.offset
            : Math.max(0, near.along - width / 2),
          width,
        },
        valid: placed.ok && !frozen,
      };
    }
  }

  const selectedWall = selection?.kind === "wall" ? selection.id : undefined;
  const selectedOpening =
    selection?.kind === "opening" ? selection.id : undefined;
  const k = view.k;
  const scale = doc.scale;
  const lengthLabel = (a: Vec, b: Vec) =>
    scale ? formatMetres(toMetres(scale, dist(a, b))) : undefined;

  const cursor =
    dragKind === "pan"
      ? "cursor-grabbing"
      : tool === "select"
        ? "cursor-default"
        : "cursor-crosshair";

  return (
    <svg
      ref={svgRef}
      className={`size-full touch-none bg-muted/40 select-none ${cursor}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onPointerLeave={() => setHover(null)}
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
              o.id === selectedOpening
                ? "selected"
                : hovered?.kind === "opening" && hovered.id === o.id
                  ? "hover"
                  : null
            }
          />
        ))}
        <NodeDots
          doc={doc}
          k={k}
          selectedId={selection?.kind === "node" ? selection.id : undefined}
        />

        {settings.showDimensions && <Dimensions doc={doc} k={k} />}
        {selectedWall && (
          <FaceDimensions
            doc={doc}
            wallId={selectedWall}
            faces={faces.get(selectedWall)}
            k={k}
          />
        )}

        {(tool === "measure" || tool === "calibrate") &&
          !ruler &&
          doc.scale?.reference && (
            <GuideLine
              a={doc.scale.reference.a}
              b={doc.scale.reference.b}
              k={k}
              label={`Scale: ${formatMetres(doc.scale.reference.lengthM)}`}
            />
          )}

        {tool === "wall" && drawFrom && snap && (
          <GuideLine
            a={drawFrom}
            b={snap.point}
            k={k}
            thickness={settings.thickness}
            label={lengthLabel(drawFrom, snap.point)}
          />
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
            <GuideLine
              a={ruler.a}
              b={ruler.b ?? snap?.point ?? ruler.a}
              k={k}
              label={
                tool === "measure"
                  ? lengthLabel(ruler.a, ruler.b ?? snap?.point ?? ruler.a)
                  : undefined
              }
            />
            <SnapMarker at={ruler.a} kind="node" k={k} />
            {ruler.b && <SnapMarker at={ruler.b} kind="node" k={k} />}
          </>
        )}

        {marker?.kind === "face" && marker.wallId && marker.side && (
          <FaceHighlight face={faces.get(marker.wallId)?.[marker.side]} k={k} />
        )}
        {marker && <SnapMarker at={marker.point} kind={marker.kind} k={k} />}
        {drawFrom && tool === "wall" && (
          <SnapMarker at={drawFrom} kind="node" k={k} />
        )}
      </g>
    </svg>
  );
}
