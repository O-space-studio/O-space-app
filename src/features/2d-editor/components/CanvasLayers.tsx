import { faceLength, leftNormal, type Face, type WallFaces } from "../faces";
import {
  EPS,
  formatMetres,
  isAxisAligned,
  pointOnWall,
  solidSpans,
  toMetres,
  wallLength,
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
  const half = wall.thickness / 2;
  const left = leftNormal(u);
  const across = (d: number, sign: 1 | -1) => ({
    x: a.x + u.x * d + left.x * half * sign,
    y: a.y + u.y * d + left.y * half * sign,
  });

  // Each solid stretch keeps the mitred corners at the wall's own ends.
  const pieces = solidSpans(doc, wall, length).map(([s0, s1]) => {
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
      {highlight && (
        <polygon
          points={faces.outline.map(pt).join(" ")}
          strokeWidth={10 / k}
          strokeLinejoin="round"
          className={
            highlight === "selected"
              ? "fill-primary/30 stroke-primary/30"
              : "fill-primary/15 stroke-primary/15"
          }
        />
      )}
      {pieces.map((piece, i) => (
        <polygon
          key={i}
          points={piece.map(pt).join(" ")}
          strokeWidth={0.75 / k}
          strokeLinejoin="round"
          className={`${FILL[tone]} ${STROKE[tone]}`}
        />
      ))}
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
      ? "stroke-primary/70"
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
                ? "stroke-primary/15"
                : "stroke-destructive/20"
              : highlight === "selected"
                ? "stroke-primary/30"
                : "stroke-primary/15"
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

/** Centreline length of every wall, shown only once the scale is known. */
export function Dimensions({ doc, k }: { doc: Doc; k: number }) {
  if (!doc.scale) return null;
  const scale = doc.scale;
  return (
    <>
      {doc.walls.map((w) => {
        const geo = pointOnWall(doc, w, wallLength(doc, w) / 2);
        if (!geo) return null;
        const off = w.thickness / 2 + 11 / k;
        return (
          <Label
            key={w.id}
            k={k}
            at={{
              x: geo.point.x + geo.n.x * off,
              y: geo.point.y + geo.n.y * off,
            }}
          >
            {formatMetres(toMetres(scale, geo.length))}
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
              ? "fill-background stroke-primary"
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
  return kind === "node" || kind === "corner" ? (
    <circle
      cx={at.x}
      cy={at.y}
      r={7 / k}
      fill="none"
      strokeWidth={1.5 / k}
      className="stroke-primary"
    />
  ) : (
    <circle
      cx={at.x}
      cy={at.y}
      r={(kind === "none" ? 3 : 4.5) / k}
      className={kind === "none" ? "fill-primary/50" : "fill-primary"}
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
      strokeWidth={3 / k}
      strokeLinecap="round"
      className="stroke-primary"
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
      className="stroke-primary/35"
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
        className="fill-primary/25 stroke-primary"
      />
      <Label at={label} k={k}>
        New wall
      </Label>
    </g>
  );
}
