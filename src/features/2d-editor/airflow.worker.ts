import { baseDoc, gridFor, type Airflow, type Wind } from "./airflow";
import { AirSim } from "./fluid";
import type { Doc } from "./types";

/**
 * Runs the air live, off the main thread: steps the plan as it is now, and
 * the original plan once to settled for comparison, and posts a frame about
 * 15 times a second until both settle. A new doc on the same walls keeps the
 * air moving, so changes visibly settle in.
 */

/** Work per tick, so the worker keeps answering messages. */
const BUDGET_MS = 8;
const TICK_MS = 16;
const FRAME_MS = 66;
/** Once only the temperature is changing, a few frames a second is plenty for the clock. */
const COOL_FRAME_MS = 250;

let current: AirSim | null = null;
let currentKey = "";
let base: AirSim | null = null;
let baseKey = "";
let baseAch: number | null = null;
let running = false;
let lastFrame = 0;

/** A sim for `doc`, or null when there's nothing to simulate yet. */
function make(doc: Doc, wind: Wind) {
  return gridFor(doc) ? new AirSim(doc, wind) : null;
}

function post() {
  if (!current) {
    self.postMessage(null);
    return;
  }
  const frame: Airflow = {
    current: current.field(),
    baseAch,
    // The air itself; an aircon's room can keep cooling after (see `elapsedMin`).
    settling: !current.flowSettled || baseAch === null,
  };
  const { inside, vx, vz, speed, temp, airconRoom } = frame.current;
  const buffers = [inside, vx, vz, speed, temp, airconRoom].flatMap((a) =>
    a ? [a.buffer] : [],
  );
  self.postMessage(frame, { transfer: buffers });
  lastFrame = performance.now();
}

function tick() {
  const start = performance.now();
  let busy = true;
  while (busy && performance.now() - start < BUDGET_MS) {
    busy = false;
    if (current && !current.settled) {
      current.step();
      busy = true;
    }
    if (base && baseAch === null) {
      base.step();
      if (base.settled) baseAch = base.field().ach;
      busy = true;
    }
  }
  const every = current?.flowSettled ? COOL_FRAME_MS : FRAME_MS;
  if (!busy || performance.now() - lastFrame > every) post();
  if (busy) setTimeout(tick, TICK_MS);
  else running = false;
}

self.onmessage = (e: MessageEvent<{ doc: Doc; wind: Wind }>) => {
  const { doc, wind } = e.data;
  const key = `${gridFor(doc)?.key}|${wind}`;
  if (current && key === currentKey) current.setDoc(doc);
  else current = make(doc, wind);
  currentKey = key;

  const original = baseDoc(doc);
  const bKey = `${gridFor(original)?.key}|${wind}`;
  if (bKey !== baseKey) {
    base = make(original, wind);
    baseAch = null;
    baseKey = bKey;
  }
  if (!base) baseAch = null;

  if (!current) post();
  else if (!running) {
    running = true;
    tick();
  }
};
