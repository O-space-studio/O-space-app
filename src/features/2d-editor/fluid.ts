import {
  AIRCON_C,
  COOL_C,
  OUTDOOR_C,
  WINDS,
  airconRoomCells,
  gridFor,
  opennessOn,
  placed,
  type AirField,
  type Grid,
  type Wind,
} from "./airflow";
import type { Doc } from "./types";

/**
 * Air as a fluid, on the 2D slice the airflow grid cuts at 1.2 m: "stable
 * fluids" (Stam, 1999). Each step pushes air where the wind, fans and aircons
 * push it, carries the air along with itself (semi-Lagrangian advection), then
 * removes whatever would pile up or vanish (a pressure projection), so air goes
 * round walls and through openings, never through a wall. Speeds are in m/s.
 *
 * shortcut: one horizontal slice, so no warm air rising and no flow over or
 * under things; upgrade to 3D or a lattice Boltzmann solver if those matter.
 */

/** The wind outside, from WINDS. */
export const WIND_MS = 2;
/** One simulation step, in seconds. */
export const STEP_S = 0.05;
/** How tall an opening counts as when turning flow across the slice into m³/s: a window, sill to head. */
const OPENING_H_M = 1.2;
/** Openings pass less than their full area (the vena contracta); the usual orifice value. */
const DISCHARGE = 0.6;
/** Below this, air counts as still. */
export const STILL_MS = 0.1;

/** A ceiling fan's downdraft lands within this of its hub and spreads out at this speed. */
const CEILING_FAN_HUB_M = 0.4;
const CEILING_FAN_MS = 1;
/** How fast air outside settles to the wind, per second. */
const FAR_RATE = 2;
/** How fast air settles to what a fan or aircon blows, per second. */
const DEVICE_RATE = 8;
/** Loss indoors to the floor, ceiling and furniture the slice doesn't see, per second. */
const DRAG = 0.2;
/** Heat finding its way in through walls, roof and people, per second. */
const LEAK = 0.003;
/**
 * Temperature changes slowly next to the air, so it takes this many steps'
 * worth of time per step; it settles in seconds rather than minutes.
 */
const TEMP_SPEEDUP = 4;
/** Turbulent mixing, in m²/s. */
const MIX = 0.01;
/** Pressure sweeps per step; warm-started, so few are needed. */
const SWEEPS = 30;
/** Over-relaxation for the pressure sweeps. */
const OMEGA = 1.7;
/** An aircon's outlet holds its set point this far into the room. */
const OUTLET_M = 0.3;
/** Smoothing for the numbers, in seconds, so eddies don't make them flicker. */
const AVERAGE_S = 2;
/** Settled once nothing moves faster than this per step, in m/s or °C. */
const SETTLED = 2e-3;
/** And it stops checking after this long since the last change, in seconds, for flow that keeps swirling. */
const MAX_SETTLE_S = 30;
/**
 * Once the air has settled, an aircon's room keeps cooling for minutes. The
 * temperature then steps on its own over the still flow, as far per step as
 * the flow phase's temperature already does (this many cells at the top
 * speed), up to this many seconds.
 */
const COOL_CELLS = 4;
const COOL_MAX_STEP_S = 1;
/** The temperature has settled once no cell changes faster than this, °C/s. */
const COOL_SETTLED = 2e-4;
/** And cooling stops after this long, in simulated seconds. */
const MAX_COOL_S = 60 * 60;

/**
 * Bilinear sample of `f` at a point in cell units, from the cells where
 * `open` is 1 only: walls and shut openings hold no air, so they neither heat
 * nor cool what's carried past them. Null when none of the four is open.
 */
function sampleOpen(
  f: Float32Array,
  open: Uint8Array,
  nx: number,
  nz: number,
  x: number,
  y: number,
) {
  x = Math.min(Math.max(x, 0), nx - 1);
  y = Math.min(Math.max(y, 0), nz - 1);
  const i = Math.min(Math.floor(x), nx - 2);
  const j = Math.min(Math.floor(y), nz - 2);
  const a = x - i;
  const b = y - j;
  const k = j * nx + i;
  let sum = 0;
  let weight = 0;
  const add = (c: number, w: number) => {
    if (open[c] && w > 0) {
      sum += w * f[c];
      weight += w;
    }
  };
  add(k, (1 - a) * (1 - b));
  add(k + 1, a * (1 - b));
  add(k + nx, (1 - a) * b);
  add(k + nx + 1, a * b);
  return weight > 0 ? sum / weight : null;
}

