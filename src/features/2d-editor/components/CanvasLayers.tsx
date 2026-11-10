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
              ? `${ACCENT.fill} stroke-card`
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
