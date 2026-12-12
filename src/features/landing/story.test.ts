// Run with: npm test -- story
import assert from "node:assert/strict";
import { CHAPTER_MS, OVERVIEW_CLIP_MS, chapterAt } from "./story";

// Each stage in turn, then the first again for the return, so the loop joins.
assert.equal(chapterAt(0), 0);
assert.equal(chapterAt(CHAPTER_MS), 1);
assert.equal(chapterAt(4 * CHAPTER_MS - 1), 3);
assert.equal(chapterAt(4 * CHAPTER_MS), 0);
assert.equal(chapterAt(OVERVIEW_CLIP_MS - 1), 0);

console.log("story: ok");