/** Bilinear sample of `f` at a point in cell units (cell centres on whole numbers). */
function sample(f: Float32Array, nx: number, nz: number, x: number, y: number) {
  x = Math.min(Math.max(x, 0), nx - 1);
  y = Math.min(Math.max(y, 0), nz - 1);
  const i = Math.min(Math.floor(x), nx - 2);
  const j = Math.min(Math.floor(y), nz - 2);
  const a = x - i;
  const b = y - j;
  const k = j * nx + i;
  return (
    (1 - b) * ((1 - a) * f[k] + a * f[k + 1]) +
    b * ((1 - a) * f[k + nx] + a * f[k + nx + 1])
  );
}

/**
 * The same plan's air under several winds, as one: each cell's speed and
 * each number is their mean. Velocity and temperature are the first field's
 * (only arrows draw velocity, and wind hardly moves an aircon's temperature).
 */
export function combineWinds([first, ...rest]: AirField[]): AirField {
  const fields = [first, ...rest];
  const mean = (get: (f: AirField) => number) =>
    fields.reduce((sum, f) => sum + get(f), 0) / fields.length;
  const speed = new Float32Array(first.speed.length);
  for (const f of fields) {
    for (let k = 0; k < speed.length; k++) speed[k] += f.speed[k];
  }
  let indoor = 0;
  let still = 0;
  for (let k = 0; k < speed.length; k++) {
    speed[k] /= fields.length;
    if (!first.inside[k]) continue;
    indoor++;
    if (speed[k] < STILL_MS) still++;
  }
  return {
    ...first,
    speed,
    ach: mean((f) => f.ach),
    breezeMs: mean((f) => f.breezeMs),
    // From the mean speed, as the room verdicts count it.
    stillShare: indoor ? still / indoor : 1,
  };
}

/**
 * `doc`'s air under each wind, in `WINDS` order, after `steps` steps (or
 * settled sooner); each starts from `from`'s air for the same wind if given.
 */
export function settleWinds(
  doc: Doc,
  steps: number,
  from?: AirField[] | null,
): AirField[] {
  return (Object.keys(WINDS) as Wind[]).map((wind, i) => {
    const sim = new AirSim(doc, wind);
    if (from) sim.warmFrom(from[i]);
    return sim.settle(steps);
  });
}

interface Push {
  cells: Int32Array;
  /** Target velocity per cell. */
  u: Float32Array;
  v: Float32Array;
}

export class AirSim {
  readonly g: Grid;
  private wind: Wind;
  private ceiling: number;
  private u: Float32Array;
  private v: Float32Array;
  private p: Float32Array;
  private div: Float32Array;
  private t: Float32Array;
  private scratch: Float32Array;
  /** Last step's velocities, to tell when it has settled. */
  private lastU: Float32Array;
  private lastV: Float32Array;
  /** 1 where air can be; 0 for walls and shut openings. */
  private fluid = new Uint8Array(0);
  private inside = new Uint8Array(0);
  /** How easily air crosses each cell side, 4 per cell. */
  private w = new Float32Array(0);
  /** Cells whose pressure is solved, red then black; the grid's edge stays at 0. */
  private solve: Int32Array[] = [];
  private pushes: Push[] = [];
  private outlets = new Int32Array(0);
  /** 1 on the outlet cells. */
  private held = new Uint8Array(0);
  /**
   * Air arriving in (+) or leaving (−) each cell from above or below the
   * slice, in m/s: a ceiling fan's downdraft lands under its hub and rises
   * again everywhere else indoors.
   */
  private source = new Float32Array(0);
  private airconRoom: Uint8Array | null = null;
  private fanOn = false;
  private sinceChange = 0;
  /** Simulated seconds the temperature has run since the last change. */
  private coolS = 0;
  /** The step for cooling, set once the air has settled. */
  private coolStep = COOL_MAX_STEP_S;
  private stats = { ach: 0, breeze: 0, still: 1, temp: OUTDOOR_C, cool: 0 };
  private fresh = true;
  settled = false;
  /** The air has stopped changing; with an aircon, the temperature may still be. */
  flowSettled = false;

