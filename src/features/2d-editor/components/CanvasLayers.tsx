import { AirVent, Fan } from "lucide-react";
import { memo, useMemo, useState } from "react";
// Wall, opening, node and dimension layers are memo()ed: panning and hovering
// re-render the canvas but leave their props unchanged.
import type { Appliance } from "@/lib/schema";
import { blowDir, type AirField } from "../airflow";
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
  doorSwing,
  EPS,
  formatMm,
  isAxisAligned,
  pointOnWall,
  solidSpans,
  toMetres,
  type Vec,
} from "../geometry";
import { nodeRole } from "../ops";
import { wallPieces } from "../panels";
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
import { APPLIANCE_NAMES } from "./ApplianceCard";

/**
 * Selection is brown with a sand fill, so it stands out from the dark plan
 * walls and the olive partitions. Placement and snapping are olive.
 */
const ACCENT = {
  fill: "fill-primary",
  stroke: "stroke-ring",
  selected: "fill-secondary/60 stroke-primary",
  hover: "fill-secondary/35 stroke-primary/60",
} as const;

/** How an item is drawn: plan walls are dark, the user's partitions olive, doubtful reads red. */
type Tone = "imported" | "user" | "low" | "medium";

const STROKE: Record<Tone, string> = {
  imported: "stroke-foreground",
  user: "stroke-ring",
  low: "stroke-destructive",
  medium: "stroke-destructive/50",
};

const FILL: Record<Tone, string> = {
  imported: "fill-foreground",
  user: "fill-accent",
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

/** A door's open leaf and the arc its free end sweeps, from `doorSwing`. */
function DoorSwing({
  swing,
  line,
  stroke,
  k,
}: {
  swing: ReturnType<typeof doorSwing>;
  line: number;
  stroke: string;
  k: number;
}) {
  if (!swing) return null;
  const { hinge, free, n, width, sweep } = swing;
  const open = { x: hinge.x + n.x * width, y: hinge.y + n.y * width };
  return (
    <>
      <line
        x1={hinge.x}
        y1={hinge.y}
        x2={open.x}
        y2={open.y}
        strokeWidth={line * 1.4}
        className={stroke}
      />
      <path
        d={`M ${pt(free)} A ${width} ${width} 0 0 ${sweep ? 1 : 0} ${pt(open)}`}
        fill="none"
        strokeWidth={line}
        strokeDasharray={`${4 / k} ${3 / k}`}
        className={stroke}
      />
    </>
  );
}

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
export const WallShape = memo(function WallShape({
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
  // Partitions are outlined too, with a line where each panel meets the next.
  const outlined = hollow || tone === "user";
  const joints = (wallPieces(doc, wall) ?? [])
    .filter((p, i, all) => p.kind === "panel" && all[i + 1]?.kind === "panel")
    .map((p) => p.to);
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
          strokeWidth={(outlined ? 1.5 : 0.75) / k}
          strokeLinejoin="round"
          className={`${hollow ? "fill-background" : FILL[tone]} ${STROKE[tone]}`}
        />
      ))}
      {joints.map((d) => (
        <line
          key={d}
          x1={across(d, 1).x}
          y1={across(d, 1).y}
          x2={across(d, -1).x}
          y2={across(d, -1).y}
          strokeWidth={1 / k}
          className={STROKE[tone]}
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
});

export const OpeningShape = memo(function OpeningShape({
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
    : highlight === "selected"
      ? "stroke-primary"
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
                ? "stroke-ring/25"
                : "stroke-destructive/20"
              : highlight === "selected"
                ? "stroke-secondary"
                : "stroke-secondary/60"
          }
        />
      )}
      {opening.type === "door" ? (
        <DoorSwing
          swing={doorSwing(doc, opening)}
          line={line}
          stroke={stroke}
          k={k}
        />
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
});

/**
 * The length of every wall surface, written just off it on the side it faces.
 * These are the lengths of the walls as built: what a room measures inside.
 * Surfaces too short to label at this zoom are skipped.
 */
export const SurfaceDimensions = memo(function SurfaceDimensions({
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
        .filter((s) => (s.to - s.from) * k >= 64)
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
              {formatMm(toMetres(scale, s.to - s.from))}
            </Label>
          );
        })}
    </>
  );
});

