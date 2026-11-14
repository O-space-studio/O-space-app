import { useEffect, useMemo, useState } from "react";
import type { AirField } from "../airflow";
import type { CellField } from "../analysis";
import {
  faceLength,
  facingVector,
  leftNormal,
  type Face,
  type SurfaceGeo,
  type WallFaces,
} from "../faces";
import {
  EPS,
  formatMetres,
  isAxisAligned,
  pointOnWall,
  solidSpans,
  toMetres,
  type Vec,
} from "../geometry";
import {
  CONFIDENCE_LOW,
  CONFIDENCE_MEDIUM,
  type Doc,
  type EditorOpening,
  type EditorWall,
  type Origin,
  type Phase,
} from "../types";
import type { Isovist } from "../isovist";
import { fromFloor } from "../walls3d";

/**
 * Selection, hover and placement are drawn in blue: the theme's own colours
 * are greys, which vanish against walls drawn in the same greys.
 */
const ACCENT = {
  fill: "fill-blue-500",
  stroke: "stroke-blue-500",
  selected: "fill-blue-500/60 stroke-blue-500",
  hover: "fill-blue-500/30 stroke-blue-500/70",
} as const;

/** How an item is drawn: frozen imports are dark, the user's own are grey, doubtful reads are red. */
type Tone = "imported" | "user" | "low" | "medium";

const STROKE: Record<Tone, string> = {
  imported: "stroke-foreground",
  user: "stroke-muted-foreground",
  low: "stroke-destructive",
  medium: "stroke-destructive/50",
};

const FILL: Record<Tone, string> = {
  imported: "fill-foreground",
  user: "fill-muted-foreground",
  low: "fill-destructive",
  medium: "fill-destructive/50",
};

export function toneOf(
  phase: Phase,
  item: { origin: Origin; confidence?: number },
): Tone {
  if (phase === "review" && item.confidence !== undefined) {
    if (item.confidence < CONFIDENCE_LOW) return "low";
    if (item.confidence < CONFIDENCE_MEDIUM) return "medium";
  }
  return item.origin;
}

interface Point {
  x: number;
  y: number;
}

const pt = (p: Point) => `${p.x},${p.y}`;

function Label({ at, k, children }: { at: Vec; k: number; children: string }) {
  return (
    <text
      x={at.x}
      y={at.y}
      fontSize={12 / k}
      textAnchor="middle"
      dominantBaseline="middle"
      className="fill-foreground stroke-background"
      strokeWidth={3.5 / k}
      style={{ paintOrder: "stroke" }}
    >
      {children}
    </text>
  );
}

/**
 * A wall's filled shape, from its computed faces, so corners meet cleanly.
 * Doors and windows cut gaps straight across it.
 */
