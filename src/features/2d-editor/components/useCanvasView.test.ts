// Run from the repo root:
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/components/useCanvasView.test.ts
import assert from "node:assert/strict";
import { fitView } from "./useCanvasView";

const box = { minX: 0, minY: 0, maxX: 100, maxY: 100 };

// With strips at the sides, the plan's middle sits in the space between them:
// here from x = 16 to x = 600.
const v = fitView(box, { w: 1000, h: 500 }, 16, 400);
assert.ok(Math.abs(v.tx + 50 * v.k - (16 + 600) / 2) < 1e-6);

// With none, it's the middle of the canvas, as before.
const plain = fitView(box, { w: 1000, h: 500 });
assert.ok(Math.abs(plain.tx + 50 * plain.k - 500) < 1e-6);

console.log("useCanvasView ok");