export const NodeDots = memo(function NodeDots({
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
              ? `${ACCENT.fill} stroke-card`
              : "fill-muted-foreground stroke-transparent"
          }
        />
      ))}
    </>
  );
});

export function SnapMarker({
  at,
  kind,
  k,
}: {
  at: Vec;
  kind: "node" | "corner" | "wall" | "face" | "none";
  k: number;
}) {
  // Dark with a light ring, so it shows on light walls and dark ones alike.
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
          ? "fill-foreground/70 stroke-card/80"
          : "fill-foreground stroke-card"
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
            {formatMm(toMetres(scale, faceLength(doc, wall, face)))}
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
      className="stroke-ring/45"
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
        className="fill-ring/25 stroke-ring"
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
/** A room label's text and size, in drawing units at zoom `k`. */
export function roomLabelSize(
  name: string,
  status: "ok" | "fix" | null,
  k: number,
) {
  const mark = status === "ok" ? " ✓" : status === "fix" ? " !" : "";
  const text = name + mark;
  // Sized for the 14 px text below, the app's body size.
  return { text, w: (text.length * 8 + 18) / k, h: 24 / k };
}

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
  const { text, w, h } = roomLabelSize(name, status, k);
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
        fontSize={14 / k}
        textAnchor="middle"
        dominantBaseline="central"
        className={selected ? "fill-white" : "fill-foreground"}
      >
        {text}
      </text>
    </g>
  );
}

/** Half an aircon's width along its wall, in metres. */
const HALF_AIRCON_M = 0.4;
/** How far round a ceiling fan stirs the air, in metres, drawn faintly. */
const CEILING_FAN_M = 0.6;

/**
 * Where an aircon or fan's badge sits, in drawing units at zoom `k`: an
 * aircon's just off its wall, in the room. `keepOut` are the circles a room
 * label mustn't cover: the badge with its selection ring, and the tip of the
 * arrow showing which way it blows.
 */
export function applianceBadge(a: Omit<Appliance, "id">, k: number) {
  const dir = blowDir(a);
  const r = 11 / k;
  const off = a.type === "aircon" ? r + 3 / k : 0;
  const c = { x: a.x + dir.x * off, y: a.y + dir.y * off };
  const keepOut: { c: Vec; r: number }[] = [{ c, r: r + 3.5 / k }];
  if (a.on !== false && a.type !== "ceiling-fan") {
    const tip = r + 14 / k;
    keepOut.push({
      c: { x: c.x + dir.x * tip, y: c.y + dir.y * tip },
      r: 5 / k,
    });
  }
  return { dir, r, c, keepOut };
}

/**
 * An aircon or fan on the plan: a badge with its icon and which way it
 * blows. An aircon also shows its width along the wall; a ceiling fan, the
 * floor it stirs. `ghost` is one about to be placed.
 */
