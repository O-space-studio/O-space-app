import { AirVent, Fan, PersonStanding } from "lucide-react";
import { memo, useEffect, useId, useMemo, useRef } from "react";
import { cn } from "cn";
// Wall, opening, node and dimension layers are memo()ed: panning and hovering
// re-render the canvas but leave their props unchanged.
import type { Appliance } from "@/lib/schema";
import { blowDir, type AirField } from "../airflow";
import { heatLevel, speedColour, type CellField } from "../analysis";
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
  fromMetres,
  isAxisAligned,
  pointOnWall,
  solidSpans,
  toMetres,
  type Vec,
} from "../geometry";
import { splitGlass } from "../glass";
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
import type { Rect } from "../outline";
import type { DocShape } from "../outlineDoc";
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
  inShape = false,
}: {
  doc: Doc;
  wall: EditorWall;
  faces: WallFaces | undefined;
  phase: Phase;
  k: number;
  highlight: "selected" | "hover" | null;
  /**
   * Its body is drawn by `WallOutlines`, with the walls it meets, so only
   * its panel lines and highlight are drawn here. Doubtful reads still
   * draw their own red body.
   */
  inShape?: boolean;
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
  const built = wallPieces(doc, wall) ?? [];
  // A seam wherever a panel or starter meets the next.
  const solid = (p?: { kind: string }) =>
    p?.kind === "panel" || p?.kind === "starter";
  const joints = built
    .filter((p, i, all) => solid(p) && solid(all[i + 1]))
    .map((p) => p.to);
  // Starters stretch, so each is tinted, with a spring down its middle.
  const starters = built.filter((p) => p.kind === "starter");
  const half = wall.thickness / 2;
  const left = leftNormal(u);
  const across = (d: number, sign: 1 | -1) => ({
    x: a.x + u.x * d + left.x * half * sign,
    y: a.y + u.y * d + left.y * half * sign,
  });

  // Each solid stretch keeps the mitred corners at the wall's own ends.
  const spans = solidSpans(doc, wall, length);
  const ownBody = !inShape || tone === "low" || tone === "medium";
  const pieces = (ownBody ? spans : []).map(([s0, s1]) => {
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
      {starters.map((p) => {
        const teeth = 4;
        const spring = Array.from({ length: teeth * 2 + 1 }, (_, i) => {
          const d = p.from + ((p.to - p.from) * i) / (teeth * 2);
          const side = i === 0 || i === teeth * 2 ? 0 : i % 2 ? 1 : -1;
          return {
            x: a.x + u.x * d + left.x * half * 0.55 * side,
            y: a.y + u.y * d + left.y * half * 0.55 * side,
          };
        });
        return (
          <g key={`starter-${p.from}`} pointerEvents="none">
            <polygon
              points={[
                across(p.from, 1),
                across(p.to, 1),
                across(p.to, -1),
                across(p.from, -1),
              ]
                .map(pt)
                .join(" ")}
              className="fill-primary/20"
            />
            <polyline
              points={spring.map(pt).join(" ")}
              fill="none"
              strokeWidth={1 / k}
              strokeLinejoin="round"
              className="stroke-primary"
            />
          </g>
        );
      })}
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

/** Where two rectangles touch along an edge: that stretch of it, if any. */
function seamOf(a: Rect, b: Rect): [Point, Point] | null {
  const near = (p: number, q: number) => Math.abs(p - q) <= 1e-6;
  const y0 = Math.max(a.y0, b.y0);
  const y1 = Math.min(a.y1, b.y1);
  const x0 = Math.max(a.x0, b.x0);
  const x1 = Math.min(a.x1, b.x1);
  for (const x of [a.x0, a.x1]) {
    if ((near(x, b.x0) || near(x, b.x1)) && y1 - y0 > 1e-6) {
      return [
        { x, y: y0 },
        { x, y: y1 },
      ];
    }
  }
  for (const y of [a.y0, a.y1]) {
    if ((near(y, b.y0) || near(y, b.y1)) && x1 - x0 > 1e-6) {
      return [
        { x: x0, y },
        { x: x1, y },
      ];
    }
  }
  return null;
}

/**
 * The walls' bodies, one outline per shape: each block of the flat's own
 * walls, and each ö.Wall joined into one piece. Where two solid blocks meet,
 * a thin line shows the seam; outlined blocks show it with their own edges.
 * Doors and windows cut gaps through them, with a line across the wall at
 * each side of the gap.
 */
export const WallOutlines = memo(function WallOutlines({
  doc,
  shapes,
  k,
}: {
  doc: Doc;
  shapes: DocShape[];
  k: number;
}) {
  const mask = useId();
  // Seams between solid blocks of the flat's walls, drawn in the page's own
  // colour so they read as a gap in the fill.
  const solid = shapes.filter((s) => {
    const [origin, kind] = s.group.split(":");
    return (
      origin === "imported" && kind !== "non-structural" && kind !== "gable-end"
    );
  });
  const seams = solid.flatMap((a, i) =>
    solid.slice(i + 1).flatMap((b) => {
      const seam = seamOf(a.pieces[0], b.pieces[0]);
      return seam ? [seam] : [];
    }),
  );
  // Each opening's footprint, a little deeper than its wall so the outline
  // stroke is cut too, and its two jambs.
  const cuts = doc.openings.flatMap((o) => {
    const wall = doc.walls.find((w) => w.id === o.wallId);
    const geo = wall && pointOnWall(doc, wall, o.offset);
    if (!wall || !geo) return [];
    const { u, n, point: a } = geo;
    const b = { x: a.x + u.x * o.width, y: a.y + u.y * o.width };
    const across = (p: Point, d: number) => ({
      x: p.x + n.x * d,
      y: p.y + n.y * d,
    });
    const half = wall.thickness / 2;
    const deep = half + 1 / k;
    return [
      {
        id: o.id,
        tone: toneOf("edit", wall),
        gap: [
          across(a, deep),
          across(b, deep),
          across(b, -deep),
          across(a, -deep),
        ],
        jambs: [
          [across(a, half), across(a, -half)],
          [across(b, half), across(b, -half)],
        ],
      },
    ];
  });
  return (
    <g>
      <defs>
        <mask
          id={mask}
          maskUnits="userSpaceOnUse"
          x={-1e6}
          y={-1e6}
          width={2e6}
          height={2e6}
        >
          <rect x={-1e6} y={-1e6} width={2e6} height={2e6} fill="white" />
          {cuts.map((c) => (
            <polygon key={c.id} points={c.gap.map(pt).join(" ")} fill="black" />
          ))}
        </mask>
      </defs>
      <g mask={`url(#${mask})`}>
        {shapes.map((shape, i) => {
          const [origin, kind] = shape.group.split(":");
          const tone: Tone = origin === "user" ? "user" : "imported";
          const hollow = kind === "non-structural" || kind === "gable-end";
          const outlined = hollow || tone === "user";
          return (
            <path
              key={i}
              d={shape.rings
                .map((r) => `M ${r.map(pt).join(" L ")} Z`)
                .join(" ")}
              fillRule="evenodd"
              strokeWidth={(outlined ? 1.5 : 0.75) / k}
              strokeLinejoin="miter"
              className={`${hollow ? "fill-background" : FILL[tone]} ${STROKE[tone]}`}
            />
          );
        })}
        {seams.map(([p, q], i) => (
          <line
            key={`seam-${i}`}
            x1={p.x}
            y1={p.y}
            x2={q.x}
            y2={q.y}
            strokeWidth={1 / k}
            className="stroke-background"
          />
        ))}
      </g>
      {cuts.flatMap((c) =>
        c.jambs.map(([p, q], j) => (
          <line
            key={`${c.id}-${j}`}
            x1={p.x}
            y1={p.y}
            x2={q.x}
            y2={q.y}
            strokeWidth={1.5 / k}
            className={STROKE[c.tone]}
          />
        )),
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
  // Where one glass panel meets the next, along the opening from its start.
  const glassJoints: number[] = [];
  if (opening.type === "window" && wall.origin === "user" && doc.scale) {
    const mm = Math.round(toMetres(doc.scale, opening.width) * 1000);
    let at = 0;
    for (const w of splitGlass(mm).slice(0, -1)) {
      at += fromMetres(doc.scale, w / 1000);
      glassJoints.push(at);
    }
  }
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
      {/* Glass in an ö.Wall is separate panels: a tick at each joint. */}
      {glassJoints.length > 0 && (
        <path
          d={glassJoints
            .map((at) => {
              const p = { x: start.x + u.x * at, y: start.y + u.y * at };
              return `M ${pt({ x: p.x - n.x * (t / 2), y: p.y - n.y * (t / 2) })} L ${pt({ x: p.x + n.x * (t / 2), y: p.y + n.y * (t / 2) })}`;
            })
            .join(" ")}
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

/**
 * The corners of wall outlines. They aren't dragged; they're where new walls
 * can start, so they show while drawing and on the selected wall.
 */
export function CornerDots({
  corners,
  k,
}: {
  corners: { p: Vec; reflex: boolean }[];
  k: number;
}) {
  return (
    <>
      {/* Shapes that touch share corners, so the position alone isn't unique. */}
      {corners.map((c, i) => (
        <circle
          key={i}
          cx={c.p.x}
          cy={c.p.y}
          r={(c.reflex ? 2.5 : 3) / k}
          strokeWidth={1 / k}
          className={
            c.reflex
              ? "fill-card stroke-muted-foreground"
              : "fill-muted-foreground stroke-card"
          }
          pointerEvents="none"
        />
      ))}
    </>
  );
}

/** The joints between ö.Wall runs: squares the wall's thickness. */
export function JointSquares({
  joints,
  k,
}: {
  joints: { x0: number; y0: number; x1: number; y1: number }[];
  k: number;
}) {
  return (
    <>
      {joints.map((j, i) => (
        <rect
          key={i}
          x={j.x0}
          y={j.y0}
          width={j.x1 - j.x0}
          height={j.y1 - j.y0}
          strokeWidth={1 / k}
          className="fill-amber-400/80 stroke-amber-700"
          pointerEvents="none"
        />
      ))}
    </>
  );
}

/** A + past each free ö.Wall end, where a corner joint can be added. */
export function JointPlus({ at, k }: { at: Vec[]; k: number }) {
  const r = 6 / k;
  return (
    <>
      {at.map((p, i) => (
        <g key={i} pointerEvents="none">
          <circle
            cx={p.x}
            cy={p.y}
            r={r}
            strokeWidth={1.25 / k}
            className="fill-card stroke-amber-700 dark:stroke-amber-400"
          />
          <path
            d={`M${p.x - r / 2} ${p.y}H${p.x + r / 2}M${p.x} ${p.y - r / 2}V${p.y + r / 2}`}
            strokeWidth={1.25 / k}
            className="stroke-amber-700 dark:stroke-amber-400"
          />
        </g>
      ))}
    </>
  );
}

/**
 * A handle in the middle of each face that can be dragged. A square resizes
 * the wall: that face moves, the wall gets longer, shorter, thicker or
 * thinner. A triangle (`move`), pointing out from the face, moves the wall
 * itself, as an ö.Wall run slides across with its joints.
 */
/** How close, in screen pixels, a press or hover must be to take a face handle. */
export const HANDLE_PX = 14;

export function FaceHandles({
  handles,
  active,
  k,
}: {
  handles: { at: Vec; out: Vec; move?: boolean }[];
  /** The handle being dragged or hovered, by index. */
  active?: number;
  k: number;
}) {
  const size = 12 / k;
  return (
    <>
      {handles.map((h, i) => {
        const cursor = h.out.x !== 0 ? "cursor-ew-resize" : "cursor-ns-resize";
        // The whole area a press takes, so the resize cursor shows across it.
        const hit = (
          <circle
            cx={h.at.x}
            cy={h.at.y}
            r={HANDLE_PX / k}
            className={cn("fill-transparent", cursor)}
          />
        );
        const className = cn(
          cursor,
          i === active
            ? `${ACCENT.fill} stroke-card`
            : "fill-card stroke-primary",
        );
        if (h.move) {
          const s = size * 1.25;
          const across = { x: -h.out.y, y: h.out.x };
          const at = (along: number, side: number) => ({
            x: h.at.x + h.out.x * along * s + across.x * side * s,
            y: h.at.y + h.out.y * along * s + across.y * side * s,
          });
          return (
            <g key={i}>
              {hit}
              <polygon
                points={[at(0.65, 0), at(-0.35, 0.55), at(-0.35, -0.55)]
                  .map((p) => `${p.x},${p.y}`)
                  .join(" ")}
                strokeWidth={1.5 / k}
                strokeLinejoin="round"
                className={className}
              />
            </g>
          );
        }
        return (
          <g key={i}>
            {hit}
            <rect
              x={h.at.x - size / 2}
              y={h.at.y - size / 2}
              width={size}
              height={size}
              rx={2 / k}
              strokeWidth={1.5 / k}
              className={className}
            />
          </g>
        );
      })}
    </>
  );
}

/** The rectangle of wall being drawn; red where it can't go. */
export function RectGhost({
  rect,
  valid,
  k,
}: {
  rect: { x0: number; y0: number; x1: number; y1: number };
  valid: boolean;
  k: number;
}) {
  return (
    <rect
      x={rect.x0}
      y={rect.y0}
      width={rect.x1 - rect.x0}
      height={rect.y1 - rect.y0}
      strokeWidth={1.5 / k}
      strokeDasharray={`${4 / k} ${3 / k}`}
      className={
        valid
          ? "fill-ring/25 stroke-ring"
          : "fill-destructive/20 stroke-destructive"
      }
      pointerEvents="none"
    />
  );
}

/** The piece of wall that's selected or under the cursor, outlined. */
export function PieceOutline({
  rect,
  selected,
  k,
}: {
  rect: { x0: number; y0: number; x1: number; y1: number };
  selected: boolean;
  k: number;
}) {
  return (
    <rect
      x={rect.x0}
      y={rect.y0}
      width={rect.x1 - rect.x0}
      height={rect.y1 - rect.y0}
      strokeWidth={(selected ? 2 : 1.5) / k}
      className={
        selected
          ? "fill-primary/15 stroke-primary"
          : "fill-primary/5 stroke-primary/60"
      }
      pointerEvents="none"
    />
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
  blues = false,
  tint,
}: {
  doc: Doc;
  field: CellField;
  lo?: number;
  hi?: number;
  /** "sqrt" lifts low values, so gentle air still shows next to a strong draught. */
  scale?: "linear" | "sqrt";
  /** Air speed: pale to deep blue (see `speedColour`) rather than blue to red. */
  blues?: boolean;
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
      const [r, g, b] = blues ? speedColour(t) : hsl(0.66 * (1 - t), 0.85, 0.5);
      // Air speed is opaque, so pale still air doesn't fade into the white page.
      image.data.set([r, g, b, blues ? 255 : 150], k * 4);
    }
    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL();
  }, [field, lo, hi, scale, blues, tint]);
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
        r={14 / k}
        strokeWidth={2 / k}
        className={cn(
          "stroke-background",
          isovist ? "fill-primary" : "fill-destructive",
        )}
      />
      <PersonStanding
        x={eye.x - 10 / k}
        y={eye.y - 10 / k}
        width={20 / k}
        height={20 / k}
        className="text-primary-foreground"
      />
      <text
        x={eye.x}
        y={eye.y + 30 / k}
        textAnchor="middle"
        fontSize={14 / k}
        strokeWidth={4 / k}
        paintOrder="stroke"
        className="fill-foreground stroke-background font-medium"
      >
        Viewer
      </text>
    </g>
  );
}

/** A room's name on the plan, as a chip that selects the room when clicked. */
/** A room label's text and size, in drawing units at zoom `k`. */
export function roomLabelSize(
  name: string,
  status: "ok" | "fix" | "check" | null,
  k: number,
) {
  const mark =
    status === "ok"
      ? " ✓"
      : status === "fix"
        ? " !"
        : status === "check"
          ? " ?"
          : "";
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
  /**
   * Whether the room meets all its goals, or has something to fix; or
   * "check", for a room we only guessed the type of, until it's confirmed.
   */
  status: "ok" | "fix" | "check" | null;
  selected: boolean;
  k: number;
  /** Absent: the label only says the name. */
  onSelect?: () => void;
}) {
  const { text, w, h } = roomLabelSize(name, status, k);
  return (
    <g
      className="group cursor-pointer outline-none"
      role={onSelect && "button"}
      tabIndex={onSelect && 0}
      aria-label={onSelect && `Room: ${text}`}
      onPointerDown={(e) => {
        // Selecting a room, not moving the eye or panning underneath.
        e.stopPropagation();
        onSelect?.();
      }}
      onKeyDown={(e) => {
        if (!onSelect || (e.key !== "Enter" && e.key !== " ")) return;
        // Not the editor's shortcuts too (Space pans).
        e.preventDefault();
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* The keyboard focus ring. */}
      <rect
        x={at.x - w / 2 - 3 / k}
        y={at.y - h / 2 - 3 / k}
        width={w + 6 / k}
        height={h + 6 / k}
        rx={h / 2 + 3 / k}
        strokeWidth={2 / k}
        className="fill-none stroke-ring opacity-0 group-focus-visible:opacity-100"
      />
      <rect
        x={at.x - w / 2}
        y={at.y - h / 2}
        width={w}
        height={h}
        rx={h / 2}
        strokeWidth={1.5 / k}
        strokeDasharray={
          status === "check" && !selected ? `${4 / k} ${3 / k}` : undefined
        }
        className={
          selected
            ? "fill-blue-500 stroke-blue-500"
            : status === "check"
              ? "fill-background/90 stroke-ring"
              : status === "fix"
                ? // Amber is a fixed colour, so it needs its own dark shade
                  // (and text to match below), as the theme won't flip it.
                  "fill-amber-50 stroke-amber-500 dark:fill-amber-950"
                : "fill-background/90 stroke-foreground/20"
        }
      />
      <text
        x={at.x}
        y={at.y}
        fontSize={14 / k}
        textAnchor="middle"
        dominantBaseline="central"
        className={
          selected
            ? "fill-white"
            : status === "fix"
              ? "fill-amber-950 dark:fill-amber-50"
              : "fill-foreground"
        }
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
  // The "Off" label under it.
  if (a.on === false) {
    keepOut.push({ c: { x: c.x, y: c.y + r + 9 / k }, r: 8 / k });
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
  onOpen,
}: {
  doc: Doc;
  appliance: Omit<Appliance, "id">;
  k: number;
  selected?: boolean;
  ghost?: boolean;
  /** A left press on it: to select it and start dragging it. */
  onPress?: (e: React.PointerEvent<SVGGElement>) => void;
  /** Enter or Space on it, to open it from the keyboard. */
  onOpen?: () => void;
}) {
  const m = doc.scale?.metresPerUnit;
  if (!m) return null;
  const on = a.on !== false;
  const name = `${APPLIANCE_NAMES[a.type]}${on ? "" : " (off)"}`;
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
      className={onPress ? "group cursor-grab outline-none" : undefined}
      role={onOpen ? "button" : undefined}
      tabIndex={onOpen ? 0 : undefined}
      aria-label={onOpen ? name : undefined}
      onKeyDown={
        onOpen &&
        ((e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          onOpen();
        })
      }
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
      <title>{name}</title>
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
      {!on && (
        // Struck through and labelled, so off doesn't rest on colour alone.
        <g>
          <line
            x1={c.x - r * 0.75}
            y1={c.y + r * 0.75}
            x2={c.x + r * 0.75}
            y2={c.y - r * 0.75}
            strokeWidth={2.5 / k}
            strokeLinecap="round"
            className="stroke-foreground"
          />
          <text
            x={c.x}
            y={c.y + r + 12 / k}
            textAnchor="middle"
            fontSize={11 / k}
            strokeWidth={3 / k}
            paintOrder="stroke"
            className="fill-foreground stroke-background font-medium"
          >
            Off
          </text>
        </g>
      )}
      {onOpen && (
        <circle
          cx={c.x}
          cy={c.y}
          r={r + 6 / k}
          strokeWidth={2 / k}
          className="fill-none stroke-ring opacity-0 group-focus-visible:opacity-100"
        />
      )}
    </g>
  );
}

/** A room divider: splits a room for the analysis, not a wall. */
export function DividerLine({
  a,
  b,
  k,
  ghost = false,
  active = false,
  hovered = false,
}: {
  a: Vec;
  b: Vec;
  k: number;
  ghost?: boolean;
  /** Picked on the plan. */
  active?: boolean;
  /** Under the cursor, so it can be picked. */
  hovered?: boolean;
}) {
  return (
    <g pointerEvents="none">
      {active && (
        <line
          x1={a.x}
          y1={a.y}
          x2={b.x}
          y2={b.y}
          strokeWidth={12 / k}
          strokeLinecap="round"
          className="stroke-ring/60"
        />
      )}
      <line
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        strokeWidth={(hovered || active ? 3.5 : 2.5) / k}
        strokeDasharray={`${8 / k} ${5 / k}`}
        strokeLinecap="round"
        className={ghost ? "stroke-violet-500/60" : "stroke-violet-500"}
      />
      {/* Ends: outlined, so where two boundaries meet reads as one point. */}
      {(ghost ? [a] : [a, b]).map((p, i) => (
        <circle
          key={i}
          cx={p.x}
          cy={p.y}
          r={4.5 / k}
          strokeWidth={1.5 / k}
          className="fill-violet-500 stroke-background"
        />
      ))}
    </g>
  );
}

/** The ✕ on a picked boundary's middle, which deletes it. */
export function DividerDelete({
  a,
  b,
  k,
  onDelete,
}: {
  a: Vec;
  b: Vec;
  k: number;
  onDelete: () => void;
}) {
  const x = (a.x + b.x) / 2;
  const y = (a.y + b.y) / 2;
  const r = 10 / k;
  const arm = 3.5 / k;
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label="Delete zone divider"
      className="group cursor-pointer outline-none"
      onPointerDown={(e) => {
        e.stopPropagation();
        onDelete();
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        e.stopPropagation();
        onDelete();
      }}
    >
      <circle
        cx={x}
        cy={y}
        r={r}
        strokeWidth={1.5 / k}
        className="fill-background stroke-border group-hover:fill-muted group-focus-visible:stroke-ring"
      />
      <path
        d={`M${x - arm} ${y - arm}L${x + arm} ${y + arm}M${x + arm} ${y - arm}L${x - arm} ${y + arm}`}
        strokeWidth={1.75 / k}
        strokeLinecap="round"
        className="stroke-foreground"
      />
    </g>
  );
}

/**
 * How a piece on the plan is drawn: an idea's, or the dashed outline of a
 * space a layout suggests (picked is stronger).
 */
export type PieceTone = "idea" | "outline" | "outline-picked" | "suggestion";

const PIECE_TONE: Record<PieceTone, { shape: string; text: string }> = {
  idea: {
    shape: "fill-violet-400/40 stroke-violet-700",
    text: "fill-violet-950",
  },
  outline: {
    shape: "fill-secondary/20 stroke-primary/50",
    text: "fill-muted-foreground",
  },
  suggestion: {
    shape: "fill-muted/70 stroke-muted-foreground/50",
    text: "fill-muted-foreground",
  },
  "outline-picked": {
    shape: "fill-secondary/40 stroke-primary",
    text: "fill-primary",
  },
};

/** A piece of furniture on the plan: a box with its name (at `labelAt`, or its middle). */
export function FurniturePiece({
  label,
  corners,
  k,
  tone = "idea",
  labelAt,
}: {
  label: string;
  corners: Vec[];
  k: number;
  tone?: PieceTone;
  labelAt?: Vec;
}) {
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const cx = labelAt?.x ?? (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = labelAt?.y ?? (Math.min(...ys) + Math.max(...ys)) / 2;
  const dashed = tone === "outline" || tone === "outline-picked";
  return (
    <g pointerEvents="none">
      <polygon
        points={corners.map((c) => `${c.x},${c.y}`).join(" ")}
        strokeWidth={1.5 / k}
        strokeDasharray={dashed ? `${6 / k} ${4 / k}` : undefined}
        className={PIECE_TONE[tone].shape}
      />
      <text
        x={cx}
        y={cy}
        fontSize={10 / k}
        textAnchor="middle"
        dominantBaseline="central"
        className={PIECE_TONE[tone].text}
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

const STREAKS = 1500;
/** Opacity steps: one path each, so a frame sets a few attributes, not 1500 elements. */
const LEVELS = 6;
const REDUCED_MOTION =
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * White streaks drifting along the flow at its real speed, brighter and longer
 * where it's faster, as in the 3D view (`addAirflow`). They live outside React:
 * a new frame of the field swaps in under them, so they carry on rather than
 * starting over, and each animation frame only rewrites a few path strings.
 */
export function FlowArrows({ doc, field }: { doc: Doc; field: AirField }) {
  const paths = useRef<(SVGPathElement | null)[]>([]);
  const live = useRef(field);
  const indoor = useRef<number[]>([]);
  const draw = useRef<() => void>(() => {});

  useEffect(() => {
    live.current = field;
    const list: number[] = [];
    for (let k = 0; k < field.inside.length; k++)
      if (field.inside[k]) list.push(k);
    indoor.current = list;
    draw.current();
  }, [field]);

  useEffect(() => {
    // Each streak: floor position (x, z) in metres, age and lifetime in seconds.
    const at = new Float32Array(STREAKS * 2);
    const age = new Float32Array(STREAKS);
    const life = new Float32Array(STREAKS);
    const cellAt = (x: number, z: number) => {
      const f = live.current;
      const i = Math.floor((x - f.x0) / f.cell);
      const j = Math.floor((z - f.z0) / f.cell);
      const k = j * f.nx + i;
      return i >= 0 && i < f.nx && j >= 0 && j < f.nz && f.inside[k] ? k : -1;
    };
    const spawn = (n: number) => {
      const f = live.current;
      const list = indoor.current;
      age[n] = 0;
      life[n] = 1.5 + Math.random() * 2.5;
      if (!list.length) return;
      const k = list[Math.floor(Math.random() * list.length)];
      const i = k % f.nx;
      at[n * 2] = f.x0 + (i + Math.random()) * f.cell;
      at[n * 2 + 1] = f.z0 + ((k - i) / f.nx + Math.random()) * f.cell;
    };
    for (let n = 0; n < STREAKS; n++) {
      spawn(n);
      age[n] = Math.random() * life[n]; // so they don't all fade in together
    }

    const d: string[] = new Array(LEVELS);
    const line = (
      alpha: number,
      ax: number,
      az: number,
      bx: number,
      bz: number,
    ) => {
      const b = Math.ceil(alpha * LEVELS) - 1;
      if (b >= 0)
        d[b] +=
          `M${ax.toFixed(3)} ${az.toFixed(3)}L${bx.toFixed(3)} ${bz.toFixed(3)}`;
    };
    draw.current = () => {
      const f = live.current;
      d.fill("");
      for (let n = 0; n < STREAKS; n++) {
        const [x, z] = [at[n * 2], at[n * 2 + 1]];
        const k = cellAt(x, z);
        if (k < 0) continue;
        const l = heatLevel(f, k, "speed");
        const s = f.speed[k] || 1;
        const len = 0.08 + 0.35 * l;
        const mx = x - ((f.vx[k] / s) * len) / 2;
        const mz = z - ((f.vz[k] / s) * len) / 2;
        const fade = Math.min(1, age[n] / 0.4, (life[n] - age[n]) / 0.4);
        const alpha = Math.max(0, fade) * (0.2 + 0.8 * l);
        // Head bright, tail faint: the 3D streak's fade, in two steps.
        line(alpha, mx, mz, x, z);
        line(alpha * 0.35, mx * 2 - x, mz * 2 - z, mx, mz);
      }
      paths.current.forEach((p, b) => p?.setAttribute("d", d[b] || "M0 0"));
    };
    draw.current();
    if (REDUCED_MOTION) return;

    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const f = live.current;
      for (let n = 0; n < STREAKS; n++) {
        const k = cellAt(at[n * 2], at[n * 2 + 1]);
        age[n] += dt;
        if (k < 0 || age[n] > life[n]) {
          spawn(n);
          continue;
        }
        at[n * 2] += f.vx[k] * dt;
        at[n * 2 + 1] += f.vz[k] * dt;
      }
      draw.current();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  // Floor metres to drawing units, the same straight map as `fromFloor`.
  const centre = fromFloor(doc, { x: 0, y: 0 });
  if (!centre || !doc.scale) return null;
  return (
    <g
      pointerEvents="none"
      transform={`translate(${centre.x} ${centre.y}) scale(${1 / doc.scale.metresPerUnit})`}
    >
      {Array.from({ length: LEVELS }, (_, b) => (
        <path
          key={b}
          ref={(el) => {
            paths.current[b] = el;
          }}
          opacity={(b + 1) / LEVELS}
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
          strokeLinecap="round"
          fill="none"
          className="stroke-white"
        />
      ))}
    </g>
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