export function WallShape({
  doc,
  wall,
  faces,
  phase,
  k,
  highlight,
}: {
  doc: Doc;
  wall: EditorWall;
  faces: WallFaces | undefined;
  phase: Phase;
  k: number;
  highlight: "selected" | "hover" | null;
}) {
  const geo = pointOnWall(doc, wall, 0);
  if (!geo || !faces) return null;
  const { a, b, u, length } = geo;
  // Walls must run north–south or east–west; a reader's crooked one shows red.
  const tone = isAxisAligned(a, b) ? toneOf(phase, wall) : "low";
  // As on HDB plans: structural walls solid, the others in outline.
  const hollow = wall.kind === "non-structural" || wall.kind === "gable-end";
  const half = wall.thickness / 2;
  const left = leftNormal(u);
  const across = (d: number, sign: 1 | -1) => ({
    x: a.x + u.x * d + left.x * half * sign,
    y: a.y + u.y * d + left.y * half * sign,
  });

  // Each solid stretch keeps the mitred corners at the wall's own ends.
  const spans = solidSpans(doc, wall, length);
  const pieces = spans.map(([s0, s1]) => {
    const atStart = s0 < EPS;
    const atEnd = s1 > length - EPS;
    return [
      atStart ? faces.left.start : across(s0, 1),
      atEnd ? faces.left.end : across(s1, 1),
      ...(atEnd ? [b] : []),
      atEnd ? faces.right.end : across(s1, -1),
      atStart ? faces.right.start : across(s0, -1),
      ...(atStart ? [a] : []),
    ];
  });

  return (
    <g>
      {pieces.map((piece, i) => (
        <polygon
          key={i}
          points={piece.map(pt).join(" ")}
          strokeWidth={(hollow ? 1.5 : 0.75) / k}
          strokeLinejoin="round"
          className={`${hollow ? "fill-background" : FILL[tone]} ${STROKE[tone]}`}
        />
      ))}
      {/* The gable end's inner pair of lines, drawn as one line down the middle. */}
      {wall.kind === "gable-end" &&
        spans.map(([s0, s1], i) => (
          <line
            key={i}
            x1={a.x + u.x * s0}
            y1={a.y + u.y * s0}
            x2={a.x + u.x * s1}
            y2={a.y + u.y * s1}
            strokeWidth={1.5 / k}
            className={STROKE[tone]}
          />
        ))}
      {highlight && (
        // Just the wall's own body, between its face corners, so it stops
        // flat at the surface of any wall it meets.
        <polygon
          points={[
            faces.left.start,
            faces.left.end,
            faces.right.end,
            faces.right.start,
          ]
            .map(pt)
            .join(" ")}
          strokeWidth={(highlight === "selected" ? 2.5 : 1.5) / k}
          strokeLinejoin="round"
          className={ACCENT[highlight]}
        />
      )}
    </g>
  );
}

export function OpeningShape({
  doc,
  opening,
  phase,
  k,
  highlight,
  ghost,
}: {
  doc: Doc;
  opening: Pick<EditorOpening, "wallId" | "type" | "offset" | "width"> &
    Partial<EditorOpening>;
  phase: Phase;
  k: number;
  highlight?: "selected" | "hover" | null;
  /** Drawn as a placement preview; `ghost` says whether it is allowed. */
  ghost?: "valid" | "invalid";
}) {
  const wall = doc.walls.find((w) => w.id === opening.wallId);
  const geo = wall && pointOnWall(doc, wall, opening.offset);
  if (!wall || !geo) return null;
  const { u, n } = geo;
  const start = geo.point;
  const end = {
    x: start.x + u.x * opening.width,
    y: start.y + u.y * opening.width,
  };
  const t = Math.max(wall.thickness, 1.5 / k);
  const line = 1.5 / k;
  const tone: Tone = ghost
    ? "user"
    : toneOf(phase, {
        origin: opening.origin ?? "user",
        confidence: opening.confidence,
      });
  const stroke = ghost
    ? ghost === "valid"
      ? ACCENT.stroke
      : "stroke-destructive"
    : STROKE[tone];

  return (
    <g>
      {(highlight || ghost) && (
        <line
          x1={start.x}
          y1={start.y}
          x2={end.x}
          y2={end.y}
          strokeWidth={t + 10 / k}
          className={
            ghost
              ? ghost === "valid"
                ? "stroke-blue-500/25"
                : "stroke-destructive/20"
              : highlight === "selected"
                ? "stroke-blue-500/60"
                : "stroke-blue-500/30"
          }
        />
      )}
      {opening.type === "door" ? (
        <>
          {/* open leaf and its swing */}
          <line
            x1={start.x}
            y1={start.y}
            x2={start.x + n.x * opening.width}
            y2={start.y + n.y * opening.width}
            strokeWidth={line * 1.4}
            className={stroke}
          />
          <path
            d={`M ${pt(end)} A ${opening.width} ${opening.width} 0 0 1 ${pt({
              x: start.x + n.x * opening.width,
              y: start.y + n.y * opening.width,
            })}`}
            fill="none"
            strokeWidth={line}
            strokeDasharray={`${4 / k} ${3 / k}`}
            className={stroke}
          />
        </>
      ) : (
        <path
          d={[
            `M ${pt({ x: start.x - n.x * (t / 2), y: start.y - n.y * (t / 2) })} L ${pt({ x: start.x + n.x * (t / 2), y: start.y + n.y * (t / 2) })}`,
            `M ${pt({ x: end.x - n.x * (t / 2), y: end.y - n.y * (t / 2) })} L ${pt({ x: end.x + n.x * (t / 2), y: end.y + n.y * (t / 2) })}`,
            `M ${pt({ x: start.x - n.x * (t / 6), y: start.y - n.y * (t / 6) })} L ${pt({ x: end.x - n.x * (t / 6), y: end.y - n.y * (t / 6) })}`,
            `M ${pt({ x: start.x + n.x * (t / 6), y: start.y + n.y * (t / 6) })} L ${pt({ x: end.x + n.x * (t / 6), y: end.y + n.y * (t / 6) })}`,
          ].join(" ")}
          fill="none"
          strokeWidth={line}
          className={stroke}
        />
      )}
    </g>
  );
}

