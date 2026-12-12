// Run with: npm test -- collisions
import assert from "node:assert/strict";
import { choreograph } from "./collisions";
import { STAGES } from "./story";

// Study → Today: the desk sinks before the dining table slides into its corner.
const study = STAGES[3];
const [first, ...rest] = choreograph(study, STAGES[0]);
assert.equal(first.delay, 0);
assert.equal(first.stage.desk, false);
assert.deepEqual(first.stage.dining, study.dining);
assert.ok(rest.some((f) => f.stage.dining === STAGES[0].dining));

console.log("collisions: ok");
