import { suggestPlan } from "./planSearch";
import type { SuggestRequest, SuggestResult } from "./suggest";

/**
 * Runs layout suggestions off the main thread, a slice at a time so a newer
 * request can replace an older one part-way: each run has an id, and a run
 * stops as soon as a newer id arrives.
 */

export type SuggestMessage =
  | { runId: number; progress: number }
  | { runId: number; result: SuggestResult };

/** Work per slice before letting messages in. */
const SLICE_MS = 50;

let latest = 0;

self.onmessage = (e: MessageEvent<{ runId: number; req: SuggestRequest }>) => {
  const { runId, req } = e.data;
  latest = runId;
  const run = suggestPlan(req);
  const slice = () => {
    if (runId !== latest) return;
    const start = performance.now();
    for (;;) {
      const step = run.next();
      if (step.done) {
        self.postMessage({
          runId,
          result: step.value,
        } satisfies SuggestMessage);
        return;
      }
      if (performance.now() - start > SLICE_MS) {
        self.postMessage({
          runId,
          progress: step.value,
        } satisfies SuggestMessage);
        setTimeout(slice, 0);
        return;
      }
    }
  };
  slice();
};