/**
 * The length of every wall surface, written just off it on the side it faces.
 * These are the lengths of the walls as built: what a room measures inside.
 * Surfaces too short to label at this zoom are skipped.
 */
export function SurfaceDimensions({
  doc,
  surfaces,
  k,
}: {
  doc: Doc;
  surfaces: SurfaceGeo[];
  k: number;
}) {
  if (!doc.scale) return null;
  const scale = doc.scale;
  return (
    <>
      {surfaces
        .filter((s) => (s.to - s.from) * k >= 48)
        .map((s) => {
          const mid = (s.from + s.to) / 2;
          const at =
            s.runs === "east-west" ? { x: mid, y: s.at } : { x: s.at, y: mid };
          const away = facingVector(s.facing);
          return (
            <Label
              key={`${s.runs}-${s.facing}-${s.at}-${s.from}`}
              k={k}
              at={{ x: at.x + away.x * (10 / k), y: at.y + away.y * (10 / k) }}
            >
              {formatMetres(toMetres(scale, s.to - s.from))}
            </Label>
          );
        })}
    </>
  );
}

export function NodeDots({
  doc,
  k,
  selectedId,
}: {
  doc: Doc;
  k: number;
  selectedId?: string;
}) {
  return (
    <>
      {doc.nodes.map((n) => (
        <circle
          key={n.id}
          cx={n.x}
          cy={n.y}
          r={(n.id === selectedId ? 5.5 : 2.5) / k}
          strokeWidth={1.5 / k}
          className={
            n.id === selectedId
              ? `${ACCENT.fill} stroke-white`
              : "fill-muted-foreground stroke-transparent"
          }
        />
      ))}
    </>
  );
}

export function SnapMarker({
  at,
  kind,
  k,
}: {
  at: Vec;
  kind: "node" | "corner" | "wall" | "face" | "none";
  k: number;
}) {
  // Black with a white ring, so it shows on white walls and dark space alike.
  const r =
    kind === "node" || kind === "corner" ? 6 : kind === "none" ? 3.5 : 5;
  return (
    <circle
      cx={at.x}
      cy={at.y}
      r={r / k}
      strokeWidth={2 / k}
      className={
        kind === "none"
          ? "fill-neutral-950/70 stroke-white/80"
          : "fill-neutral-950 stroke-white"
      }
    />
  );
}

/** One face of a wall drawn as a strong line, to show which side is meant. */
export function FaceHighlight({ face, k }: { face?: Face; k: number }) {
  if (!face) return null;
  return (
    <line
      x1={face.start.x}
      y1={face.start.y}
      x2={face.end.x}
      y2={face.end.y}
      strokeWidth={4 / k}
      strokeLinecap="round"
      className={ACCENT.stroke}
    />
  );
}

