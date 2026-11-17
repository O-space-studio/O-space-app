import type { Doc } from "./types";
import { buildScene } from "./walls3d";

/**
 * Cross-ventilation as 2D potential flow: a horizontal slice through the walls,
 * wind pressure falling steadily downwind outside, and air finding its way in
 * through doors and plan windows.
 *
 * shortcut: 2D, no eddies or stack effect, every plan window assumed open, and
 * flow is in relative units. Upgrade to a lattice Boltzmann solver if eddies
 * or real m³/s are needed.
 */

/** Where the wind comes from, as the (x, z) direction it blows towards (x = east, z = south). */
export const WINDS = {
  N: [0, 1],
  E: [-1, 0],
  S: [0, -1],
  W: [1, 0],
} as const;
export type Wind = keyof typeof WINDS;

const SLICE_M = 1.2; // through doors and windows, below their heads
const CELL_M = 0.1;
const MAX_CELLS = 200;
const MARGIN_M = 1;
/** Below this share of the outside wind's pressure gradient, air counts as still. */
const STILL = 0.1;
const MAX_ITERATIONS = 5000;

export interface AirField {
  nx: number;
  nz: number;
  cell: number;
  /** 3D position of the grid's north-west corner. */
  x0: number;
  z0: number;
  /** 1 where the cell is open air inside the building. */
  inside: Uint8Array;
  vx: Float32Array;
  vz: Float32Array;
  speed: Float32Array;
  /** Total air coming in through openings, in relative units. */
  flow: number;
  /** Share of the indoor floor where the air is nearly still. */
  stillShare: number;
}

export interface Airflow {
  base: AirField;
  current: AirField;
  /** Change in total airflow from the original plan, in percent; null if the original has none. */
  flowPct: number | null;
}

/** Breadth-first distances on the grid; -1 where it never got to. */
function bfs(
  nx: number,
  n: number,
  seeds: number[],
  enter: (k: number) => boolean,
) {
  const d = new Int32Array(n).fill(-1);
  for (const s of seeds) d[s] = 0;
  const queue = [...seeds];
  for (let h = 0; h < queue.length; h++) {
    const k = queue[h];
    const i = k % nx;
    for (const m of [
      i > 0 ? k - 1 : -1,
      i < nx - 1 ? k + 1 : -1,
      k - nx,
      k + nx,
    ]) {
      if (m < 0 || m >= n || d[m] >= 0 || !enter(m)) continue;
      d[m] = d[k] + 1;
      queue.push(m);
    }
  }
  return d;
}

