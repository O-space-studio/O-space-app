import type { Grid } from "./airflow";

/**
 * Isovists: what can be seen from a point on the floor, on the same 1.2 m
 * slice grid the airflow uses. Sight stops at walls the slice cuts and at the
 * outdoors, so a window shows its own gap but not the street. Doorways are
 * see-through whether or not the door is open: a door is a way through.
 */

/** Rays round a single viewpoint; enough for a smooth outline. */
export const EYE_RAYS = 720;
/** Rays from each sampled cell of the whole-plan field. */
const FIELD_RAYS = 64;
/** The field samples every `FIELD_STRIDE`th cell each way and fills the rest. */
const FIELD_STRIDE = 2;

export interface Isovist {
  /** The visible outline, as 3D floor points (x = east, z = south), in metres. */
  polygon: { x: number; z: number }[];
  areaM2: number;
  perimeterM: number;
  /** The furthest and the mean distance seen, in metres. */
  maxRadialM: number;
  meanRadialM: number;
  /** 4πA/P²: 1 for a circle, smaller for long or jagged views. */
  compactness: number;
}

export interface VisField {
  nx: number;
  nz: number;
  cell: number;
  /** 3D position of the grid's north-west corner. */
  x0: number;
  z0: number;
  /** 1 where the cell is open floor inside the building. */
  inside: Uint8Array;
  /** Visible area from each indoor cell, m². */
  area: Float32Array;
  /** Furthest distance seen from each indoor cell, m. */
  maxM: Float32Array;
  /** Mean of `area` over the indoor cells. */
  meanAreaM2: number;
}

/** Whether a cell is open indoor floor: the only cells sight can pass through. */
export const seeThrough = (g: Grid, k: number) => !g.solid[k] && g.out[k] < 0;

/**
 * How far a ray from (x, z) at `angle` (radians, 0 = east, π/2 = south) goes
 * before it enters a cell that blocks sight. Walks the grid cell by cell
 * (Amanatides & Woo), so it can't step over a thin wall.
 */
export function castRay(g: Grid, x: number, z: number, angle: number) {
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  let i = Math.floor((x - g.minX) / g.cell);
  let j = Math.floor((z - g.minZ) / g.cell);
  const inGrid = () => i >= 0 && i < g.nx && j >= 0 && j < g.nz;
  if (!inGrid() || !seeThrough(g, j * g.nx + i)) return 0;
  const stepI = dx > 0 ? 1 : -1;
  const stepJ = dz > 0 ? 1 : -1;
  // Distance along the ray to the next vertical and horizontal grid line, and between them.
  const edge = (p: number, origin: number, d: number, step: number) => {
    if (d === 0) return Infinity;
    const cellIndex = Math.floor((p - origin) / g.cell);
    const next = origin + (cellIndex + (step > 0 ? 1 : 0)) * g.cell;
    return (next - p) / d;
  };
  let tI = edge(x, g.minX, dx, stepI);
  let tJ = edge(z, g.minZ, dz, stepJ);
  const dI = dx === 0 ? Infinity : g.cell / Math.abs(dx);
  const dJ = dz === 0 ? Infinity : g.cell / Math.abs(dz);
  for (;;) {
    let t: number;
    if (tI < tJ) {
      t = tI;
      tI += dI;
      i += stepI;
    } else {
      t = tJ;
      tJ += dJ;
      j += stepJ;
    }
    if (!inGrid() || !seeThrough(g, j * g.nx + i)) return t;
  }
}

/** Distances seen round (x, z), one per ray, evenly spaced from due east. */
function radials(g: Grid, x: number, z: number, rays: number) {
  const d = new Float32Array(rays);
  for (let r = 0; r < rays; r++) {
    d[r] = castRay(g, x, z, (2 * Math.PI * r) / rays);
  }
  return d;
}

/** The isovist from a 3D floor point. Null if the point isn't on open indoor floor. */
export function isovist(
  g: Grid,
  x: number,
  z: number,
  rays = EYE_RAYS,
): Isovist | null {
  const k = g.at(x, z);
  if (k < 0 || !seeThrough(g, k)) return null;
  const d = radials(g, x, z, rays);
  const polygon = Array.from(d, (r, n) => {
    const a = (2 * Math.PI * n) / rays;
    return { x: x + r * Math.cos(a), z: z + r * Math.sin(a) };
  });
  let area = 0;
  let perimeter = 0;
  for (let n = 0; n < rays; n++) {
    const p = polygon[n];
    const q = polygon[(n + 1) % rays];
    area += p.x * q.z - q.x * p.z;
    perimeter += Math.hypot(q.x - p.x, q.z - p.z);
  }
  const areaM2 = Math.abs(area) / 2;
  let max = 0;
  let sum = 0;
  for (const r of d) {
    max = Math.max(max, r);
    sum += r;
  }
  return {
    polygon,
    areaM2,
    perimeterM: perimeter,
    maxRadialM: max,
    meanRadialM: sum / rays,
    compactness: perimeter > 0 ? (4 * Math.PI * areaM2) / perimeter ** 2 : 0,
  };
}

/**
 * Visible area and furthest view from every indoor cell. Each ray is a thin
 * sector, so the area is ½ Σ d² Δθ. Every `FIELD_STRIDE`th cell is cast and
 * its neighbours share its value, falling back to their own cast when the
 * shared cell is a wall.
 */
export function visibilityField(
  g: Grid,
  rays = FIELD_RAYS,
  stride = FIELD_STRIDE,
): VisField {
  const { nx, nz, n, cell, minX, minZ } = g;
  const inside = new Uint8Array(n);
  const area = new Float32Array(n);
  const maxM = new Float32Array(n);
  const done = new Uint8Array(n);
  const sector = Math.PI / rays; // ½ Δθ
  const cast = (k: number) => {
    if (done[k]) return;
    const i = k % nx;
    const j = (k - i) / nx;
    const d = radials(
      g,
      minX + (i + 0.5) * cell,
      minZ + (j + 0.5) * cell,
      rays,
    );
    let a = 0;
    let m = 0;
    for (const r of d) {
      a += r * r;
      m = Math.max(m, r);
    }
    area[k] = a * sector;
    maxM[k] = m;
    done[k] = 1;
  };
  let total = 0;
  let count = 0;
  for (let k = 0; k < n; k++) {
    if (!seeThrough(g, k)) continue;
    inside[k] = 1;
    const i = k % nx;
    const j = (k - i) / nx;
    const anchor = (j - (j % stride)) * nx + (i - (i % stride));
    const from = seeThrough(g, anchor) ? anchor : k;
    cast(from);
    area[k] = area[from];
    maxM[k] = maxM[from];
    total += area[k];
    count++;
  }
  return {
    nx,
    nz,
    cell,
    x0: minX,
    z0: minZ,
    inside,
    area,
    maxM,
    meanAreaM2: count ? total / count : 0,
  };
}