/** The length of each face of one wall, written just outside that face. */
export function FaceDimensions({
  doc,
  wallId,
  faces,
  k,
}: {
  doc: Doc;
  wallId: string;
  faces?: WallFaces;
  k: number;
}) {
  const wall = doc.walls.find((w) => w.id === wallId);
  const geo = wall && pointOnWall(doc, wall, 0);
  if (!doc.scale || !wall || !faces || !geo) return null;
  const scale = doc.scale;
  const left = leftNormal(geo.u);
  return (
    <>
      {(["left", "right"] as const).map((side) => {
        const face = faces[side];
        const sign = side === "left" ? 1 : -1;
        const off = 11 / k;
        const mid = {
          x: (face.start.x + face.end.x) / 2 + left.x * off * sign,
          y: (face.start.y + face.end.y) / 2 + left.y * off * sign,
        };
        return (
          <Label key={side} at={mid} k={k}>
            {formatMetres(toMetres(scale, faceLength(doc, wall, face)))}
          </Label>
        );
      })}
    </>
  );
}

/**
 * A measurement drawn like an architect's dimension: a line with short ticks
 * across each end, so it is clear exactly where it starts and stops. With
 * `away` (a unit direction) and `gap`, the line is pulled off the thing being
 * measured, with thin extension lines back to the measured points, so it
 * doesn't hide under a wall's edge.
 */
export function DimensionLine({
  a,
  b,
  k,
  label,
  muted,
  away,
  gap = 0,
}: {
  a: Vec;
  b: Vec;
  k: number;
  label?: string;
  muted?: boolean;
  away?: Vec;
  gap?: number;
}) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const across =
    len > 0 ? { x: -(b.y - a.y) / len, y: (b.x - a.x) / len } : null;
  const n = away ?? across;
  const shift = (p: Vec) =>
    n ? { x: p.x + n.x * gap, y: p.y + n.y * gap } : p;
  const [p, q] = [shift(a), shift(b)];
  const tick = 6 / k;
  const stroke = muted ? "stroke-primary/60" : "stroke-primary";
  return (
    <g pointerEvents="none">
      {gap > 0 &&
        [
          [a, p],
          [b, q],
        ].map(([from, to], i) => (
          <line
            key={`ext-${i}`}
            x1={from.x}
            y1={from.y}
            x2={to.x + (n?.x ?? 0) * tick}
            y2={to.y + (n?.y ?? 0) * tick}
            strokeWidth={0.75 / k}
            className={stroke}
          />
        ))}
      <line
        x1={p.x}
        y1={p.y}
        x2={q.x}
        y2={q.y}
        strokeWidth={1.5 / k}
        className={stroke}
      />
      {across &&
        [p, q].map((end, i) => (
          <line
            key={i}
            x1={end.x - across.x * tick}
            y1={end.y - across.y * tick}
            x2={end.x + across.x * tick}
            y2={end.y + across.y * tick}
            strokeWidth={1.5 / k}
            className={stroke}
          />
        ))}
      {label && n && (
        <Label
          k={k}
          at={{
            x: (p.x + q.x) / 2 + n.x * (14 / k),
            y: (p.y + q.y) / 2 + n.y * (14 / k),
          }}
        >
          {label}
        </Label>
      )}
    </g>
  );
}

/** The new wall being drawn, from the surface it leaves to where it ends. */
export function WallGhost({
  a,
  b,
  thickness,
  k,
}: {
  a: Vec;
  b: Vec;
  thickness: number;
  k: number;
}) {
  return (
    <line
      x1={a.x}
      y1={a.y}
      x2={b.x}
      y2={b.y}
      strokeWidth={Math.max(thickness, 2 / k)}
      className="stroke-blue-500/45"
      pointerEvents="none"
    />
  );
}

/**
 * Where a new wall will sit after measuring along a face: its footprint
 * starting at the mark, growing out of the face. Shows which side of the mark
 * it takes.
 */
