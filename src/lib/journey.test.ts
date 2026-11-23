// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/lib/journey.test.ts
import assert from "node:assert/strict";
import { parseJourney } from "./journey";

// A journey saved before the furthest-point fields existed still loads, as
// it was, with the new fields starting at the beginning.
const older = parseJourney({ planReady: true, stepReached: 2 });
assert.equal(older.planReady, true);
assert.equal(older.stepReached, 2);
assert.equal(older.editorReached, 0);
assert.equal(older.visualiserReached, 0);
assert.equal(older.buyReached, 0);

// What's out of range is let go, not kept.
const odd = parseJourney({ editorReached: 9, buyReached: -1 });
assert.equal(odd.editorReached, 0);
assert.equal(odd.buyReached, 0);

// What's kept comes back.
assert.equal(
  parseJourney({ editorReached: 3, visualiserReached: 4 }).visualiserReached,
  4,
);

console.log("journey ok");
