import "server-only";
import { z } from "zod";

// ================================================================================================
// TUNING: every server-side limit on floor plan uploads is here.
//
// Why there are limits: each upload runs its own Python process with OpenCV and the OCR models
// loaded, which takes a few hundred MB of memory and a full CPU for about 5 to 15 seconds. Running
// too many at once slows every page on the instance and can run it out of memory, so only a few
// run at once and the rest wait in line.
//
// The queue lives in memory, so every Cloud Run instance has its own. All the numbers below are
// per instance; Cloud Run starts more instances (up to --max-instances) when they're busy.
//
// MAX_RUNNING is an env variable because it must match the instance's vCPUs, which are set on
// Cloud Run, not in code. Change the two together, without rebuilding the image:
//   gcloud run services update <service> --cpu 4 --update-env-vars PLAN_VECTORIZER_MAX_RUNNING=4
// The other numbers set how uploads behave, so they change in code, through a reviewed PR.
//
// The editor has its own retry settings, in src/features/2d-editor/components/Editor2D.tsx
// (readPlan): it retries a "busy" answer for up to 3 minutes before showing the user an error.
// ================================================================================================

/**
 * How many uploads are read at the same time.
 * Affects: upload speed, page speed and memory on each instance.
 * Set it to the instance's vCPU count (Cloud Run --cpu). Higher than that and uploads share CPUs,
 * so each one gets slower and pages lag; each extra one also needs a few hundred MB of memory.
 * Env: PLAN_VECTORIZER_MAX_RUNNING. Default 2.
 */
export const MAX_RUNNING = envInt("PLAN_VECTORIZER_MAX_RUNNING", 2);

/**
 * How many uploads may wait in line behind those running.
 * Affects: how many people are told "busy" (and quietly retried by the editor) at peak.
 * Waiting uploads use almost no memory, since a file is only read when its turn comes. Raising it
 * mainly means longer waits; MAX_WAIT_MS still caps how long anyone waits.
 */
export const MAX_WAITING = 20;

/**
 * The longest an upload waits in line before being told "busy".
 * Affects: the longest anyone waits before their plan starts being read.
 * MAX_WAIT_MS + PYTHON_TIMEOUT_MS must stay under Cloud Run's request timeout (--timeout,
 * default 300 s), or Cloud Run cuts the request off first and the user sees a failure.
 */
export const MAX_WAIT_MS = 90_000;

/**
 * The longest one plan may take to read before Python is stopped and the user gets an error.
 * Affects: how long a stuck or very large plan can hold a slot that others are waiting for.
 */
export const PYTHON_TIMEOUT_MS = 120_000;

/**
 * Seconds the editor is told to wait before retrying a "busy" answer (the Retry-After header).
 * Affects: how quickly a turned-away upload tries again. Lower means quicker retries but more
 * requests to an instance that is already busy. The editor keeps it between 2 and 15 seconds.
 */
export const RETRY_AFTER_SECONDS = 5;

// ================================================================================================

/** An env variable as a whole number of at least 1, or `fallback` if it's missing or invalid. */
function envInt(name: string, fallback: number): number {
  return z.coerce
    .number()
    .int()
    .min(1)
    .catch(fallback)
    .parse(process.env[name]);
}

let running = 0;
/** Callers waiting for a slot, first come first served. Calling one gives it a slot. */
const line: Array<() => void> = [];

/** Wait for a slot. False means no slot: the line is full, the wait ran out, or the caller left. */
function acquire(signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  if (running < MAX_RUNNING) {
    running++;
    return Promise.resolve(true);
  }
  if (line.length >= MAX_WAITING) return Promise.resolve(false);

  return new Promise((resolve) => {
    const done = (granted: boolean) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", leave);
      resolve(granted);
    };
    // release() has already counted this caller as running when it calls grant.
    const grant = () => done(true);
    const leave = () => {
      const at = line.indexOf(grant);
      if (at !== -1) line.splice(at, 1);
      done(false);
    };
    const timer = setTimeout(leave, MAX_WAIT_MS);
    signal.addEventListener("abort", leave, { once: true });
    line.push(grant);
  });
}

/** Free a slot, handing it straight to the next in line so a newcomer can't jump the queue. */
function release() {
  const next = line.shift();
  if (next) next();
  else running--;
}

/**
 * Run `job` when its turn comes, or return "busy" if it never gets one. Pass the request's signal
 * so a visitor who leaves while waiting gives up their place.
 */
export async function inPlanVectorizerQueue<T>(
  signal: AbortSignal,
  job: () => Promise<T>,
): Promise<T | "busy"> {
  if (!(await acquire(signal))) return "busy";
  try {
    return await job();
  } finally {
    release();
  }
}