export function PartitionGhost({
  mark,
  farEdge,
  out,
  thickness,
  k,
}: {
  mark: Vec;
  farEdge: Vec;
  out: Vec;
  thickness: number;
  k: number;
}) {
  const reach = Math.max(thickness * 4, 48 / k);
  const tip = (p: Vec) => ({ x: p.x + out.x * reach, y: p.y + out.y * reach });
  const label = {
    x: (mark.x + farEdge.x) / 2 + out.x * (reach + 12 / k),
    y: (mark.y + farEdge.y) / 2 + out.y * (reach + 12 / k),
  };
  return (
    <g pointerEvents="none">
      <polygon
        points={[mark, farEdge, tip(farEdge), tip(mark)].map(pt).join(" ")}
        strokeWidth={1.5 / k}
        strokeDasharray={`${4 / k} ${3 / k}`}
        className="fill-blue-500/30 stroke-blue-500"
      />
      <Label at={label} k={k}>
        New wall
      </Label>
    </g>
  );
}

/**
 * A per-cell result on the slice grid, as a heatmap under the walls: blue at
 * `lo`, red at `hi` (the field's own range unless given).
 */
export function FieldOverlay({
  doc,
  field,
  lo = field.min,
  hi = field.max,
  scale = "linear",
  tint,
}: {
  doc: Doc;
  field: CellField;
  lo?: number;
  hi?: number;
  /** "sqrt" lifts low values, so gentle air still shows next to a strong draught. */
  scale?: "linear" | "sqrt";
  /** One colour and opacity for every cell, instead of the blue-to-red scale: for a highlight. */
  tint?: [number, number, number, number];
}) {
  const src = useMemo(() => {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = field.nx;
    canvas.height = field.nz;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const image = ctx.createImageData(field.nx, field.nz);
    const span = hi - lo || 1;
    for (let k = 0; k < field.values.length; k++) {
      if (!field.inside[k]) continue;
      const linear = Math.min(1, Math.max(0, (field.values[k] - lo) / span));
      if (tint) {
        // Stripes, so it reads as "keep clear" rather than a colour scale.
        const i = k % field.nx;
        const j = (k - i) / field.nx;
        if (tint[3] < 100 && (i + j) % 4 > 1) continue;
        image.data.set(tint, k * 4);
        continue;
      }
      const t = scale === "sqrt" ? Math.sqrt(linear) : linear;
      const [r, g, b] = hsl(0.66 * (1 - t), 0.85, 0.5);
      image.data.set([r, g, b, 150], k * 4);
    }
    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL();
  }, [field, lo, hi, scale, tint]);
  // The grid's rows run north to south, like the drawing's y.
  const corner = fromFloor(doc, { x: field.x0, y: field.z0 });
  const m = doc.scale?.metresPerUnit;
  if (!src || !corner || !m) return null;
  return (
    <image
      href={src}
      x={corner.x}
      y={corner.y}
      width={(field.nx * field.cell) / m}
      height={(field.nz * field.cell) / m}
      preserveAspectRatio="none"
      pointerEvents="none"
    />
  );
}

/** HSL (each 0–1) to 0–255 RGB. */
function hsl(h: number, s: number, l: number): [number, number, number] {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [f(0), f(8), f(4)];
}

/** What can be seen from the eye, and the eye itself. */
export function IsovistShape({
  doc,
  isovist,
  eye,
  k,
}: {
  doc: Doc;
  isovist: Isovist | null;
  eye: Vec;
  k: number;
}) {
  const points = isovist?.polygon.flatMap((p) => {
    const d = fromFloor(doc, { x: p.x, y: p.z });
    return d ? [pt(d)] : [];
  });
  return (
    <g pointerEvents="none">
      {points && (
        <polygon
          points={points.join(" ")}
          strokeWidth={1.5 / k}
          className="fill-amber-400/25 stroke-amber-500"
        />
      )}
      <circle
        cx={eye.x}
        cy={eye.y}
        r={6 / k}
        strokeWidth={2 / k}
        className={
          isovist
            ? "fill-amber-500 stroke-background"
            : "fill-none stroke-destructive"
        }
      />
    </g>
  );
}

