// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/persist.test.ts
import assert from "node:assert/strict";
import { Layout } from "@/lib/schema";
import { clearPlan, loadPlan, savePlan } from "./persist";
import { initialState, reducer } from "./state";
import plan from "./templates/default-3room.json";

// The browser's storage, kept in memory, counting each write per key.
const stored = new Map<string, string>();
const writes = new Map<string, number>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => {
      stored.set(k, v);
      writes.set(k, (writes.get(k) ?? 0) + 1);
    },
    removeItem: (k: string) => stored.delete(k),
  },
});

const image = "data:image/png;base64," + "A".repeat(50_000);
const state = reducer(initialState, {
  type: "load-layout",
  layout: Layout.parse({
    ...plan,
    underlay: { src: image, width: 1000, height: 1000, opacity: 0.4 },
  }),
});

// The plan is saved without its image, which is kept apart...
assert.ok(savePlan(state.doc));
assert.ok(!stored.get("ospace:plan")!.includes(image), "plan is small");
assert.equal(stored.get("ospace:plan-image"), image);

// ...and only written again when it changes.
const moved = { ...state.doc, ceilingHeightM: 2.7 };
assert.ok(savePlan(moved));
assert.equal(writes.get("ospace:plan-image"), 1, "image written once");
assert.equal(writes.get("ospace:plan"), 2);

// Loading puts the image back in its place.
const loaded = loadPlan()!;
assert.equal(loaded.underlay?.src, image);
assert.equal(loaded.ceilingHeightM, 2.7);

// Starting over forgets both.
clearPlan();
assert.equal(loadPlan(), null);
assert.equal(stored.has("ospace:plan-image"), false);

console.log("persist ok");