export function ApplianceMarker({
  doc,
  appliance: a,
  k,
  selected = false,
  ghost = false,
  onPress,
}: {
  doc: Doc;
  appliance: Omit<Appliance, "id">;
  k: number;
  selected?: boolean;
  ghost?: boolean;
  /** A left press on it: to select it and start dragging it. */
  onPress?: (e: React.PointerEvent<SVGGElement>) => void;
}) {
  const m = doc.scale?.metresPerUnit;
  if (!m) return null;
  const on = a.on !== false;
  const { dir, r, c } = applianceBadge(a, k);
  const Icon = a.type === "aircon" ? AirVent : Fan;
  const icon = 14 / k;
  const tone = !on
    ? { fill: "fill-muted-foreground", stroke: "stroke-muted-foreground" }
    : a.type === "aircon"
      ? { fill: "fill-sky-600", stroke: "stroke-sky-600" }
      : { fill: "fill-teal-600", stroke: "stroke-teal-600" };
  // The way it blows: a short arrow off the badge.
  const tail = { x: c.x + dir.x * (r + 2 / k), y: c.y + dir.y * (r + 2 / k) };
  const head = { x: c.x + dir.x * (r + 14 / k), y: c.y + dir.y * (r + 14 / k) };
  const side = { x: -dir.y * (4 / k), y: dir.x * (4 / k) };
  const back = { x: head.x - dir.x * (5 / k), y: head.y - dir.y * (5 / k) };
  return (
    <g
      opacity={ghost ? 0.6 : 1}
      pointerEvents={ghost ? "none" : undefined}
      className={onPress ? "cursor-grab" : undefined}
      onPointerDown={
        onPress &&
        ((e) => {
          // Other buttons still pan the plan underneath.
          if (e.button !== 0) return;
          // Picking it up, not moving the eye or panning underneath.
          e.stopPropagation();
          onPress(e);
        })
      }
    >
      <title>{`${APPLIANCE_NAMES[a.type]}${on ? "" : " (off)"}`}</title>
      {a.type === "ceiling-fan" && (
        <circle
          cx={c.x}
          cy={c.y}
          r={CEILING_FAN_M / m}
          strokeWidth={1.5 / k}
          strokeDasharray={`${5 / k} ${4 / k}`}
          className={`fill-teal-500/10 ${tone.stroke}`}
        />
      )}
      {a.type === "aircon" && (
        <line
          x1={a.x - dir.y * (HALF_AIRCON_M / m)}
          y1={a.y + dir.x * (HALF_AIRCON_M / m)}
          x2={a.x + dir.y * (HALF_AIRCON_M / m)}
          y2={a.y - dir.x * (HALF_AIRCON_M / m)}
          strokeWidth={5 / k}
          strokeLinecap="round"
          className={tone.stroke}
        />
      )}
      {on && a.type !== "ceiling-fan" && (
        <g strokeWidth={2 / k} strokeLinecap="round" className={tone.stroke}>
          <line x1={tail.x} y1={tail.y} x2={head.x} y2={head.y} />
          <polyline
            fill="none"
            strokeLinejoin="round"
            points={`${pt({ x: back.x + side.x, y: back.y + side.y })} ${pt(head)} ${pt({ x: back.x - side.x, y: back.y - side.y })}`}
          />
        </g>
      )}
      {selected && (
        <circle
          cx={c.x}
          cy={c.y}
          r={r + 3.5 / k}
          strokeWidth={2 / k}
          className="fill-none stroke-primary"
        />
      )}
      <circle
        cx={c.x}
        cy={c.y}
        r={r}
        strokeWidth={1.5 / k}
        className={`${tone.fill} stroke-background`}
      />
      <Icon
        x={c.x - icon / 2}
        y={c.y - icon / 2}
        width={icon}
        height={icon}
        className="text-white"
        aria-hidden
      />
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
  // The drift is an SVG animation, so React doesn't re-render every arrow each frame.
  const [still] = useState(reducedMotion);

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
        const tail = at;
        const tip = { x: tail.x + dir.x * len, y: tail.y + dir.y * len };
        const side = { x: -dir.y, y: dir.x };
        const head = 4 / k;
        const barbs = [1, -1].map((s) => ({
          x: tip.x - dir.x * head + side.x * head * 0.6 * s,
          y: tip.y - dir.y * head + side.y * head * 0.6 * s,
        }));
        const d = `M${tail.x},${tail.y} L${tip.x},${tip.y} M${barbs[0].x},${barbs[0].y} L${tip.x},${tip.y} L${barbs[1].x},${barbs[1].y}`;
        const opacity = (inside ? 0.45 + 0.55 * t : 0.35) * 1;
        // Each arrow drifts its own length along the flow, then starts again.
        const half = { x: (dir.x * len) / 2, y: (dir.y * len) / 2 };
        return (
          <g key={n} opacity={opacity}>
            {!still && (
              <animateTransform
                attributeName="transform"
                type="translate"
                from={`${-half.x} ${-half.y}`}
                to={`${half.x} ${half.y}`}
                dur="1s"
                begin={`${-(n % 7) / 7}s`}
                repeatCount="indefinite"
              />
            )}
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
/**
 * Square handles on the free ends of the selected wall: drag one to make the
 * wall longer or shorter. Ends joined to other walls don't get one.
 */
export function EndHandles({
  doc,
  wall,
  k,
}: {
  doc: Doc;
  wall: EditorWall;
  k: number;
}) {
  const size = 12 / k;
  return (
    <>
      {[wall.from, wall.to]
        .filter((id) => nodeRole(doc, id) === "end")
        .map((id) => doc.nodes.find((n) => n.id === id))
        .filter((n) => !!n)
        .map((n) => (
          <rect
            key={n.id}
            x={n.x - size / 2}
            y={n.y - size / 2}
            width={size}
            height={size}
            rx={3 / k}
            strokeWidth={2 / k}
            className="fill-card stroke-primary"
            pointerEvents="none"
          />
        ))}
    </>
  );
}

/** The places a door panel fits on a partition, as dashed targets with a plus. */
export function DoorSlots({
  doc,
  slots,
  k,
}: {
  doc: Doc;
  slots: { wallId: string; offset: number; width: number }[];
  k: number;
}) {
  const across = 18 / k;
  return (
    <>
      {slots.map((slot) => {
        const wall = doc.walls.find((w) => w.id === slot.wallId);
        const geo = wall && pointOnWall(doc, wall, slot.offset);
        if (!geo) return null;
        const { u, n, point } = geo;
        const at = (along: number, side: number) => ({
          x: point.x + u.x * along + n.x * side,
          y: point.y + u.y * along + n.y * side,
        });
        const mid = at(slot.width / 2, 0);
        const plus = 5 / k;
        return (
          <g key={`${slot.wallId}-${slot.offset}`}>
            <polygon
              points={[
                at(0, -across / 2),
                at(slot.width, -across / 2),
                at(slot.width, across / 2),
                at(0, across / 2),
              ]
                .map(pt)
                .join(" ")}
              strokeWidth={1.5 / k}
              strokeDasharray={`${4 / k} ${3 / k}`}
              strokeLinejoin="round"
              className="fill-ring/15 stroke-ring transition-colors hover:fill-ring/35"
            />
            <path
              d={`M ${mid.x - plus} ${mid.y} H ${mid.x + plus} M ${mid.x} ${mid.y - plus} V ${mid.y + plus}`}
              strokeWidth={2 / k}
              strokeLinecap="round"
              className="stroke-foreground"
              pointerEvents="none"
            />
          </g>
        );
      })}
    </>
  );
}

/**
 * How far the selected door or window sits from each end of its wall,
 * measured from where the wall is built (outside any building wall).
 */
export function OpeningDimensions({
  doc,
  opening,
  span,
  k,
}: {
  doc: Doc;
  opening: EditorOpening;
  span: { start: number; end: number };
  k: number;
}) {
  const wall = doc.walls.find((w) => w.id === opening.wallId);
  const geo = wall && pointOnWall(doc, wall, 0);
  if (!doc.scale || !wall || !geo) return null;
  const scale = doc.scale;
  const at = (along: number) => ({
    x: geo.a.x + geo.u.x * along,
    y: geo.a.y + geo.u.y * along,
  });
  const gap = wall.thickness / 2 + 14 / k;
  return (
    <>
      {[
        [span.start, opening.offset],
        [opening.offset + opening.width, span.end],
      ]
        .filter(([from, to]) => to - from > EPS)
        .map(([from, to]) => (
          <DimensionLine
            key={from}
            a={at(from)}
            b={at(to)}
            k={k}
            away={geo.n}
            gap={gap}
            label={formatMm(toMetres(scale, to - from))}
          />
        ))}
    </>
  );
}
