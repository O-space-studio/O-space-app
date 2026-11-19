// Run from the repo root (on Windows Git Bash, use $(pwd -W) for $PWD):
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/planSearch.test.ts
import assert from "node:assert/strict";
import draft from "@/lib/schema/samples/draft-2room-flexi.json";
import { FloorplanDraft, confirmDraft } from "@/lib/schema";
import { addOpening, addWall } from "./ops";
import { knockDowns, suggestPlan } from "./planSearch";
import { docFromLayout } from "./state";
import type { SuggestRequest } from "./suggest";
import { emptyDoc, type Doc } from "./types";

const run = (req: SuggestRequest) => {
  const it = suggestPlan(req);
  for (;;) {
    const step = it.next();
    if (step.done) return step.value;
  }
};

/**
 * An 8 × 5 m flat at 1 unit = 1 mm: a living room along the north, and two
 * small rooms south, behind a non-structural wall with a door, split by a
 * panel of the user's with its own door. Windows north and south.
 */
const imported = "imported" as const;
let flat: Doc = {
  ...emptyDoc,
  scale: { metresPerUnit: 0.001, source: "user" },
  ceilingHeightM: 2.7,
  nodes: Object.entries({
    a: [0, 0],
    b: [8000, 0],
    c: [8000, 5000],
    d: [0, 5000],
    e: [0, 2500],
    f: [8000, 2500],
  }).map(([id, [x, y]]) => ({ id, x, y })),
  walls: (
    [
      ["a", "b"],
      ["b", "f"],
      ["f", "c"],
      ["c", "d"],
      ["d", "e"],
      ["e", "a"],
      ["e", "f"],
    ] as const
  ).map(([from, to], i) => ({
    id: `w${i}`,
    from,
    to,
    thickness: 100,
    origin: imported,
    kind: i === 6 ? ("non-structural" as const) : ("structural" as const),
  })),
  openings: [
    {
      id: "front",
      wallId: "w0",
      type: "door",
      offset: 300,
      width: 900,
      origin: imported,
    },
    {
      id: "n1",
      wallId: "w0",
      type: "window",
      offset: 3000,
      width: 1500,
      origin: imported,
    },
    {
      id: "s1",
      wallId: "w3",
      type: "window",
      offset: 1000,
      width: 1200,
      origin: imported,
    },
    {
      id: "s2",
      wallId: "w3",
      type: "window",
      offset: 5500,
      width: 1200,
      origin: imported,
    },
    {
      id: "d1",
      wallId: "w6",
      type: "door",
      offset: 1500,
      width: 900,
      origin: imported,
    },
  ],
};
const panel = addWall(flat, "edit", {
  from: { x: 4000, y: 2500 },
  to: { x: 4000, y: 5000 },
  thickness: 100,
});
assert.ok(panel.ok);
flat = panel.doc;
const user = flat.walls.find((w) => w.origin === "user")!;
const door = addOpening(flat, "edit", {
  wallId: user.id,
  type: "door",
  centre: 600,
  width: 900,
});
assert.ok(door.ok);
flat = door.doc;

// The partitions that could come down: the non-structural wall to each
// south room, and the user's panel between them. Never an outside wall.
const knocks = knockDowns(flat, [], []);
assert.equal(knocks.length, 3, knocks.map((k) => k.joins).join(", "));
for (const k of knocks) {
  for (const id of k.walls) {
    const w = flat.walls.find((x) => x.id === id)!;
    assert.ok(w.kind === "non-structural" || w.origin === "user", id);
  }
}

// A big bedroom (L) doesn't fit as the plan is; allowed to knock a wall
// down, it does, and the idea says which wall comes down.
const req: SuggestRequest = {
  doc: flat,
  wind: "N",
  goalId: "space",
  target: null,
  space: { kind: "enclosed", size: "L", purpose: "sleep" },
  tags: [],
  dividers: [],
  thickness: 80,
};
const without = run(req);
assert.equal(without.ideas.length, 0);
assert.match(without.message ?? "", /knocking down walls/);
const withKnock = run({ ...req, hack: true });
assert.ok(withKnock.ideas.length > 0, withKnock.message ?? "");
const idea = withKnock.ideas[0];
assert.ok(idea.knock, "says which wall comes down");
const shown = idea.styles.find((v) => v.style === idea.recommended)!;
assert.ok(shown.removedWallIds.length > 0, "the knocked wall is previewed");
assert.ok(idea.facts?.fits.includes("Queen bed"));
assert.equal(typeof idea.airChange, "number");

// Two spaces on the Flexi sample: a study and a play area fit together,
// each with its furniture; a study and a nursery both want the bedroom
// corner, so they don't.
const flexi = docFromLayout({
  ...confirmDraft(FloorplanDraft.parse(draft)),
  ceilingHeightM: 2.6,
});
const base: SuggestRequest = {
  doc: flexi,
  wind: "N",
  goalId: "space",
  target: null,
  tags: [{ x: 360, y: 820, type: "kitchen" }],
  dividers: [{ id: "d1", a: { x: 440, y: 750 }, b: { x: 440, y: 825 } }],
  thickness: 8,
};
const both = run({
  ...base,
  spaces: [
    { kind: "enclosed", size: "S", purpose: "work" },
    { kind: "open", size: "M", purpose: "kids" },
  ],
});
assert.ok(both.ideas.length > 0, both.message ?? "");
const pair = both.ideas[0];
assert.equal(pair.parts?.length, 2);
assert.equal(pair.styles[0].tags?.length, 2, "both spaces are named on Apply");
assert.ok(
  pair.parts!.every((p) => p.facts && p.facts.fits.length > 0),
  "each has its furniture",
);
const clash = run({
  ...base,
  spaces: [
    { kind: "enclosed", size: "S", purpose: "work" },
    { kind: "enclosed", size: "M", purpose: "sleep" },
  ],
});
assert.equal(clash.ideas.length, 0);
assert.match(clash.message ?? "", /not together/);

console.log("planSearch ok", {
  knocks: knocks.map((k) => `${k.joins} → ${k.keeps}`),
  knock: idea.title,
  pair: pair.title,
});
