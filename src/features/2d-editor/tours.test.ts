// Run from the repo root:
// npm test -- tours
import assert from "node:assert/strict";
import { markTourSeen, tourSeen, TOURS } from "./tours";

// People found the editor wordy: each step stays a short title and one line.
for (const [id, steps] of Object.entries(TOURS)) {
  assert.ok(steps.length > 0 && steps.length <= 5, `${id}: 1 to 5 steps`);
  for (const { title, body } of steps) {
    assert.ok(title.length <= 30, `${id}: title too long: ${title}`);
    assert.ok(body.length <= 90, `${id}: body too long: ${body}`);
  }
}

const stored = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => stored.set(k, v),
  },
});

assert.equal(tourSeen("plan"), false);
markTourSeen("plan");
markTourSeen("plan");
assert.equal(tourSeen("plan"), true);
assert.equal(tourSeen("walls"), false);
assert.equal(stored.get("ospace:tours-seen"), '["plan"]');

// A broken or foreign value reads as nothing seen, not an error.
stored.set("ospace:tours-seen", "{oops");
assert.equal(tourSeen("plan"), false);
stored.set("ospace:tours-seen", '{"plan":true}');
assert.equal(tourSeen("plan"), false);

// Storage blocked: reading and writing both carry on quietly.
Object.assign(globalThis, {
  localStorage: {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
  },
});
assert.equal(tourSeen("plan"), false);
markTourSeen("plan");
