import { EPS, dist, nodeMap, openingsOn, type Vec } from "./geometry";
import {
  direction,
  leftNormal,
  lineThrough,
  type Side,
  type WallFaces,
} from "./faces";
import type { Doc, EditorWall, Ruler } from "./types";

/**
 * Where a new wall goes when it is placed by measuring along a face.
 *
 * The measured length is taken to end at the new wall's near face, so the
 * room on the measured side is exactly that wide. The new wall therefore sits
 * just past the mark (away from where the measurement started), and its
 * centreline is half its thickness further on. `flipped` puts it on the other
 * side of the mark instead.
 */
export interface Placement {
  host: EditorWall;
  side: Side;
  /** On the host's centreline: where the new wall's centreline starts. */
  anchor: Vec;
  /** The new wall's footprint on the host face: `mark` is its near face. */
  mark: Vec;
  farEdge: Vec;
  /** Unit direction the new wall grows in, out of the face. */
  out: Vec;
}

export function placeFromMeasurement(
  doc: Doc,
  faces: Map<string, WallFaces>,
  ruler: Ruler,
  thickness: number,
  flipped: boolean,
): Placement | null {
  if (!ruler.b) return null;
  const line = lineThrough(doc, faces, ruler.a, ruler.b);
  if (!line?.side) return null;
  const host = line.wall;
  const nodes = nodeMap(doc);
  const a = nodes.get(host.from);
  const b = nodes.get(host.to);
  if (!a || !b) return null;
  const u = direction(a, b);
  const length = dist(a, b);

  const measured =
    (ruler.b.x - ruler.a.x) * u.x + (ruler.b.y - ruler.a.y) * u.y;
  if (Math.abs(measured) < EPS) return null;
  const away = Math.sign(measured) * (flipped ? -1 : 1);

  const mark = ruler.b;
  const markAlong = (mark.x - a.x) * u.x + (mark.y - a.y) * u.y;
  const centreAlong = markAlong + (away * thickness) / 2;
  const nearEnd = Math.min(markAlong, markAlong + away * thickness);
  const farEnd = Math.max(markAlong, markAlong + away * thickness);
  // The whole footprint must sit on the host, clear of doors and windows.
  if (nearEnd < -EPS || farEnd > length + EPS) return null;
  const blocked = openingsOn(doc, host.id).some(
    (o) => nearEnd < o.offset + o.width - EPS && o.offset < farEnd - EPS,
  );
  if (blocked) return null;

  const outward = leftNormal(u);
  const out = line.side === "left" ? outward : { x: -outward.x, y: -outward.y };
  return {
    host,
    side: line.side,
    anchor: { x: a.x + u.x * centreAlong, y: a.y + u.y * centreAlong },
    mark,
    farEdge: {
      x: mark.x + u.x * away * thickness,
      y: mark.y + u.y * away * thickness,
    },
    out,
  };
}
