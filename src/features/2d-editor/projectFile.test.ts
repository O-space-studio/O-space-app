// Run from the repo root: npm test -- projectFile
import assert from "node:assert/strict";
import { parseJourney } from "@/lib/journey";
import { Layout } from "@/lib/schema";
import { parseProjectFile, writeProjectFile } from "./projectFile";
import plan from "./templates/default-3room.json";

const layout = Layout.parse({
  ...plan,
  underlay: { src: "data:image/png;base64,AAAA", width: 10, height: 10 },
});
const rooms = {
  tags: [{ x: 1, y: 2, type: "bedroom" as const, name: "Kid's room" }],
  dividers: [{ id: "d1", a: { x: 0, y: 0 }, b: { x: 5, y: 0 } }],
  spaces: [{ id: "s1", layout: "desk-shelf", x: 5, y: 6, turn: 90 }],
};
const journey = parseJourney({
  planReady: true,
  stepReached: 3,
  editorReached: 3,
  quiz: { screen: 2, reached: 2, floor: null, sofa: null, liked: ["a"] },
});

// What's written reads back the same.
const back = parseProjectFile(writeProjectFile(layout, rooms, journey));
assert.deepEqual(back.plan, layout);
assert.deepEqual(back.rooms, rooms);
assert.deepEqual(back.journey, journey);

// Anything else is turned away with a readable reason.
assert.throws(() => parseProjectFile("not json"), /valid JSON/);
assert.throws(() => parseProjectFile(JSON.stringify(plan)), /O\.space project/);
assert.throws(
  () =>
    parseProjectFile(
      JSON.stringify({ kind: "ospace-project", version: 1, plan: {} }),
    ),
  /can't be opened/,
);

// The plan image must come with the file (or be one of this site's templates),
// never be fetched from another site.
const withImage = (src: string) =>
  writeProjectFile(
    { ...layout, underlay: { ...layout.underlay!, src } },
    rooms,
    journey,
  );
for (const src of [
  "https://tracker.example/pixel.png",
  "//tracker.example/pixel.png",
  "/\\tracker.example/pixel.png",
  "data:image/svg+xml;base64,AAAA",
]) {
  assert.throws(() => parseProjectFile(withImage(src)), /inside the file/, src);
}
parseProjectFile(withImage("/_next/static/media/plan.png"));
parseProjectFile(withImage("data:image/jpeg;base64,AAAA"));

console.log("projectFile: ok");
