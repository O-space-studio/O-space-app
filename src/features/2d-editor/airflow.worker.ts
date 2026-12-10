import { WINDS, baseDoc, gridFor, type Airflow, type Wind } from "./airflow";
import { AirSim, combineWinds } from "./fluid";
import type { Doc } from "./types";

/**
 * Runs the air live, off the main thread: steps the plan as it is now under
 * wind from every side, and the original plan once to settled for
 * comparison, and posts a frame about 15 times a second until all settle.
 * The wind on show goes first, so its map settles as fast as before; the
 * others follow for `Airflow.all`. A new doc on the same walls keeps the air
 * moving, so changes visibly settle in.
 */

/** Work per tick, so the worker keeps answering messages. */
const BUDGET_MS = 8;
const TICK_MS = 16;
const FRAME_MS = 66;
/** Once only the temperature is changing, a few frames a second is plenty for the clock. */
const COOL_FRAME_MS = 250;

const ALL = Object.keys(WINDS) as Wind[];

interface Run {
  sim: AirSim | null;
  key: string;
}
const blank = () =>
  Object.fromEntries(ALL.map((w) => [w, { sim: null, key: "" }])) as Record<
    Wind,
    Run
  >;
const current = blank();
const base = blank();
/** Each wind's original plan air changes, once settled. */
const baseAchs = new Map<Wind, number>();
let shown: Wind = "N";
let lastDoc = "";
let running = false;
let lastFrame = 0;

/** A sim for `doc`, or null when there's nothing to simulate yet. */
function make(doc: Doc, wind: Wind) {
  return gridFor(doc) ? new AirSim(doc, wind) : null;
}

const sims = (runs: Record<Wind, Run>) =>
  ALL.flatMap((w) => (runs[w].sim ? [runs[w].sim] : []));

function post() {
  const sim = current[shown].sim;
  if (!sim) {
    self.postMessage(null);
    return;
  }
  const settled = sims(current).every((s) => s.flowSettled);
  const winds = settled ? ALL.map((w) => current[w].sim!.field()) : null;
  const frame: Airflow = {
    current: sim.field(),
    // The wind on show first: the combined air keeps its arrows and temperature.
    all: winds
      ? combineWinds([
          winds[ALL.indexOf(shown)],
          ...winds.filter((_, i) => ALL[i] !== shown),
        ])
      : null,
    winds,
    baseAch:
      baseAchs.size === ALL.length
        ? [...baseAchs.values()].reduce((a, b) => a + b) / ALL.length
        : null,
    // The air itself; an aircon's room can keep cooling after (see `elapsedMin`).
    settling: !sim.flowSettled,
  };
  // A Set: `all` shares most of its arrays with its wind's field, and a
  // buffer can be listed for transfer only once.
  const buffers = new Set(
    [frame.current, ...(winds ?? []), frame.all].flatMap((f) =>
      f
        ? [f.inside, f.vx, f.vz, f.speed, f.temp, f.airconRoom].flatMap((a) =>
            a ? [a.buffer] : [],
          )
        : [],
    ),
  );
  self.postMessage(frame, { transfer: [...buffers] });
  lastFrame = performance.now();
}

/** The next sim to step: the wind on show's air, then the other winds', then the original plan, then the shown wind's cooling. */
function next() {
  const sim = current[shown].sim;
  if (sim && !sim.flowSettled) return sim;
  const other = sims(current).find((s) => !s.flowSettled);
  if (other) return other;
  for (const w of ALL) {
    const b = base[w].sim;
    if (b && !baseAchs.has(w)) {
      if (!b.settled) return b;
      baseAchs.set(w, b.field().ach);
    }
  }
  return sim && !sim.settled ? sim : null;
}

function tick() {
  const start = performance.now();
  let busy = true;
  while (busy && performance.now() - start < BUDGET_MS) {
    const sim = next();
    sim?.step();
    busy = !!sim;
  }
  const every = current[shown].sim?.flowSettled ? COOL_FRAME_MS : FRAME_MS;
  if (!busy || performance.now() - lastFrame > every) post();
  if (busy) setTimeout(tick, TICK_MS);
  else running = false;
}

self.onmessage = (e: MessageEvent<{ doc: Doc; wind: Wind }>) => {
  const { doc, wind } = e.data;
  shown = wind;
  // A new wind on show alone needs no work: every wind already has its air.
  const docKey = JSON.stringify(doc);
  if (docKey !== lastDoc) {
    lastDoc = docKey;
    load(doc);
  }
  if (!current[shown].sim) post();
  else if (!running) {
    running = true;
    tick();
  } else post();
};

/** Takes in a changed doc: same walls keep their air, new walls start afresh. */
function load(doc: Doc) {
  const original = baseDoc(doc);
  const gridKey = gridFor(doc)?.key;
  const baseKey = gridFor(original)?.key;
  for (const w of ALL) {
    const run = current[w];
    const key = `${gridKey}|${w}`;
    if (run.sim && key === run.key) run.sim.setDoc(doc);
    else run.sim = make(doc, w);
    run.key = key;

    const b = base[w];
    const bKey = `${baseKey}|${w}`;
    if (bKey !== b.key) {
      b.sim = make(original, w);
      b.key = bKey;
      baseAchs.delete(w);
    }
  }
}
