import { gridFor } from "./airflow";
import { visibilityField, type VisField } from "./isovist";
import type { Doc } from "./types";

/**
 * Works out the whole-plan visibility field off the main thread. Only the
 * latest doc counts: while a wall is being dragged, docs arrive faster than
 * fields can be worked out, so each one replaces the one waiting before it.
 */

let waiting: Doc | null = null;
let queued = false;

function run() {
  queued = false;
  const doc = waiting;
  waiting = null;
  if (!doc) return;
  const g = gridFor(doc);
  if (!g) {
    self.postMessage(null);
    return;
  }
  const field: VisField = visibilityField(g);
  self.postMessage(field, {
    transfer: [field.inside.buffer, field.area.buffer, field.maxM.buffer],
  });
}

self.onmessage = (e: MessageEvent<{ doc: Doc }>) => {
  waiting = e.data.doc;
  if (!queued) {
    queued = true;
    setTimeout(run, 0);
  }
};