  constructor(doc: Doc, wind: Wind) {
    const g = gridFor(doc);
    if (!g) throw new Error("Nothing to simulate yet.");
    this.g = g;
    this.wind = wind;
    this.ceiling = doc.ceilingHeightM ?? 2.6;
    const { n } = g;
    this.u = new Float32Array(n);
    this.v = new Float32Array(n);
    this.p = new Float32Array(n);
    this.div = new Float32Array(n);
    this.t = new Float32Array(n).fill(OUTDOOR_C);
    this.scratch = new Float32Array(n);
    this.lastU = new Float32Array(n);
    this.lastV = new Float32Array(n);
    this.setDoc(doc);
    // Start with the wind already blowing outside, so it settles sooner.
    const [wx, wz] = WINDS[wind];
    for (let k = 0; k < n; k++) {
      if (g.out[k] >= 0) {
        this.u[k] = wx * WIND_MS;
        this.v[k] = wz * WIND_MS;
      }
    }
  }

  /** Take in a changed doc on the same grid: openings, appliances, on/off. The air keeps moving. */
  setDoc(doc: Doc) {
    const { g } = this;
    const { n, nx, cell, minX, minZ, gate, nb } = g;
    this.ceiling = doc.ceilingHeightM ?? this.ceiling;
    const open = opennessOn(doc, g);
    const pass = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      if (g.solid[k]) continue;
      pass[k] = gate[k] >= 0 ? (open.get(g.gates[gate[k]]) ?? 1) : 1;
    }
    this.w = new Float32Array(n * 4);
    for (let e = 0; e < n * 4; e++) {
      const m = nb[e];
      this.w[e] = m < 0 ? 0 : Math.min(pass[e >> 2], pass[m]);
    }
    this.fluid = new Uint8Array(n);
    this.inside = new Uint8Array(n);
    const lists: number[][] = [[], []];
    for (let k = 0; k < n; k++) {
      if (pass[k] <= 0) continue;
      this.fluid[k] = 1;
      if (g.out[k] < 0) this.inside[k] = 1;
      const i = k % nx;
      const j = (k - i) / nx;
      const edge = i === 0 || j === 0 || i === nx - 1 || j === g.nz - 1;
      if (!edge) lists[(i + j) % 2].push(k);
    }
    this.solve = lists.map((l) => Int32Array.from(l));