/** A room's name on the plan, as a chip that selects the room when clicked. */
export function RoomLabel({
  at,
  name,
  status,
  selected,
  k,
  onSelect,
}: {
  at: Vec;
  name: string;
  /** Whether the room meets all its goals, or has something to fix. */
  status: "ok" | "fix" | null;
  selected: boolean;
  k: number;
  onSelect: () => void;
}) {
  const mark = status === "ok" ? " ✓" : status === "fix" ? " !" : "";
  const text = name + mark;
  const w = (text.length * 7 + 16) / k;
  const h = 20 / k;
  return (
    <g
      className="cursor-pointer"
      onPointerDown={(e) => {
        // Selecting a room, not moving the eye or panning underneath.
        e.stopPropagation();
        onSelect();
      }}
    >
      <rect
        x={at.x - w / 2}
        y={at.y - h / 2}
        width={w}
        height={h}
        rx={h / 2}
        strokeWidth={1.5 / k}
        className={
          selected
            ? "fill-blue-500 stroke-blue-500"
            : status === "fix"
              ? "fill-amber-50 stroke-amber-500"
              : "fill-background/90 stroke-foreground/20"
        }
      />
      <text
        x={at.x}
        y={at.y}
        fontSize={12 / k}
        textAnchor="middle"
        dominantBaseline="central"
        className={selected ? "fill-white" : "fill-foreground"}
      >
        {text}
      </text>
    </g>
  );
}

/** A room divider: splits a room for the analysis, not a wall. */
export function DividerLine({
  a,
  b,
  k,
  ghost = false,
}: {
  a: Vec;
  b: Vec;
  k: number;
  ghost?: boolean;
}) {
  return (
    <g pointerEvents="none">
      <line
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        strokeWidth={2.5 / k}
        strokeDasharray={`${8 / k} ${5 / k}`}
        strokeLinecap="round"
        className={ghost ? "stroke-violet-500/60" : "stroke-violet-500"}
      />
      <circle cx={a.x} cy={a.y} r={3.5 / k} className="fill-violet-500" />
      {!ghost && (
        <circle cx={b.x} cy={b.y} r={3.5 / k} className="fill-violet-500" />
      )}
    </g>
  );
}

/** A piece of furniture in an idea's space: a box with its name. */
export function FurniturePiece({
  label,
  corners,
  k,
}: {
  label: string;
  corners: Vec[];
  k: number;
}) {
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return (
    <g pointerEvents="none">
      <polygon
        points={corners.map((c) => `${c.x},${c.y}`).join(" ")}
        strokeWidth={1.5 / k}
        className="fill-violet-400/40 stroke-violet-700"
      />
      <text
        x={cx}
        y={cy}
        fontSize={10 / k}
        textAnchor="middle"
        dominantBaseline="central"
        className="fill-violet-950"
      >
        {label}
      </text>
    </g>
  );
}

/** The colour of a rule a spot broke: the way through, a window, a door, or anything else (size, shape). */
export function rejectedTone(reason: string) {
  return /way|cut a room|long way/.test(reason)
    ? "stroke-amber-500"
    : /window/.test(reason)
      ? "stroke-purple-500"
      : /door/.test(reason)
        ? "stroke-orange-600"
        : "stroke-slate-400";
}

/** The walls of a spot a search tried and gave up on, dashed in the colour of the rule it broke. */
export function RejectedLine({
  a,
  b,
  reason,
  k,
}: {
  a: Vec;
  b: Vec;
  reason: string;
  k: number;
}) {
  return (
    <line
      x1={a.x}
      y1={a.y}
      x2={b.x}
      y2={b.y}
      strokeWidth={2 / k}
      strokeDasharray={`${4 / k} ${4 / k}`}
      strokeLinecap="round"
      className={`${rejectedTone(reason)} opacity-80`}
    >
      <title>{reason}</title>
    </line>
  );
}

