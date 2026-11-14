// Run from the repo root (on Windows Git Bash, use $(pwd -W) for $PWD):
// JITI_ALIAS="{\"@/\":\"$PWD/src/\"}" node_modules/.bin/jiti src/features/2d-editor/suggest.test.ts
import assert from "node:assert/strict";
import { gridFor } from "./airflow";
import { rooms } from "./analysis";
import { wallLength } from "./geometry";
import { DEFAULT_PRIORITIES } from "./roomTypes";
import { suggest, suggestAll, type SuggestRequest } from "./suggest";
import { emptyDoc, type Doc, type EditorOpening } from "./types";

/**
 * A flat W × H mm at 1 unit = 1 mm: a front door at the north wall's west
 * end, a window on the north and south walls, and optionally a solid user
 * partition across the middle (e–f).
 */
function flat(W: number, H: number, partition = false): Doc {
  const imported = "imported" as const;
  const walls: [string, string][] = [
    ["a", "b"],
    ["b", "f"],
    ["f", "c"],
    ["c", "d"],
    ["d", "e"],
    ["e", "a"],
  ];
  const openings: Omit<EditorOpening, "id">[] = [
    { wallId: "w0", type: "door", offset: 300, width: 900, origin: imported },
    {
      wallId: "w0",
      type: "window",
      offset: W / 2,
      width: 1000,
      origin: imported,
    },
    {
      wallId: "w3",
      type: "window",
      offset: W / 2 - 500,
      width: 1000,
      origin: imported,
    },
  ];
  return {
    ...emptyDoc,
    scale: { metresPerUnit: 0.001, source: "user" },
    ceilingHeightM: 2.7,
    nodes: Object.entries({
      a: [0, 0],
      b: [W, 0],
      c: [W, H],
      d: [0, H],
      e: [0, H / 2],
      f: [W, H / 2],
    }).map(([id, [x, y]]) => ({ id, x, y })),
    walls: [
      ...walls.map(([from, to], i) => ({
        id: `w${i}`,
        from,
        to,
        thickness: 100,
        origin: imported,
      })),
      ...(partition
        ? [
            {
              id: "w9",
              from: "e",
              to: "f",
              thickness: 100,
              origin: "user" as const,
            },
          ]
        : []),
    ],
    openings: openings.map((o, i) => ({ ...o, id: `o${i}` })),
  };
}

const request = (
  doc: Doc,
  goalId: SuggestRequest["goalId"],
  target: { x: number; y: number } | null,
): SuggestRequest => ({
  doc,
  wind: "N",
  goalId,
  target,
  tags: [],
  dividers: [],
  priorities: DEFAULT_PRIORITIES,
  thickness: 100,
});

/** Total length of the plan's imported walls: suggestions may split them, never move or remove them. */
const importedLength = (d: Doc) =>
  d.walls
    .filter((w) => w.origin === "imported")
    .reduce((sum, w) => sum + wallLength(d, w), 0);

const big = flat(6000, 5000);
const centre = { x: 3000, y: 2500 };

// A nursery in a big open room: every idea splits it into two rooms of at
// least 6.5 m², each new wall has a door, and the score goes up.
const nursery = suggestAll(request(big, "nursery", centre));
assert.ok(nursery.suggestions.length > 0, `nursery: ${nursery.message}`);
for (const s of nursery.suggestions) {
  assert.equal(s.kind, "split");
  assert.ok(s.delta >= 0.02, `gain ${s.delta}`);
  const g = gridFor(s.doc)!;
  const r = rooms(g);
  assert.equal(r.count, 2, s.label);
  for (const a of r.areaM2) assert.ok(a >= 6.5, `${s.label}: ${a} m²`);
  assert.equal(s.newWallIds.length, 1);
  const door = s.doc.openings.find(
    (o) => o.wallId === s.newWallIds[0] && o.type === "door",
  );
  assert.ok(door, `${s.label} has a door`);
  assert.equal(door.width, 900);
  assert.ok(s.tag && s.tag.visibility === "hidden" && s.tag.type === "bedroom");
  assert.ok(s.why.includes("Nursery"), s.why);
  assert.ok(Math.abs(importedLength(s.doc) - importedLength(big)) < 1);
}

// A guest bedroom needs 7.5 m² each side: a 4 × 3 m flat is too small.
const small = suggestAll(
  request(flat(4000, 3000), "bedroom", { x: 2000, y: 1500 }),
);
assert.equal(small.suggestions.length, 0);
assert.match(small.message ?? "", /too small/);

// A WFH nook may be solid or open-ended, and needs only 4 m² each side.
const wfh = suggestAll(request(big, "wfh", centre));
assert.ok(wfh.suggestions.length > 0, `wfh: ${wfh.message}`);
for (const s of wfh.suggestions) {
  if (s.kind !== "split") continue;
  const extra = s.divider ? [s.divider] : [];
  assert.ok(s.tag?.type === "study", s.label);
  assert.ok(extra.length === 0 || s.label.includes("open"), s.label);
}

// Opening up a flat with a solid partition takes it out; nothing is added.
const divided = flat(6000, 5000, true);
const open = suggestAll(request(divided, "open", null));
assert.ok(open.suggestions.length > 0, `open: ${open.message}`);
assert.equal(open.suggestions[0].kind, "delete");
assert.deepEqual(open.suggestions[0].removedWallIds, ["w9"]);
for (const s of open.suggestions) {
  assert.ok(s.kind === "delete" || s.kind === "widen");
  assert.equal(s.newWallIds.length, 0);
}

// Clicking outside any room asks for a room.
const outside = suggestAll(request(big, "nursery", { x: -2000, y: -2000 }));
assert.equal(outside.suggestions.length, 0);
assert.match(outside.message ?? "", /inside a room/);

// The search reports progress as it goes, so it can be cancelled between steps.
const run = suggest(request(big, "screen", centre));
const progress: number[] = [];
for (let step = run.next(); !step.done; step = run.next()) {
  progress.push(step.value);
}
assert.ok(progress.length > 5);
assert.ok(progress.every((p, i) => i === 0 || p >= progress[i - 1]));

const t0 = performance.now();
suggestAll(request(big, "nursery", centre));
console.log("suggest ok", {
  nursery: nursery.suggestions.map((s) => `${s.label} ${s.delta.toFixed(3)}`),
  why: nursery.suggestions[0].why,
  wfh: wfh.suggestions.map((s) => s.label),
  open: open.suggestions.map((s) => `${s.label} ${s.delta.toFixed(3)}`),
  msNursery: (performance.now() - t0).toFixed(0),
});