export function solveAirflow(doc: Doc, wind: Wind): AirField | null {
  const scene = buildScene(doc);
  if (!scene || scene.prisms.length === 0) return null;
  const boxes = scene.prisms.map((p) => {
    const xs = p.outline.map((v) => v.x);
    const zs = p.outline.map((v) => v.y);
    return {
      p,
      minX: Math.min(...xs),
      maxX: Math.max(...xs),
      minZ: Math.min(...zs),
      maxZ: Math.max(...zs),
    };
  });
  const minX = Math.min(...boxes.map((b) => b.minX)) - MARGIN_M;
  const minZ = Math.min(...boxes.map((b) => b.minZ)) - MARGIN_M;
  const w = Math.max(...boxes.map((b) => b.maxX)) + MARGIN_M - minX;
  const h = Math.max(...boxes.map((b) => b.maxZ)) + MARGIN_M - minZ;
  const cell = Math.max(CELL_M, Math.max(w, h) / MAX_CELLS);
  const nx = Math.ceil(w / cell);
  const nz = Math.ceil(h / cell);
  const n = nx * nz;

  // Every wall from above, and the walls the slice cuts. Walls run N–S or E–W,
  // so marking every cell their box touches is close to exact and never leaks.
  const footprint = new Uint8Array(n);
  const solid = new Uint8Array(n);
  for (const { p, ...b } of boxes) {
    const open = p.glass && p.origin === "imported"; // a plan window, opened
    const cut = !open && p.bottom < SLICE_M && p.top > SLICE_M;
    const i1 = Math.ceil((b.maxX - minX) / cell);
    const j1 = Math.ceil((b.maxZ - minZ) / cell);
    for (let j = Math.floor((b.minZ - minZ) / cell); j < j1; j++) {
      for (let i = Math.floor((b.minX - minX) / cell); i < i1; i++) {
        footprint[j * nx + i] = 1;
        if (cut) solid[j * nx + i] = 1;
      }
    }
  }

  // A cell is indoors if, looking along the grid, walls lie on at least 3 of
  // its 4 sides. Then a gap in the outline of any width, like a wide doorway
  // with no door drawn, is an opening rather than letting the outside in.
  const sides = new Uint8Array(n);
  const look = (first: number, step: number, length: number) => {
    let wall = false;
    for (let s = 0, k = first; s < length; s++, k += step) {
      if (wall) sides[k]++;
      if (footprint[k]) wall = true;
    }
  };
  for (let j = 0; j < nz; j++) {
    look(j * nx, 1, nx);
    look(j * nx + nx - 1, -1, nx);
  }
  for (let i = 0; i < nx; i++) {
    look(i, nx, nz);
    look((nz - 1) * nx + i, -nx, nz);
  }
  const border = Array.from({ length: n }, (_, k) => k).filter((k) => {
    const i = k % nx;
    const j = (k - i) / nx;
    return i === 0 || j === 0 || i === nx - 1 || j === nz - 1;
  });
  const out = bfs(nx, n, border, (k) => !footprint[k] && sides[k] < 3);

  const [wx, wz] = WINDS[wind];
  const p = new Float64Array(n);
  const inside = new Uint8Array(n);
  const cells: number[][] = [[], []]; // red-black, so SOR can update in place
  for (let k = 0; k < n; k++) {
    const i = k % nx;
    const j = (k - i) / nx;
    if (out[k] >= 0) {
      // Pressure falls by 1 per metre downwind.
      p[k] = -((minX + (i + 0.5) * cell) * wx + (minZ + (j + 0.5) * cell) * wz);
    } else if (!solid[k]) {
      inside[k] = 1;
      cells[(i + j) % 2].push(k);
    }
  }

  // Each indoor cell's open neighbours; walls let no air through.
  const around = (k: number) => {
    const i = k % nx;
    return [i > 0 ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, k - nx, k + nx].map(
      (m) => (m >= 0 && m < n && !solid[m] ? m : -1),
    );
  };
  const nbrs = cells.map((list) => Int32Array.from(list.flatMap(around)));
  const omega = 2 / (1 + Math.sin(Math.PI / Math.max(nx, nz)));
  for (let it = 0; it < MAX_ITERATIONS; it++) {
    let change = 0;
    for (let c = 0; c < 2; c++) {
      const list = cells[c];
      const nb = nbrs[c];
      for (let a = 0; a < list.length; a++) {
        let sum = 0;
        let count = 0;
        for (let e = a * 4; e < a * 4 + 4; e++) {
          if (nb[e] >= 0) {
            sum += p[nb[e]];
            count++;
          }
        }
        if (!count) continue;
        const d = sum / count - p[list[a]];
        p[list[a]] += omega * d;
        change = Math.max(change, Math.abs(d));
      }
    }
    if (change < 1e-6) break;
  }

  const vx = new Float32Array(n);
  const vz = new Float32Array(n);
  const speed = new Float32Array(n);
  let flow = 0;
  let still = 0;
  let indoor = 0;
  for (const list of cells) {
    for (const k of list) {
      const [l, r, u, d] = around(k).map((m) => (m >= 0 ? p[m] : p[k]));
      vx[k] = (l - r) / (2 * cell);
      vz[k] = (u - d) / (2 * cell);
      speed[k] = Math.hypot(vx[k], vz[k]);
      for (const m of around(k)) {
        if (m >= 0 && out[m] >= 0) flow += Math.max(0, p[m] - p[k]);
      }
      indoor++;
      if (speed[k] < STILL) still++;
    }
  }
  return {
    nx,
    nz,
    cell,
    x0: minX,
    z0: minZ,
    inside,
    vx,
    vz,
    speed,
    flow,
    stillShare: indoor ? still / indoor : 0,
  };
}

/** The plan as it was read, before the user added walls or openings. */
export function baseDoc(doc: Doc): Doc {
  const walls = doc.walls.filter((w) => w.origin === "imported");
  const kept = new Set(walls.map((w) => w.id));
  const used = new Set(walls.flatMap((w) => [w.from, w.to]));
  return {
    ...doc,
    walls,
    nodes: doc.nodes.filter((nd) => used.has(nd.id)),
    openings: doc.openings.filter(
      (o) => o.origin === "imported" && kept.has(o.wallId),
    ),
  };
}

export function simulateAirflow(doc: Doc, wind: Wind): Airflow | null {
  const current = solveAirflow(doc, wind);
  const base = solveAirflow(baseDoc(doc), wind);
  if (!current || !base) return null;
  return {
    base,
    current,
    flowPct: base.flow > 0 ? (current.flow / base.flow - 1) * 100 : null,
  };
}
