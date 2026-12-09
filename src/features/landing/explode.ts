import {
  FINISH_LAYER,
  INSIDE_PASS_MS,
  WALL_BUILD_UP,
  layerOffset,
} from "./story";

/**
 * How far each piece of the opened wall has come apart, from 0 (in place) to
 * 1 (out), a little past 1 while it springs. `lift` is how far the whole wall
 * has risen out of the flat. Pairs are the pieces on either side of the core.
 */
export interface Explode {
  lift: number;
  brackets: number;
  finish: [number, number];
  connectors: [number, number];
}

/** Everything out: the opened wall when there's no clip time to follow. */
export const OPEN: Explode = {
  lift: 1,
  brackets: 1,
  finish: [1, 1],
  connectors: [1, 1],
};

/** The entry in LAYERS for the connectors, as the wall's build-up names it. */
const CONNECTOR_LAYER = WALL_BUILD_UP.find((p) => "connectors" in p)!.layer;

/** How long the wall takes to rise out of the flat, in the first pass only. */
const LIFT_MS = 1100;
/** How long the whole wall holds before the brackets pop, into their caption. */
const BRACKETS_AFTER_MS = 1300;
/** The second piece of a pair leaves this long after the first. */
const PAIR_MS = 120;
/** Coming back together, and when each kind starts, before the pass ends. */
const RETURN_MS = 600;
const RETURN_BEFORE_MS = { connectors: 1000, finish: 900, brackets: 800 };

/** A damped spring from 0 to 1, `ms` after release: about 9% overshoot. */
const ZETA = 0.6;
const OMEGA = 12;
const SPRING_MS = 1200;
export function spring(ms: number) {
  if (ms <= 0) return 0;
  if (ms >= SPRING_MS) return 1;
  const s = ms / 1000;
  const decay = ZETA * OMEGA;
  const wd = OMEGA * Math.sqrt(1 - ZETA * ZETA);
  return (
    1 -
    Math.exp(-decay * s) * (Math.cos(wd * s) + (decay / wd) * Math.sin(wd * s))
  );
}

const easeOutCubic = (u: number) => 1 - (1 - u) ** 3;
const easeInOutCubic = (u: number) =>
  u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2;
const clamp01 = (u: number) => Math.min(1, Math.max(0, u));

/** A piece that springs out at `out` and eases back in from `back`, `t` into a pass. */
function piece(t: number, out: number, back: number) {
  if (t >= back) return 1 - easeInOutCubic(clamp01((t - back) / RETURN_MS));
  return spring(t - out);
}

/**
 * The opened wall `ms` into the inside clip. Each pass starts with the wall
 * whole; one kind of piece springs out as its caption starts, and everything
 * comes back together before the pass ends, so the loop joins without a jump.
 */
export function explodeAt(ms: number): Explode {
  const pass = Math.floor(ms / INSIDE_PASS_MS);
  const t = ms - pass * INSIDE_PASS_MS;
  const back = (before: number) => INSIDE_PASS_MS - before;
  const finishOut = layerOffset(FINISH_LAYER);
  const connectorsOut = layerOffset(CONNECTOR_LAYER);
  return {
    lift: pass === 0 ? easeOutCubic(clamp01(t / LIFT_MS)) : 1,
    brackets: piece(
      t,
      layerOffset(0) + BRACKETS_AFTER_MS,
      back(RETURN_BEFORE_MS.brackets),
    ),
    finish: [
      piece(t, finishOut, back(RETURN_BEFORE_MS.finish)),
      piece(t, finishOut + PAIR_MS, back(RETURN_BEFORE_MS.finish)),
    ],
    connectors: [
      piece(t, connectorsOut, back(RETURN_BEFORE_MS.connectors)),
      piece(t, connectorsOut + PAIR_MS, back(RETURN_BEFORE_MS.connectors)),
    ],
  };
}