    // What each appliance that's on blows, cell by cell.
    this.pushes = [];
    const outlets: number[] = [];
    const centre = (k: number) => {
      const i = k % nx;
      return [
        minX + (i + 0.5) * cell,
        minZ + ((k - i) / nx + 0.5) * cell,
      ] as const;
    };
    this.airconRoom = airconRoomCells(doc, g);
    this.fanOn = placed(doc, g).some((p) => p.a.type !== "aircon");
    this.source = new Float32Array(n);
    let indoor = 0;
    for (let k = 0; k < n; k++) indoor += this.inside[k];
    for (const dev of placed(doc, g)) {
      const hub: number[] = [];
      const cells: number[] = [];
      const us: number[] = [];
      const vs: number[] = [];
      for (let k = 0; k < n; k++) {
        if (!this.inside[k]) continue;
        const [x, z] = centre(k);
        const rx = x - dev.x;
        const rz = z - dev.z;
        const r = Math.hypot(rx, rz);
        const along = rx * dev.dir.x + rz * dev.dir.y;
        const across = Math.abs(rx * dev.dir.y - rz * dev.dir.x);
        let speed = 0;
        if (dev.a.type === "ceiling-fan") {
          // A source, not a push: see `source`.
          if (r <= CEILING_FAN_HUB_M) hub.push(k);
          continue;
        } else if (dev.a.type === "floor-fan") {
          if (along >= -cell && along <= 0.4 && across <= 0.25) {
            speed = 3 * (dev.a.speed ?? 1);
          }
        } else {
          if (along >= -cell && along <= 0.3 && across <= 0.4) speed = 2;
          if (r <= OUTLET_M) outlets.push(k);
        }
        if (!speed) continue;
        cells.push(k);
        us.push(dev.dir.x * speed);
        vs.push(dev.dir.y * speed);
      }
      if (hub.length) {
        // m² of air a second, per metre of height, spreading out from the hub.
        const q = 2 * Math.PI * CEILING_FAN_HUB_M * CEILING_FAN_MS;
        for (const k of hub) this.source[k] += q / (hub.length * cell);
        for (let k = 0; k < n; k++) {
          if (this.inside[k]) this.source[k] -= q / (indoor * cell);
        }
      }
      this.pushes.push({
        cells: Int32Array.from(cells),
        u: Float32Array.from(us),
        v: Float32Array.from(vs),
      });
    }
    this.outlets = Int32Array.from(outlets);
    this.held = new Uint8Array(n);
    for (const k of outlets) this.held[k] = 1;
    if (!outlets.length) this.t.fill(OUTDOOR_C);
    this.settled = false;
    this.flowSettled = false;
    this.sinceChange = 0;
    this.coolS = 0;
  }

  step(dt = STEP_S) {
    if (this.flowSettled) {
      this.cool();
      return;
    }
    const { g, u, v, w, fluid, inside } = this;
    const { n, cell, nb, out } = g;
    const [wx, wz] = WINDS[this.wind];

    // 1. Forces: wind outside, fans and aircons, and losses indoors.
    const far = Math.min(1, dt * FAR_RATE);
    const drag = Math.min(1, dt * DRAG);
    for (let k = 0; k < n; k++) {
      if (!fluid[k]) continue;
      if (out[k] >= 0) {
        u[k] += (wx * WIND_MS - u[k]) * far;
        v[k] += (wz * WIND_MS - v[k]) * far;
      } else {
        u[k] -= u[k] * drag;
        v[k] -= v[k] * drag;
      }
    }
    const blow = Math.min(1, dt * DEVICE_RATE);
    for (const push of this.pushes) {
      for (let c = 0; c < push.cells.length; c++) {
        const k = push.cells[c];
        u[k] += (push.u[c] - u[k]) * blow;
        v[k] += (push.v[c] - v[k]) * blow;
      }
    }

    // 2. Carry the air along with itself.
    this.advect(u, 0, dt);
    const advectedU = Float32Array.from(this.scratch);
    this.advect(v, 0, dt);
    v.set(this.scratch);
    u.set(advectedU);
    for (let k = 0; k < n; k++) {
      if (!fluid[k]) u[k] = v[k] = 0;
    }

    // 3. Projection: solve for the pressure that makes the flow out of every
    // cell side match the flow in, then let it push the air.
    const { p, div } = this;
    for (let k = 0; k < n; k++) {
      if (!fluid[k]) continue;
      const e = k * 4;
      let d = 0;
      if (w[e]) d -= (w[e] * (u[k] + u[nb[e]])) / 2;
      if (w[e + 1]) d += (w[e + 1] * (u[k] + u[nb[e + 1]])) / 2;
      if (w[e + 2]) d -= (w[e + 2] * (v[k] + v[nb[e + 2]])) / 2;
      if (w[e + 3]) d += (w[e + 3] * (v[k] + v[nb[e + 3]])) / 2;
      div[k] = (d - this.source[k]) * cell;
    }
    for (let s = 0; s < SWEEPS; s++) {
      for (const list of this.solve) {
        for (let a = 0; a < list.length; a++) {
          const k = list[a];
          const e = k * 4;
          let sum = -div[k];
          let total = 0;
          for (let q = e; q < e + 4; q++) {
            if (w[q]) {
              sum += w[q] * p[nb[q]];
              total += w[q];
            }
          }
          if (total) p[k] += OMEGA * (sum / total - p[k]);
        }
      }
    }
    for (let k = 0; k < n; k++) {
      if (!fluid[k]) continue;
      const e = k * 4;
      const pk = p[k];
      const side = (q: number) => (w[q] ? w[q] * (p[nb[q]] - pk) : 0);
      u[k] -= (side(e + 1) - side(e)) / (2 * cell);
      v[k] -= (side(e + 3) - side(e + 2)) / (2 * cell);
    }

    // 4. Temperature, with an aircon on.
    const change = this.heat(dt * TEMP_SPEEDUP);
    // 5. The numbers, smoothed.
    this.measure(dt);

    // 6. Settled? Compare against the last step's velocities.
    let moved = 0;
    for (let k = 0; k < n; k++) {
      const d = Math.abs(u[k] - this.lastU[k]) + Math.abs(v[k] - this.lastV[k]);
      if (d > moved) moved = d;
    }
    this.lastU.set(u);
    this.lastV.set(v);
    this.sinceChange += dt;
    this.flowSettled = moved < SETTLED || this.sinceChange > MAX_SETTLE_S;
    if (!this.outlets.length) {
      this.settled = this.flowSettled;
      return;
    }
    if (!this.flowSettled) return;
    let top = 0;
    for (let k = 0; k < n; k++) {
      if (inside[k]) top = Math.max(top, Math.abs(u[k]), Math.abs(v[k]));
    }
    this.coolStep = Math.max(
      dt * TEMP_SPEEDUP,
      Math.min(COOL_MAX_STEP_S, (COOL_CELLS * cell) / (top || 1)),
    );
    this.settled = change < COOL_SETTLED * dt * TEMP_SPEEDUP;
  }

  /** With the air settled: only the temperature moves on, over the still flow. */
  private cool() {
    const tdt = this.coolStep;
    const change = this.heat(tdt);
    this.measure(tdt);
    this.settled = change < COOL_SETTLED * tdt || this.coolS > MAX_COOL_S;
  }

  /**
   * Temperature, with an aircon on: carried by the air, mixed, warmed
   * through the walls, held at the set point at each outlet. A ceiling fan's
   * downdraft brings down the room's mixed air: the slice has no air above
   * it, so the air landing under the hub takes the mean indoor temperature
   * (otherwise it keeps its starting 32 °C and the fan spreads warm air).
   * Runs `tdt` seconds; returns the largest change in any cell.
   */
  private heat(tdt: number) {
    const { g, w, t, inside, held, source } = this;
    const { n, cell, nb, out } = g;
    let change = 0;
    if (this.outlets.length) {
      this.coolS += tdt;
      let sum = 0;
      let count = 0;
      for (let k = 0; k < n; k++) {
        if (inside[k]) {
          sum += t[k];
          count++;
        }
      }
      const mixed = count ? sum / count : OUTDOOR_C;
      this.advect(t, -1, tdt);
      const mix = Math.min(0.2, (tdt * MIX) / (cell * cell));
      const leak = Math.min(1, tdt * LEAK);
      for (let k = 0; k < n; k++) {
        const before = t[k];
        let next = this.scratch[k];
        if (out[k] >= 0) next = OUTDOOR_C;
        else if (inside[k]) {
          const e = k * 4;
          let m = 0;
          for (let q = e; q < e + 4; q++) {
            if (w[q]) m += w[q] * (this.scratch[nb[q]] - this.scratch[k]);
          }
          next += mix * m + (OUTDOOR_C - next) * leak;
        }
        // Under a ceiling fan's hub, the air arriving from above.
        if (inside[k] && source[k] > 0)
          next += (mixed - next) * Math.min(1, (tdt * source[k]) / cell);
        t[k] = next;
        // Outlets are reset to the set point below, so don't count them.
        if (!held[k]) change = Math.max(change, Math.abs(next - before));
      }
      for (const k of this.outlets) t[k] = AIRCON_C;
    }
    return change;
  }

  /** The numbers, smoothed over `dt` seconds. */
  private measure(dt: number) {
    const { g, u, v, w, t, inside } = this;
    const { n, cell, nb, out } = g;
    let inflow = 0;
    let indoor = 0;
    let breeze = 0;
    let still = 0;
    let warm = 0;
    let cool = 0;
    for (let k = 0; k < n; k++) {
      if (!inside[k]) continue;
      indoor++;
      const s = Math.hypot(u[k], v[k]);
      breeze += s;
      if (s < STILL_MS) still++;
      warm += t[k];
      if (t[k] <= COOL_C) cool++;
      const e = k * 4;
      for (let q = 0; q < 4; q++) {
        const m = nb[e + q];
        if (m < 0 || out[m] < 0 || !w[e + q]) continue;
        // Velocity across this side, positive coming in.
        const across = q < 2 ? (u[k] + u[m]) / 2 : (v[k] + v[m]) / 2;
        inflow += w[e + q] * Math.max(0, q % 2 === 0 ? across : -across);
      }
    }
    if (indoor) {
      const volume = indoor * cell * cell * this.ceiling;
      const now = {
        ach: (inflow * DISCHARGE * cell * OPENING_H_M * 3600) / volume,
        breeze: breeze / indoor,
        still: still / indoor,
        temp: warm / indoor,
        cool: cool / indoor,
      };
      const a = this.fresh ? 1 : Math.min(1, dt / AVERAGE_S);
      this.fresh = false;
      for (const key of Object.keys(now) as (keyof typeof now)[]) {
        this.stats[key] += (now[key] - this.stats[key]) * a;
      }
    }
  }

  /**
   * Back-traces every fluid cell along the current flow and samples `f`
   * there, into `scratch`. Walls sample as `wall`; or, when `wall` is -1
   * (temperature), aren't sampled at all, so walls neither heat nor cool the
   * air. (They hold the starting outdoor temperature, so sampling them would
   * warm air moving along a wall, the faster the more.)
   */
  private advect(f: Float32Array, wall: number, dt = STEP_S) {
    const { g, u, v, fluid, scratch } = this;
    const { n, nx, nz, cell } = g;
    const field = wall === -1 ? f : Float32Array.from(f);
    if (wall !== -1) for (let k = 0; k < n; k++) if (!fluid[k]) field[k] = wall;
    const steps = dt / cell;
    for (let k = 0; k < n; k++) {
      if (!fluid[k]) {
        scratch[k] = f[k];
        continue;
      }
      const i = k % nx;
      const j = (k - i) / nx;
      const x = i - u[k] * steps;
      const y = j - v[k] * steps;
      scratch[k] =
        wall === -1
          ? (sampleOpen(f, fluid, nx, nz, x, y) ?? f[k])
          : sample(field, nx, nz, x, y);
    }
  }

  /** The current state, as fresh copies the 3D view can keep. */
  field(): AirField {
    const { g, u, v, t, inside } = this;
    const speed = new Float32Array(g.n);
    for (let k = 0; k < g.n; k++) {
      if (inside[k]) speed[k] = Math.hypot(u[k], v[k]);
    }
    const cooled = this.outlets.length > 0;
    return {
      nx: g.nx,
      nz: g.nz,
      cell: g.cell,
      x0: g.minX,
      z0: g.minZ,
      inside: Uint8Array.from(inside),
      vx: Float32Array.from(u),
      vz: Float32Array.from(v),
      speed,
      temp: cooled ? Float32Array.from(t) : null,
      airconRoom: this.airconRoom ? Uint8Array.from(this.airconRoom) : null,
      fanOn: this.fanOn,
      ach: this.stats.ach,
      breezeMs: this.stats.breeze,
      stillShare: this.stats.still,
      meanTempC: cooled ? this.stats.temp : null,
      coolShare: cooled ? this.stats.cool : null,
      elapsedMin: cooled ? this.coolS / 60 : null,
      tempSettled: cooled && this.settled,
    };
  }

  /**
   * Start from another plan's air on a grid the same size, for comparing
   * small changes (a moved panel wall): the flow then only has to settle
   * around the change, not from still air. Cells that are walls here stay still.
   */
  warmFrom(f: AirField) {
    if (f.nx !== this.g.nx || f.nz !== this.g.nz) return;
    for (let k = 0; k < this.g.n; k++) {
      if (!this.fluid[k]) continue;
      this.u[k] = f.vx[k];
      this.v[k] = f.vz[k];
      if (f.temp) this.t[k] = f.temp[k];
    }
  }

  /** Step until settled, or `maxSteps`; for tests and the original plan's numbers. */
  settle(maxSteps = 50_000) {
    for (let s = 0; s < maxSteps && !this.settled; s++) this.step();
    return this.field();
  }
}
