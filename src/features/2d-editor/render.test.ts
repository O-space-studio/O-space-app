// Run from the repo root:
// npm test -- render
import assert from "node:assert/strict";
import { RenderRequest, nearestAspect } from "./render";

assert.equal(nearestAspect(1000, 700), "4:3");
assert.equal(nearestAspect(1920, 1080), "16:9");
assert.equal(nearestAspect(700, 700), "1:1");
assert.equal(nearestAspect(400, 900), "9:16");

const ok = {
  image: "data:image/jpeg;base64,/9j/4AAQSk==",
  aspect: "4:3",
  lighting: "day",
};
assert.ok(RenderRequest.safeParse(ok).success);
// Only a JPEG, of a sane size, at a known time of day.
for (const bad of [
  { ...ok, image: "data:image/png;base64,iVBOR==" },
  { ...ok, image: "https://example.com/x.jpg" },
  { ...ok, image: `data:image/jpeg;base64,${"A".repeat(900_000)}` },
  { ...ok, lighting: "noon" },
  { ...ok, aspect: "2:1" },
]) {
  assert.ok(
    !RenderRequest.safeParse(bad).success,
    JSON.stringify(bad).slice(0, 60),
  );
}

console.log("render: ok");
