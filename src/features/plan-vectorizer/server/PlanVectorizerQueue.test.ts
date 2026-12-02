// Run with: npm test -- PlanVectorizerQueue
import assert from "node:assert/strict";
import {
  inPlanVectorizerQueue,
  MAX_RUNNING,
  MAX_WAITING,
} from "./PlanVectorizerQueue";

/** A job that runs until `finish` is called, noting when it started. */
function job(started: string[], name: string) {
  let finish = () => {};
  const done = new Promise<string>((resolve) => {
    finish = () => resolve(name);
  });
  return {
    run: () => {
      started.push(name);
      return done;
    },
    finish,
  };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const stay = () => new AbortController().signal;

const started: string[] = [];

// Fill every slot; the next in line waits.
const running = Array.from({ length: MAX_RUNNING }, (_, i) =>
  job(started, `run${i}`),
);
const runResults = running.map((j) => inPlanVectorizerQueue(stay(), j.run));
const waiter = job(started, "waiter");
const waiterResult = inPlanVectorizerQueue(stay(), waiter.run);

// A visitor who leaves while waiting gives up their place and gets "busy".
const leaver = new AbortController();
const leaverResult = inPlanVectorizerQueue(
  leaver.signal,
  job(started, "leaver").run,
);
await tick();
assert.equal(started.length, MAX_RUNNING, "only MAX_RUNNING jobs start");
leaver.abort();
assert.equal(await leaverResult, "busy");

// A full line turns newcomers away at once.
const extra = Array.from({ length: MAX_WAITING - 1 }, (_, i) =>
  job(started, `extra${i}`),
);
const extraResults = extra.map((j) => inPlanVectorizerQueue(stay(), j.run));
assert.equal(
  await inPlanVectorizerQueue(stay(), job(started, "late").run),
  "busy",
);

// Finishing hands the slot to the first in line, not a newcomer.
running[0].finish();
await tick();
assert.equal(started.at(-1), "waiter");
assert.ok(!started.includes("leaver"), "a visitor who left never runs");
// The slot was handed over, not freed: a newcomer still waits.
const newcomer = job(started, "newcomer");
const newcomerResult = inPlanVectorizerQueue(stay(), newcomer.run);
await tick();
assert.equal(started.at(-1), "waiter", "a newcomer can't jump the line");

// Finish everything: every job in line runs, and the slots all come back.
for (const j of [...running.slice(1), waiter, ...extra, newcomer]) {
  j.finish();
  await tick();
}
assert.deepEqual(
  await Promise.all(runResults),
  running.map((_, i) => `run${i}`),
);
assert.equal(await waiterResult, "waiter");
assert.equal((await Promise.all(extraResults)).length, MAX_WAITING - 1);
assert.equal(await newcomerResult, "newcomer");
// With nothing running, MAX_RUNNING new jobs start straight away.
const after = Array.from({ length: MAX_RUNNING }, (_, i) =>
  job(started, `after${i}`),
);
after.forEach((j) => void inPlanVectorizerQueue(stay(), j.run));
await tick();
assert.deepEqual(
  started.slice(-MAX_RUNNING),
  after.map((_, i) => `after${i}`),
);
after.forEach((j) => j.finish());

console.log("✓ plan vectorizer queue");