/** What a layout suggestion changes: new panel walls in blue, ones it takes out dashed red. */
export function SuggestionPreview({
  add,
  remove,
  k,
}: {
  add: { a: Vec; b: Vec; thickness: number }[];
  remove: { a: Vec; b: Vec }[];
  k: number;
}) {
  return (
    <g pointerEvents="none">
      {remove.map((w, i) => (
        <line
          key={`r${i}`}
          x1={w.a.x}
          y1={w.a.y}
          x2={w.b.x}
          y2={w.b.y}
          strokeWidth={3 / k}
          strokeDasharray={`${6 / k} ${4 / k}`}
          className="stroke-destructive"
        />
      ))}
      {add.map((w, i) => (
        <line
          key={`a${i}`}
          x1={w.a.x}
          y1={w.a.y}
          x2={w.b.x}
          y2={w.b.y}
          strokeWidth={Math.max(w.thickness, 4 / k)}
          className="stroke-blue-500/70"
        />
      ))}
    </g>
  );
}

/** Air this fast or more draws a full-length arrow, as in the 3D view. */
const FAST_MS = 1.5;
/** Slower than this is still air: no arrow. */
const STILL_ARROW_MS = 0.05;
/** One arrow per this many metres. */
const ARROW_SPACING_M = 0.5;

const reducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Wind arrows over the plan: one every half metre, pointing the way the air
 * moves, longer and brighter where it's faster, none where it's still.
 * Outdoors they're fainter, showing the wind arriving. They drift a little
 * along the flow, like the 3D view's streaks, unless the user prefers less
 * motion.
 */
export function FlowArrows({
  doc,
  field,
  k,
}: {
  doc: Doc;
  field: AirField;
  k: number;
}) {
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    if (reducedMotion()) return;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      setPhase(((now - start) / 1000) % 1);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  const arrows = useMemo(() => {
    const step = Math.max(1, Math.round(ARROW_SPACING_M / field.cell));
    const out: { at: Vec; dir: Vec; t: number; inside: boolean }[] = [];
    for (let j = Math.floor(step / 2); j < field.nz; j += step) {
      for (let i = Math.floor(step / 2); i < field.nx; i += step) {
        const c = j * field.nx + i;
        const speed = field.speed[c] || Math.hypot(field.vx[c], field.vz[c]);
        if (speed < STILL_ARROW_MS) continue;
        const at = fromFloor(doc, {
          x: field.x0 + (i + 0.5) * field.cell,
          y: field.z0 + (j + 0.5) * field.cell,
        });
        if (!at) continue;
        out.push({
          at,
          dir: { x: field.vx[c] / speed, y: field.vz[c] / speed },
          t: Math.sqrt(Math.min(1, speed / FAST_MS)),
          inside: !!field.inside[c],
        });
      }
    }
    return out;
  }, [doc, field]);

  return (
    <g pointerEvents="none">
      {arrows.map(({ at, dir, t, inside }, n) => {
        const len = (8 + 14 * t) / k;
        // Each arrow drifts its own length along the flow, then starts again.
        const shift = len * (((phase + (n % 7) / 7) % 1) - 0.5);
        const tail = { x: at.x + dir.x * shift, y: at.y + dir.y * shift };
        const tip = { x: tail.x + dir.x * len, y: tail.y + dir.y * len };
        const side = { x: -dir.y, y: dir.x };
        const head = 4 / k;
        const barbs = [1, -1].map((s) => ({
          x: tip.x - dir.x * head + side.x * head * 0.6 * s,
          y: tip.y - dir.y * head + side.y * head * 0.6 * s,
        }));
        const d = `M${tail.x},${tail.y} L${tip.x},${tip.y} M${barbs[0].x},${barbs[0].y} L${tip.x},${tip.y} L${barbs[1].x},${barbs[1].y}`;
        const opacity = (inside ? 0.45 + 0.55 * t : 0.35) * 1;
        return (
          <g key={n} opacity={opacity}>
            <path
              d={d}
              strokeWidth={3 / k}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
              className="stroke-black/50"
            />
            <path
              d={d}
              strokeWidth={1.4 / k}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
              className="stroke-white"
            />
          </g>
        );
      })}
    </g>
  );
}
