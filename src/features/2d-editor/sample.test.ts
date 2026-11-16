// Run from the repo root (on Windows Git Bash, use $(pwd -W) for $PWD):
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/sample.test.ts
//
// The 2-room Flexi sample, as a user meets it from "Try the sample plan".
import assert from "node:assert/strict";
import draft from "@/lib/schema/samples/draft-2room-flexi.json";
import { FloorplanDraft, confirmDraft } from "@/lib/schema";
import { gridFor } from "./airflow";
import { dividerCells, rooms } from "./analysis";
import { AirSim } from "./fluid";
import { nodeMap } from "./geometry";
import { DEFAULT_PRIORITIES, describeRooms } from "./roomTypes";
import { docFromLayout } from "./state";
import { suggestAll, type SuggestRequest } from "./suggest";
import { toFloor } from "./walls3d";

const doc = docFromLayout({
  ...confirmDraft(FloorplanDraft.parse(draft)),
  ceilingHeightM: 2.6,
});
const g = gridFor(doc)!;

// Wind from the north comes in through both north windows, the bedroom's
// (top left) as well as the living room's.
const air = new AirSim(doc, "N").settle(2000);
const speedAt = (x: number, y: number) => {
  const p = toFloor(doc, { x, y })!;
  return air.speed[g.at(p.x, p.y)];
};
const bedroom = [440, 450, 470].map((y) => speedAt(334, y));
assert.ok(
  bedroom.every((v) => v > 0.1),
  `air inside the bedroom window: ${bedroom.map((v) => v.toFixed(2))} m/s`,
);

// No ledges or slivers among the rooms; the household shelter is a store.
const r0 = rooms(g);
assert.ok(
  r0.areaM2.every((a) => a >= 1.5),
  `${r0.areaM2}`,
);
const infos = describeRooms(g, doc, r0, []);
const shelter = toFloor(doc, { x: 550, y: 765 })!;
assert.equal(infos[r0.id[g.at(shelter.x, shelter.y)]].type, "storage");

// The user marks the kitchen off the living room, and the bedroom corner
// off with an L of two boundaries.
const kitchen = { id: "d1", a: { x: 440, y: 750 }, b: { x: 440, y: 825 } };
const bedroomL = [
  { id: "d2", a: { x: 284, y: 580 }, b: { x: 437, y: 580 } },
  { id: "d3", a: { x: 437, y: 505 }, b: { x: 437, y: 580 } },
];
const marked = rooms(g, dividerCells(g, doc, [kitchen, ...bedroomL]));
assert.equal(marked.count, r0.count + 2, "kitchen and bedroom are rooms");

const ask = (
  goalId: SuggestRequest["goalId"],
  dividers: (typeof kitchen)[],
): SuggestRequest => ({
  doc,
  wind: "N",
  goalId,
  target: null,
  tags: [{ x: 360, y: 820, type: "kitchen" }],
  dividers,
  priorities: DEFAULT_PRIORITIES,
  thickness: 8,
});

/** Whether a new wall runs through the kitchen boundary (not just touching its ends). */
const crossesKitchen = (d: typeof doc, ids: string[]) => {
  const nodes = nodeMap(d);
  return ids.some((id) => {
    const w = d.walls.find((x) => x.id === id)!;
    const a = nodes.get(w.from)!;
    const b = nodes.get(w.to)!;
    const horizontal = Math.abs(a.y - b.y) < 1;
    if (!horizontal) return false;
    const [x0, x1] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
    return x0 < 439 && x1 > 441 && a.y > 751 && a.y < 824;
  });
};

// With no room picked, the search finds a place for a nursery and a home
// office, and no new wall runs on through the kitchen boundary.
for (const [goalId, dividers] of [
  ["nursery", [kitchen, ...bedroomL]],
  ["wfh", [kitchen]],
] as const) {
  const res = suggestAll(ask(goalId, [...dividers]));
  assert.ok(res.suggestions.length > 0, `${goalId}: ${res.message}`);
  for (const s of res.suggestions) {
    assert.ok(!crossesKitchen(s.doc, s.newWallIds), `${goalId}: ${s.label}`);
  }
  console.log(
    goalId,
    res.suggestions.map((s) => `${s.label} (${s.why})`),
  );
}

// Hiding the kitchen builds a wall where the user drew the kitchen's boundary.
const screen = suggestAll(ask("screen", [kitchen]));
assert.ok(
  screen.suggestions.some((s) => s.replacesDivider === "d1"),
  screen.suggestions.map((s) => s.label).join("; "),
);

console.log("sample ok", {
  bedroomWindowMs: bedroom.map((v) => v.toFixed(2)),
});
